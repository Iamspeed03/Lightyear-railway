use std::sync::Arc;

use axum::{
    Json,
    extract::{Query, State},
    http::StatusCode,
    response::IntoResponse,
};
use rust_decimal::Decimal;
use serde::Deserialize;

use crate::{
    error::AppError,
    models::quote::{ComplianceInfo, EnrichedQuoteResponse},
    services::{
        jupiter::{self, JupiterError},
        tax::{TDS_TAX_RATE_LABEL, calculate_tds},
    },
    state::AppState,
};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuoteQuery {
    pub input_mint: Option<String>,
    pub output_mint: Option<String>,
    pub amount: Option<String>,
}

/// `GET /api/quote` — fetches Jupiter quote, computes 1% TDS via `rust_decimal`, returns `{route_data, compliance}`.
pub async fn handle_get_quote(
    State(state): State<Arc<AppState>>,
    Query(query): Query<QuoteQuery>,
) -> Result<impl IntoResponse, AppError> {
    let input_mint = query.input_mint.unwrap_or_default();
    let output_mint = query.output_mint.unwrap_or_default();
    let amount = query.amount.unwrap_or_default();

    let input_mint = input_mint.trim();
    let output_mint = output_mint.trim();
    let amount = amount.trim();

    if input_mint.is_empty() || output_mint.is_empty() || amount.is_empty() {
        return Err(AppError::BadRequest(
            "Missing required parameters".to_string(),
        ));
    }

    let parsed_amount = Decimal::from_str_exact(amount).ok();
    let valid_positive_int =
        parsed_amount.is_some_and(|d| d.fract().is_zero() && !d.is_sign_negative() && !d.is_zero());
    if !valid_positive_int {
        return Err(AppError::BadRequest(
            "amount must be a positive integer in base units".to_string(),
        ));
    }

    let quote = jupiter::get_quote(
        &state.http_client,
        &state.config,
        input_mint,
        output_mint,
        amount,
    )
    .await
    .map_err(|err| {
        tracing::error!(error = %err, "handle_get_quote upstream error");
        match err {
            JupiterError::Upstream {
                status: StatusCode::BAD_REQUEST,
                body,
            } => AppError::BadRequest(format!("Invalid quote parameters: {body}")),
            JupiterError::Upstream { .. } => {
                AppError::BadGateway("Upstream quote service error".to_string())
            }
            _ => AppError::BadGateway("Failed to fetch quote".to_string()),
        }
    })?;

    let (tds_deducted, net_output) = calculate_tds(&quote.out_amount).map_err(|err| {
        tracing::error!(error = %err, "handle_get_quote compliance calculation error");
        AppError::Internal("Failed to calculate compliance data".to_string())
    })?;

    let gross_output = quote.out_amount.clone();

    Ok((
        StatusCode::OK,
        Json(EnrichedQuoteResponse {
            route_data: quote,
            compliance: ComplianceInfo {
                gross_output,
                tds_deducted,
                net_output,
                tax_rate: TDS_TAX_RATE_LABEL,
            },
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
    async fn test_get_quote_validation() {
        let app = build_router(test_state_with_config(None));

        for uri in [
            "/api/quote?inputMint=A&outputMint=B&amount=-5",
            "/api/quote?inputMint=A&outputMint=B&amount=1.5",
            "/api/quote?inputMint=A&outputMint=B&amount=0",
            "/api/quote?inputMint=A&outputMint=B",
        ] {
            let res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method(Method::GET)
                        .uri(uri)
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(res.status(), StatusCode::BAD_REQUEST, "uri={uri}");
        }
    }
}
