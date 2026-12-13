use std::sync::Arc;

use axum::{
    extract::State,
    http::{StatusCode, header},
    response::IntoResponse,
};

use crate::{
    error::AppError,
    handlers::AppJson,
    models::quote::LocalSwapRequest,
    services::jupiter::{self, JupiterError},
    state::AppState,
};

/// `POST /api/swap` — forwards quote to Jupiter `/swap` and returns raw unsigned transaction JSON verbatim.
pub async fn handle_execute_swap(
    State(state): State<Arc<AppState>>,
    AppJson(req): AppJson<LocalSwapRequest>,
) -> Result<impl IntoResponse, AppError> {
    let user_wallet = req.user_public_key.trim();
    if user_wallet.is_empty() {
        return Err(AppError::BadRequest(
            "User wallet address is required".to_string(),
        ));
    }

    let Some(quote_response) = req.quote_response.as_ref().filter(|m| !m.is_empty()) else {
        return Err(AppError::BadRequest(
            "quoteResponse is required".to_string(),
        ));
    };

    let body_bytes = jupiter::build_swap_transaction(
        &state.http_client,
        &state.config,
        user_wallet,
        quote_response,
    )
    .await
    .map_err(|err| {
        tracing::error!(error = %err, "handle_execute_swap error");
        match err {
            JupiterError::Upstream { status, body } => AppError::UpstreamVerbatim { status, body },
            _ => AppError::BadGateway("Failed to reach Jupiter API".to_string()),
        }
    })?;

    Ok((
        StatusCode::OK,
        [(header::CONTENT_TYPE, "application/json")],
        body_bytes,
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

        let res_missing_quote = app
            .clone()
            .oneshot(
                Request::builder()
                    .method(Method::POST)
                    .uri("/api/swap")
                    .header("Content-Type", "application/json")
                    .body(Body::from(r#"{"userPublicKey":"Wallet111"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res_missing_quote.status(), StatusCode::BAD_REQUEST);

        let res_missing_wallet = app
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
    }
}
