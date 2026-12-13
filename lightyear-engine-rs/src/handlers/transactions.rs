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
    services::tax::TDS_TAX_RATE_LABEL,
    state::AppState,
};

const POLLER_MAX_ATTEMPTS: usize = 22;
const POLLER_FRONTLOAD_MS: [u64; 4] = [750, 1000, 1500, 2000];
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
            let wait = POLLER_FRONTLOAD_MS
                .get(attempt)
                .copied()
                .map(Duration::from_millis)
                .unwrap_or(POLLER_INTERVAL);
            tokio::select! {
                () = shutdown_token.cancelled() => return,
                () = tokio::time::sleep(wait) => {}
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

/// `POST /api/transactions` — idempotently persists swap receipt to PostgreSQL (`201`) and polls RPC confirmation.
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

    let out_amount = req
        .out_amount
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty());
    if let Some(out_amt) = out_amount {
        let valid_out = Decimal::from_str_exact(out_amt)
            .ok()
            .is_some_and(|d| !d.is_sign_negative());
        if !valid_out {
            return Err(AppError::BadRequest(
                "out_amount must be a valid non-negative number".to_string(),
            ));
        }
    }

    let route_summary = req
        .route_summary
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(|s| &s[..s.len().min(250)]);

    let user = match repository::get_user_by_wallet(&state.db, user_wallet).await {
        Ok(u) => u,
        Err(RepoError::NotFound) => {
            let synthetic_id = format!("wallet:{user_wallet}");
            repository::create_user(&state.db, &synthetic_id, user_wallet, false)
                .await
                .map_err(|err| {
                    tracing::error!(error = %err, "auto-create user failed in record_transaction");
                    AppError::Internal("Failed to link wallet user".to_string())
                })?
        }
        Err(other) => {
            tracing::error!(error = %other, "handle_record_transaction get_user_by_wallet failed");
            return Err(AppError::Internal("Failed to look up user".to_string()));
        }
    };

    let tx = repository::create_transaction(
        &state.db,
        user.id,
        tx_signature,
        input_token,
        output_token,
        amount,
        out_amount,
        route_summary,
        tds_deducted,
    )
    .await
    .map_err(|err| {
        tracing::error!(error = %err, "handle_record_transaction create_transaction failed");
        AppError::Internal("Failed to record transaction".to_string())
    })?;

    state.balance_cache.invalidate_prefix(user_wallet);
    state.portfolio_cache.invalidate(user_wallet);

    if tx.status != "SUCCESS" {
        spawn_confirmation_poller(Arc::clone(&state), tx.tx_signature.clone());
    }

    Ok((
        StatusCode::CREATED,
        Json(RecordTransactionResponse {
            status: if tx.status == "SUCCESS" {
                "confirmed"
            } else {
                "pending"
            },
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
    let wallet = query.wallet.unwrap_or_default().trim().to_string();
    if wallet.is_empty() {
        return Err(AppError::BadRequest(
            "wallet parameter required".to_string(),
        ));
    }

    let user = match repository::get_user_by_wallet(&state.db, &wallet).await {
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

/// `GET /api/transactions/{id}/tds-cert?wallet=...` — returns verified execution receipt and 1% TDS summary.
pub async fn handle_get_tds_certificate(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Query(query): Query<WalletQuery>,
) -> Result<impl IntoResponse, AppError> {
    let tx_id_str = id.trim();
    let wallet = query.wallet.unwrap_or_default().trim().to_string();

    if tx_id_str.is_empty() || wallet.is_empty() {
        return Err(AppError::BadRequest(
            "id and wallet are required".to_string(),
        ));
    }

    let tx_id = tx_id_str
        .parse::<i32>()
        .map_err(|_| AppError::BadRequest("id must be an integer transaction id".to_string()))?;

    let tx = repository::get_transaction_by_id_for_wallet(&state.db, tx_id, &wallet)
        .await
        .map_err(|err| match err {
            RepoError::NotFound => AppError::NotFound(
                "Transaction receipt not found for this wallet".to_string(),
            ),
            other => {
                tracing::error!(error = %other, "handle_get_tds_certificate failed");
                AppError::Internal("Failed to load TDS receipt".to_string())
            }
        })?;

    Ok((
        StatusCode::OK,
        Json(json!({
            "receipt_version": "1.0",
            "tx_id": tx.id,
            "wallet": wallet,
            "tx_signature": tx.tx_signature,
            "input_token": tx.input_token,
            "output_token": tx.output_token,
            "amount_paid": tx.amount,
            "amount_received": tx.out_amount,
            "route_summary": tx.route_summary,
            "tds_estimate": tx.tds_deducted,
            "tax_rate": TDS_TAX_RATE_LABEL,
            "status": tx.status,
            "executed_at": tx.created_at,
            "solscan_url": format!("https://solscan.io/tx/{}", tx.tx_signature),
            "disclosure": "Lightyear is non-custodial and does not withhold taxes on-chain. This receipt provides an informational 1% VDA TDS estimate for user compliance records."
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
    use tower::ServiceExt;

    #[tokio::test]
    async fn test_get_tds_certificate_and_validation() {
        let app = build_router(test_state_with_config(None));

        let res_bad_id = app
            .clone()
            .oneshot(
                Request::builder()
                    .method(Method::GET)
                    .uri("/api/transactions/notanint/tds-cert?wallet=Wallet111")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res_bad_id.status(), StatusCode::BAD_REQUEST);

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
