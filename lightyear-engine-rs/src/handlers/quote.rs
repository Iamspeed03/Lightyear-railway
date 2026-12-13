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
        solana_tx::is_valid_solana_pubkey,
        tax::{TDS_TAX_RATE_LABEL, calculate_tds},
    },
    state::AppState,
};

const DEFAULT_SLIPPAGE_BPS: i32 = 50;
const MAX_SLIPPAGE_BPS: i32 = 5000;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuoteQuery {
    pub input_mint: Option<String>,
    pub output_mint: Option<String>,
    pub amount: Option<String>,
    pub slippage_bps: Option<i32>,
}

/// `GET /api/quote` — validates params, queries Jupiter quote, computes 1% TDS estimate, returns camelCase quote + raw `quoteResponse`.
pub async fn handle_get_quote(
    State(state): State<Arc<AppState>>,
    Query(query): Query<QuoteQuery>,
) -> Result<impl IntoResponse, AppError> {
    let input_mint = query.input_mint.unwrap_or_default().trim().to_string();
    let output_mint = query.output_mint.unwrap_or_default().trim().to_string();
    let amount = query.amount.unwrap_or_default().trim().to_string();
    let slippage_bps = query.slippage_bps.unwrap_or(DEFAULT_SLIPPAGE_BPS);

    if input_mint.is_empty() || output_mint.is_empty() || amount.is_empty() {
        return Err(AppError::BadRequest(
            "inputMint, outputMint, and amount are required".to_string(),
        ));
    }

    if !is_valid_solana_pubkey(&input_mint) || !is_valid_solana_pubkey(&output_mint) {
        return Err(AppError::BadRequest(
            "inputMint and outputMint must be valid Solana mint addresses".to_string(),
        ));
    }

    if input_mint == output_mint {
        return Err(AppError::BadRequest(
            "inputMint and outputMint must be different".to_string(),
        ));
    }

    if !(1..=MAX_SLIPPAGE_BPS).contains(&slippage_bps) {
        return Err(AppError::BadRequest(
            "slippageBps must be between 1 and 5000".to_string(),
        ));
    }

    let parsed_amount = Decimal::from_str_exact(&amount).ok();
    let valid_positive_int =
        parsed_amount.is_some_and(|d| d.fract().is_zero() && !d.is_sign_negative() && !d.is_zero());
    if !valid_positive_int {
        return Err(AppError::BadRequest(
            "amount must be a positive integer in atomic base units".to_string(),
        ));
    }

    let cache_key = format!("{input_mint}:{output_mint}:{amount}:{slippage_bps}");
    if let Some(cached) = state.quote_cache.get(&cache_key) {
        return Ok((StatusCode::OK, Json(cached)));
    }

    let (quote, raw_map) = jupiter::get_quote(
        &state.http_client,
        &state.config,
        &input_mint,
        &output_mint,
        &amount,
        slippage_bps,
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
    let response = EnrichedQuoteResponse {
        input_mint: quote.input_mint,
        in_amount: quote.in_amount,
        output_mint: quote.output_mint,
        out_amount: quote.out_amount,
        other_amount_threshold: quote.other_amount_threshold,
        slippage_bps: if quote.slippage_bps > 0 {
            quote.slippage_bps
        } else {
            slippage_bps
        },
        price_impact_pct: quote.price_impact_pct,
        route_plan: quote.route_plan,
        context_slot: quote.context_slot,
        time_taken: quote.time_taken,
        tds_estimate: ComplianceInfo {
            gross_output,
            tds_deducted,
            net_output,
            tax_rate: TDS_TAX_RATE_LABEL,
        },
        quote_response: raw_map,
    };

    state.quote_cache.insert(cache_key, response.clone());

    Ok((StatusCode::OK, Json(response)))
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
        let sol = "So11111111111111111111111111111111111111112";
        let usdc = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

        for uri in [
            format!("/api/quote?inputMint={sol}&outputMint={usdc}&amount=-5"),
            format!("/api/quote?inputMint={sol}&outputMint={usdc}&amount=1.5"),
            format!("/api/quote?inputMint={sol}&outputMint={usdc}&amount=0"),
            format!("/api/quote?inputMint={sol}&outputMint={usdc}"),
            format!("/api/quote?inputMint={sol}&outputMint={sol}&amount=1000"),
            format!("/api/quote?inputMint={sol}&outputMint={usdc}&amount=1000&slippageBps=9000"),
            format!("/api/quote?inputMint=bad&outputMint={usdc}&amount=1000"),
        ] {
            let res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method(Method::GET)
                        .uri(&uri)
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(res.status(), StatusCode::BAD_REQUEST, "uri={uri}");
        }
    }
}
