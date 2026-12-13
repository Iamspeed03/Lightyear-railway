use std::sync::Arc;

use axum::{Json, extract::State, http::StatusCode, response::IntoResponse};

use crate::{
    error::AppError,
    handlers::AppJson,
    models::quote::{LocalSwapRequest, VerifiedSwapResponse},
    services::{
        jupiter::{self, JupiterError},
        solana_tx::{decode_base64, is_valid_solana_pubkey, verify_solana_transaction_bytes},
    },
    state::AppState,
};

/// `POST /api/swap` — builds Jupiter swap transaction, verifies base64 v0 wire & `feePayer`, and returns unsigned payload.
pub async fn handle_execute_swap(
    State(state): State<Arc<AppState>>,
    AppJson(req): AppJson<LocalSwapRequest>,
) -> Result<impl IntoResponse, AppError> {
    let user_wallet = req.user_public_key.trim();
    if user_wallet.is_empty() || !is_valid_solana_pubkey(user_wallet) {
        return Err(AppError::BadRequest(
            "Valid Solana userPublicKey is required".to_string(),
        ));
    }

    let Some(quote_response) = req.quote_response.as_ref().filter(|m| !m.is_empty()) else {
        return Err(AppError::BadRequest(
            "quoteResponse is required".to_string(),
        ));
    };

    let swap_json = jupiter::build_swap_transaction(
        &state.http_client,
        &state.config,
        user_wallet,
        quote_response,
        req.max_priority_lamports,
    )
    .await
    .map_err(|err| {
        tracing::error!(error = %err, "handle_execute_swap error");
        match err {
            JupiterError::Upstream { status, body } => AppError::UpstreamVerbatim { status, body },
            _ => AppError::BadGateway("Failed to reach Jupiter swap API".to_string()),
        }
    })?;

    let swap_transaction = swap_json
        .get("swapTransaction")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            AppError::BadGateway("Upstream swap response omitted swapTransaction".to_string())
        })?
        .to_string();

    let raw_bytes = decode_base64(&swap_transaction).map_err(|err| {
        AppError::BadGateway(format!("Invalid base64 swap transaction: {err}"))
    })?;
    let parsed = verify_solana_transaction_bytes(&raw_bytes).map_err(|err| {
        AppError::BadGateway(format!("Invalid Solana transaction layout: {err}"))
    })?;

    if parsed.fee_payer != user_wallet {
        tracing::error!(
            expected = %user_wallet,
            actual = %parsed.fee_payer,
            "Swap feePayer mismatch rejected"
        );
        return Err(AppError::BadGateway(
            "Swap transaction feePayer does not match connected wallet".to_string(),
        ));
    }

    let last_valid_block_height = swap_json
        .get("lastValidBlockHeight")
        .and_then(|v| v.as_u64());
    let prioritization_fee_lamports = swap_json.get("prioritizationFeeLamports").cloned();

    Ok((
        StatusCode::OK,
        Json(VerifiedSwapResponse {
            swap_transaction,
            last_valid_block_height,
            prioritization_fee_lamports,
        }),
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
    async fn test_execute_swap_validation() {
        let app = build_router(test_state_with_config(None));
        let wallet = "So11111111111111111111111111111111111111112";

        let res_missing_quote = app
            .clone()
            .oneshot(
                Request::builder()
                    .method(Method::POST)
                    .uri("/api/swap")
                    .header("Content-Type", "application/json")
                    .body(Body::from(format!(r#"{{"userPublicKey":"{wallet}"}}"#)))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res_missing_quote.status(), StatusCode::BAD_REQUEST);

        let res_missing_wallet = app
            .clone()
            .oneshot(
                Request::builder()
                    .method(Method::POST)
                    .uri("/api/swap")
                    .header("Content-Type", "application/json")
                    .body(Body::from(
                        r#"{"userPublicKey":" ","quoteResponse":{"outAmount":"1"}}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res_missing_wallet.status(), StatusCode::BAD_REQUEST);

        let res_invalid_wallet = app
            .oneshot(
                Request::builder()
                    .method(Method::POST)
                    .uri("/api/swap")
                    .header("Content-Type", "application/json")
                    .body(Body::from(
                        r#"{"userPublicKey":"bad-key","quoteResponse":{"outAmount":"1"}}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res_invalid_wallet.status(), StatusCode::BAD_REQUEST);
    }
}
