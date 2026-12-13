use std::sync::Arc;

use axum::{
    Json,
    extract::{Query, State},
    http::StatusCode,
    response::IntoResponse,
};
use serde::Deserialize;

use crate::{
    error::AppError,
    services::{
        helius,
        solana_tx::is_valid_solana_pubkey,
    },
    state::AppState,
};

#[derive(Debug, Deserialize)]
pub struct BalancesQuery {
    pub wallet: Option<String>,
    pub refresh: Option<bool>,
    pub mint: Option<String>,
}

/// `GET /api/balances?wallet=...&mint=...` — returns native SOL + SPL/Token-2022 balances using concurrent RPC & 6s TTL cache.
pub async fn handle_get_balances(
    State(state): State<Arc<AppState>>,
    Query(query): Query<BalancesQuery>,
) -> Result<impl IntoResponse, AppError> {
    let wallet = query.wallet.unwrap_or_default().trim().to_string();
    if wallet.is_empty() || !is_valid_solana_pubkey(&wallet) {
        return Err(AppError::BadRequest(
            "Valid Solana wallet query parameter is required".to_string(),
        ));
    }

    let extra_mint = query
        .mint
        .as_deref()
        .map(str::trim)
        .filter(|m| !m.is_empty() && is_valid_solana_pubkey(m))
        .map(str::to_string);

    let cache_key = match &extra_mint {
        Some(m) => format!("{wallet}:{m}"),
        None => wallet.clone(),
    };

    let force_refresh = query.refresh.unwrap_or(false);
    if !force_refresh && let Some(cached) = state.balance_cache.get(&cache_key) {
        return Ok((StatusCode::OK, Json(cached)));
    }

    let balances = helius::get_wallet_balances(
        &state.http_client,
        &state.config,
        &wallet,
        extra_mint.as_deref(),
    )
    .await
    .map_err(|err| {
        tracing::error!(wallet = %wallet, error = %err, "handle_get_balances RPC error");
        AppError::BadGateway("Failed to fetch Solana balances".to_string())
    })?;

    state.balance_cache.insert(cache_key, balances.clone());

    Ok((StatusCode::OK, Json(balances)))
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
    async fn test_balances_validation() {
        let app = build_router(test_state_with_config(None));

        for uri in ["/api/balances", "/api/balances?wallet=not-a-pubkey"] {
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
