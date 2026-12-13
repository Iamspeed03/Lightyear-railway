use std::sync::Arc;

use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
    response::IntoResponse,
};
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::{
    error::AppError,
    handlers::AppJson,
    repository,
    services::solana_tx::is_valid_solana_pubkey,
    state::AppState,
};

#[derive(Debug, Deserialize)]
pub struct WalletQuery {
    pub wallet: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchlistPostRequest {
    #[serde(default)]
    pub user_wallet: String,
    #[serde(default)]
    pub mint: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchlistResponse {
    pub wallet: String,
    pub mints: Vec<String>,
    pub items: Vec<repository::WatchlistItem>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertPresetRequest {
    #[serde(default)]
    pub user_wallet: String,
    pub preset_slot: i16,
    pub slippage_bps: i32,
    pub max_priority_lamports: i64,
    #[serde(default)]
    pub quick_amounts: Vec<f64>,
    #[serde(default = "default_mev_guard")]
    pub mev_guard: bool,
}

fn default_mev_guard() -> bool {
    true
}

fn validate_wallet(raw: Option<&str>) -> Result<String, AppError> {
    let w = raw.unwrap_or_default().trim();
    if w.is_empty() || !is_valid_solana_pubkey(w) {
        return Err(AppError::BadRequest(
            "Valid Solana wallet address is required".to_string(),
        ));
    }
    Ok(w.to_string())
}

/// `GET /api/watchlist?wallet=...`
pub async fn handle_get_watchlist(
    State(state): State<Arc<AppState>>,
    Query(q): Query<WalletQuery>,
) -> Result<impl IntoResponse, AppError> {
    let wallet = validate_wallet(q.wallet.as_deref())?;
    let items = repository::get_watchlist(&state.db, &wallet)
        .await
        .map_err(|err| {
            tracing::error!(wallet = %wallet, error = %err, "get_watchlist failed");
            AppError::Internal("Failed to load watchlist".to_string())
        })?;
    let mints = items.iter().map(|i| i.mint.clone()).collect();
    Ok((StatusCode::OK, Json(WatchlistResponse { wallet, mints, items })))
}

/// `POST /api/watchlist`
pub async fn handle_add_watchlist(
    State(state): State<Arc<AppState>>,
    AppJson(req): AppJson<WatchlistPostRequest>,
) -> Result<impl IntoResponse, AppError> {
    let wallet = validate_wallet(Some(&req.user_wallet))?;
    let mint = req.mint.trim();
    if mint.is_empty() || !is_valid_solana_pubkey(mint) {
        return Err(AppError::BadRequest("Valid Solana mint is required".to_string()));
    }

    repository::add_watchlist(&state.db, &wallet, mint)
        .await
        .map_err(|err| {
            tracing::error!(wallet = %wallet, mint = %mint, error = %err, "add_watchlist failed");
            AppError::Internal("Failed to save watchlist token".to_string())
        })?;

    Ok((StatusCode::CREATED, Json(json!({ "ok": true, "mint": mint }))))
}

/// `DELETE /api/watchlist/{mint}?wallet=...`
pub async fn handle_remove_watchlist(
    State(state): State<Arc<AppState>>,
    Path(mint): Path<String>,
    Query(q): Query<WalletQuery>,
) -> Result<impl IntoResponse, AppError> {
    let wallet = validate_wallet(q.wallet.as_deref())?;
    let clean_mint = mint.trim();
    if clean_mint.is_empty() || !is_valid_solana_pubkey(clean_mint) {
        return Err(AppError::BadRequest("Valid Solana mint is required".to_string()));
    }

    repository::remove_watchlist(&state.db, &wallet, clean_mint)
        .await
        .map_err(|err| {
            tracing::error!(wallet = %wallet, mint = %clean_mint, error = %err, "remove_watchlist failed");
            AppError::Internal("Failed to remove watchlist token".to_string())
        })?;

    Ok((StatusCode::OK, Json(json!({ "ok": true, "mint": clean_mint }))))
}

/// `GET /api/presets?wallet=...` — returns P1/P2/P3 presets (with defaults when disconnected/uncustomized).
pub async fn handle_get_presets(
    State(state): State<Arc<AppState>>,
    Query(q): Query<WalletQuery>,
) -> Result<impl IntoResponse, AppError> {
    let raw_wallet = q.wallet.unwrap_or_default().trim().to_string();
    if raw_wallet.is_empty() {
        return Ok((
            StatusCode::OK,
            Json(json!({ "presets": repository::default_presets() })),
        ));
    }
    if !is_valid_solana_pubkey(&raw_wallet) {
        return Err(AppError::BadRequest("Valid Solana wallet is required".to_string()));
    }

    let presets = repository::get_presets(&state.db, &raw_wallet)
        .await
        .map_err(|err| {
            tracing::error!(wallet = %raw_wallet, error = %err, "get_presets failed");
            AppError::Internal("Failed to load trading presets".to_string())
        })?;

    Ok((StatusCode::OK, Json(json!({ "presets": presets }))))
}

/// `PUT /api/presets` — updates a wallet's P1/P2/P3 slippage, priority fee cap, and quick amounts.
pub async fn handle_upsert_preset(
    State(state): State<Arc<AppState>>,
    AppJson(req): AppJson<UpsertPresetRequest>,
) -> Result<impl IntoResponse, AppError> {
    let wallet = validate_wallet(Some(&req.user_wallet))?;
    if !(1..=3).contains(&req.preset_slot) {
        return Err(AppError::BadRequest(
            "presetSlot must be 1, 2, or 3".to_string(),
        ));
    }
    if !(1..=5000).contains(&req.slippage_bps) {
        return Err(AppError::BadRequest(
            "slippageBps must be between 1 and 5000".to_string(),
        ));
    }

    let clamped_priority = req.max_priority_lamports.clamp(50_000, 10_000_000);
    let clean_amounts: Vec<f64> = req
        .quick_amounts
        .iter()
        .copied()
        .filter(|v| v.is_finite() && *v > 0.0)
        .take(4)
        .collect();
    let final_amounts = if clean_amounts.is_empty() {
        vec![0.05, 0.1, 0.25, 0.5]
    } else {
        clean_amounts
    };

    let updated = repository::upsert_preset(
        &state.db,
        &wallet,
        req.preset_slot,
        req.slippage_bps,
        clamped_priority,
        &final_amounts,
        req.mev_guard,
    )
    .await
    .map_err(|err| {
        tracing::error!(wallet = %wallet, error = %err, "upsert_preset failed");
        AppError::Internal("Failed to save trading preset".to_string())
    })?;

    Ok((StatusCode::OK, Json(json!({ "preset": updated }))))
}
