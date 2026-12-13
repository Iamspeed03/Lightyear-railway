use std::{sync::Arc, time::Duration};

use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
    response::IntoResponse,
};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::{
    error::AppError,
    handlers::AppJson,
    models::transaction::{RecordTransactionRequest, Transaction},
    repository::{self, RepoError},
    services::helius::{self, HeliusError},
    state::AppState,
};

const POLLER_MAX_ATTEMPTS: usize = 20;
const POLLER_INTERVAL: Duration = Duration::from_secs(3);

#[derive(Debug, Deserialize)]
pub struct WalletQuery {
    pub wallet: Option<String>,
}

#[derive(Debug, Serialize)]
struct RecordTransactionResponse {
    status: &'static str,
    id: i32,
    tx_signature: String,
}

fn spawn_confirmation_poller(state: Arc<AppState>, signature: String) {
    let shutdown_token = state.shutdown_token.clone();
    let tracker = state.task_tracker.clone();
    tracker.spawn(async move {
        for attempt in 0..POLLER_MAX_ATTEMPTS {
            tokio::select! {
                () = shutdown_token.cancelled() => return,
                () = tokio::time::sleep(POLLER_INTERVAL) => {}
            }

            if shutdown_token.is_cancelled() {
                return;
            }

            match helius::get_signature_status(&state.http_client, &state.config, &signature).await
            {
                Ok(true) => {
                    if let Err(err) =
                        repository::update_transaction_status(&state.db, &signature, "SUCCESS")
                            .await
                    {
                        tracing::error!(
                            tx_signature = %signature,
                            error = %err,
                            "Failed to mark transaction SUCCESS"
                        );
                    }
                    return;
                }
                Ok(false) => {}
                Err(HeliusError::TxFailedOnChain) => {
                    if let Err(err) =
                        repository::update_transaction_status(&state.db, &signature, "FAILED").await
                    {
                        tracing::error!(
                            tx_signature = %signature,
                            error = %err,
                            "Failed to mark transaction FAILED"
                        );
                    }
                    return;
                }
                Err(err) => {
                    tracing::warn!(
                        tx_signature = %signature,
                        attempt = attempt + 1,
                        max_attempts = POLLER_MAX_ATTEMPTS,
                        error = %err,
                        "Transient confirmation check error"
                    );
                }
            }
        }

        if let Err(err) =
            repository::update_transaction_status(&state.db, &signature, "FAILED").await
        {
            tracing::error!(
                tx_signature = %signature,
                error = %err,
                "Failed to mark timed-out transaction FAILED"
            );
        }
    });
}

/// `POST /api/transactions` — validates fields, inserts `PENDING` row (`201`), maps duplicate to `409`, spawns poller.
pub async fn handle_record_transaction(
    State(state): State<Arc<AppState>>,
    AppJson(req): AppJson<RecordTransactionRequest>,
) -> Result<impl IntoResponse, AppError> {
    let tx_signature = req.tx_signature.trim();
    let user_wallet = req.user_wallet.trim();
    let input_token = req.input_token.trim();
    let output_token = req.output_token.trim();
    let amount = req.amount.trim();
    let tds_deducted = req.tds_deducted.trim();

    if tx_signature.is_empty() || user_wallet.is_empty() {
        return Err(AppError::BadRequest(
            "tx_signature and user_wallet are required".to_string(),
        ));
    }
    if input_token.is_empty() || output_token.is_empty() {
        return Err(AppError::BadRequest(
            "input_token and output_token are required".to_string(),
        ));
    }

    let valid_amount = Decimal::from_str_exact(amount)
        .ok()
        .is_some_and(|d| !d.is_sign_negative());
    if !valid_amount {
        return Err(AppError::BadRequest(
            "amount must be a valid non-negative number".to_string(),
        ));
    }

    let valid_tds = Decimal::from_str_exact(tds_deducted)
        .ok()
        .is_some_and(|d| !d.is_sign_negative());
    if !valid_tds {
        return Err(AppError::BadRequest(
            "tds_deducted must be a valid non-negative number".to_string(),
        ));
    }

    let user = repository::get_user_by_wallet(&state.db, user_wallet)
        .await
        .map_err(|err| match err {
            RepoError::NotFound => {
                AppError::NotFound(format!("User not found for wallet: {user_wallet}"))
            }
            other => {
                tracing::error!(error = %other, "handle_record_transaction get_user_by_wallet failed");
                AppError::Internal("Failed to look up user".to_string())
            }
        })?;

    let tx = repository::create_transaction(
        &state.db,
        user.id,
        tx_signature,
        input_token,
        output_token,
        amount,
        tds_deducted,
    )
    .await
    .map_err(|err| match err {
        RepoError::Duplicate => {
            AppError::Conflict("Transaction signature already recorded".to_string())
        }
        other => {
            tracing::error!(error = %other, "handle_record_transaction create_transaction failed");
            AppError::Internal("Failed to record transaction".to_string())
        }
    })?;

    spawn_confirmation_poller(Arc::clone(&state), tx.tx_signature.clone());

    Ok((
        StatusCode::CREATED,
        Json(RecordTransactionResponse {
            status: "pending",
            id: tx.id,
            tx_signature: tx.tx_signature,
        }),
    ))
}

/// `GET /api/transactions?wallet=...` — returns `200 []` when wallet/user not found, else recent transactions.
pub async fn handle_get_transactions(
    State(state): State<Arc<AppState>>,
    Query(query): Query<WalletQuery>,
) -> Result<impl IntoResponse, AppError> {
    let wallet = query.wallet.unwrap_or_default();
    let wallet = wallet.trim();
    if wallet.is_empty() {
        return Err(AppError::BadRequest(
            "wallet parameter required".to_string(),
        ));
    }

    let user = match repository::get_user_by_wallet(&state.db, wallet).await {
        Ok(u) => u,
        Err(RepoError::NotFound) => return Ok((StatusCode::OK, Json(Vec::<Transaction>::new()))),
        Err(other) => {
            tracing::error!(error = %other, "handle_get_transactions get_user_by_wallet failed");
            return Err(AppError::Internal("Failed to look up user".to_string()));
        }
    };

    let txs = repository::get_transactions_by_user_id(&state.db, user.id)
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "handle_get_transactions failed");
            AppError::Internal("Failed to fetch transactions".to_string())
        })?;

    Ok((StatusCode::OK, Json(txs)))
}

/// `GET /api/transactions/{id}/tds-cert?wallet=...` — stub JSON matching Go engine contract.
pub async fn handle_get_tds_certificate(
    Path(id): Path<String>,
    Query(query): Query<WalletQuery>,
) -> Result<impl IntoResponse, AppError> {
    let tx_id = id.trim();
    let wallet = query.wallet.unwrap_or_default();
    let wallet = wallet.trim();

    if tx_id.is_empty() || wallet.is_empty() {
        return Err(AppError::BadRequest(
            "id and wallet are required".to_string(),
        ));
    }

    Ok((
        StatusCode::OK,
        Json(json!({
            "status": "stub",
            "message": "TDS certificate generation coming in next batch",
            "tx_id": tx_id,
            "wallet": wallet,
        })),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{build_router, tests::test_state_with_config};
    use axum::{
        body::Body,
        http::{Method, Request},
    };
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    #[tokio::test]
    async fn test_get_tds_certificate_and_validation() {
        let app = build_router(test_state_with_config(None));

        let res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method(Method::GET)
                    .uri("/api/transactions/42/tds-cert?wallet=Wallet111")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let body = res.into_body().collect().await.unwrap().to_bytes();
        let val: serde_json::Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(val["status"], "stub");
        assert_eq!(
            val["message"],
            "TDS certificate generation coming in next batch"
        );
        assert_eq!(val["tx_id"], "42");
        assert_eq!(val["wallet"], "Wallet111");

        let res_missing_wallet = app
            .clone()
            .oneshot(
                Request::builder()
                    .method(Method::GET)
                    .uri("/api/transactions")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res_missing_wallet.status(), StatusCode::BAD_REQUEST);

        let res_neg_amount = app
            .oneshot(
                Request::builder()
                    .method(Method::POST)
                    .uri("/api/transactions")
                    .header("Content-Type", "application/json")
                    .body(Body::from(
                        r#"{"tx_signature":"sig","user_wallet":"W","input_token":"SOL","output_token":"USDC","amount":"-1","tds_deducted":"0"}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res_neg_amount.status(), StatusCode::BAD_REQUEST);
    }
}
