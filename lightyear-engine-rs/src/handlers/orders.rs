use std::{
    sync::{
        Arc,
        atomic::{AtomicU64, Ordering},
    },
    time::{SystemTime, UNIX_EPOCH},
};

use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
    response::IntoResponse,
};
use serde::Deserialize;
use serde_json::json;

use crate::{
    error::AppError,
    handlers::AppJson,
    repository::{self, LimitOrder, RepoError},
    services::{discovery, solana_tx::is_valid_solana_pubkey},
    state::AppState,
};

static ORDER_SEQ: AtomicU64 = AtomicU64::new(1);

fn generate_order_uuid() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0);
    let seq = ORDER_SEQ.fetch_add(1, Ordering::Relaxed);
    let a = (nanos >> 16) ^ seq.wrapping_mul(0x9e37_79b9);
    let b = ((nanos & 0xffff) ^ (seq >> 8)) as u16;
    let c = (0x4000 | ((nanos ^ seq) & 0x0fff)) as u16;
    let d = (0x8000 | (((nanos >> 12) ^ seq.wrapping_mul(17)) & 0x3fff)) as u16;
    let e = nanos.wrapping_mul(0x517c_c1b7_2722_0a95) ^ seq.wrapping_mul(0x9e37_79b9_7f4a_7c15);
    format!(
        "{:08x}-{:04x}-{:04x}-{:04x}-{:012x}",
        a as u32,
        b,
        c,
        d,
        e & 0xffff_ffff_ffff
    )
}

#[derive(Debug, Deserialize)]
pub struct OrdersQuery {
    pub wallet: Option<String>,
    pub mint: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateOrderRequest {
    #[serde(default)]
    pub user_wallet: String,
    #[serde(default)]
    pub side: String,
    #[serde(default)]
    pub input_mint: String,
    #[serde(default)]
    pub output_mint: String,
    #[serde(default)]
    pub input_amount: String,
    pub target_price_usd: f64,
    #[serde(default = "default_slippage_bps")]
    pub slippage_bps: i32,
}

fn default_slippage_bps() -> i32 {
    100
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchOrderRequest {
    #[serde(default)]
    pub user_wallet: String,
    #[serde(default)]
    pub status: String,
    pub tx_signature: Option<String>,
}

pub fn should_trigger_order(order: &LimitOrder, live_price_usd: f64) -> bool {
    if order.status != "open" || !live_price_usd.is_finite() || live_price_usd <= 0.0 {
        return false;
    }
    if order.side == "buy" {
        live_price_usd <= order.target_price_usd
    } else {
        live_price_usd >= order.target_price_usd
    }
}

/// `GET /api/orders?wallet=...&mint=...` — lists limit orders and transitions matched `open` orders to `triggered`.
pub async fn handle_list_orders(
    State(state): State<Arc<AppState>>,
    Query(q): Query<OrdersQuery>,
) -> Result<impl IntoResponse, AppError> {
    let wallet = q.wallet.unwrap_or_default().trim().to_string();
    if wallet.is_empty() || !is_valid_solana_pubkey(&wallet) {
        return Err(AppError::BadRequest(
            "Valid Solana wallet query parameter is required".to_string(),
        ));
    }

    let mint_filter = q
        .mint
        .as_deref()
        .map(str::trim)
        .filter(|m| !m.is_empty() && is_valid_solana_pubkey(m));

    let mut orders = repository::list_limit_orders(&state.db, &wallet, mint_filter)
        .await
        .map_err(|err| {
            tracing::error!(wallet = %wallet, error = %err, "list_limit_orders failed");
            AppError::Internal("Failed to fetch limit orders".to_string())
        })?;

    // Check open orders against live USD price of target token
    let tracked_mints: Vec<String> = orders
        .iter()
        .filter(|o| o.status == "open")
        .map(|o| {
            if o.side == "buy" {
                o.output_mint.clone()
            } else {
                o.input_mint.clone()
            }
        })
        .collect();

    if !tracked_mints.is_empty() {
        let prices =
            discovery::fetch_usd_prices_for_mints(&state.http_client, &state.config, &tracked_mints)
                .await;
        let mut newly_triggered = Vec::new();
        for o in &mut orders {
            let target_mint = if o.side == "buy" {
                &o.output_mint
            } else {
                &o.input_mint
            };
            if let Some(&live_price) = prices.get(target_mint)
                && should_trigger_order(o, live_price)
            {
                o.status = "triggered".to_string();
                newly_triggered.push(o.id.clone());
            }
        }
        if !newly_triggered.is_empty() {
            let _ = repository::mark_orders_triggered(&state.db, &newly_triggered).await;
        }
    }

    Ok((StatusCode::OK, Json(json!({ "orders": orders }))))
}

/// `POST /api/orders` — creates a non-custodial limit order in PostgreSQL.
pub async fn handle_create_order(
    State(state): State<Arc<AppState>>,
    AppJson(req): AppJson<CreateOrderRequest>,
) -> Result<impl IntoResponse, AppError> {
    let wallet = req.user_wallet.trim();
    if wallet.is_empty() || !is_valid_solana_pubkey(wallet) {
        return Err(AppError::BadRequest(
            "Valid userWallet is required".to_string(),
        ));
    }

    let side = req.side.trim().to_ascii_lowercase();
    if side != "buy" && side != "sell" {
        return Err(AppError::BadRequest(
            "side must be 'buy' or 'sell'".to_string(),
        ));
    }

    let input_mint = req.input_mint.trim();
    let output_mint = req.output_mint.trim();
    if !is_valid_solana_pubkey(input_mint)
        || !is_valid_solana_pubkey(output_mint)
        || input_mint == output_mint
    {
        return Err(AppError::BadRequest(
            "Valid distinct inputMint and outputMint are required".to_string(),
        ));
    }

    let input_amount = req.input_amount.trim();
    let parsed_amt = input_amount.parse::<u128>().unwrap_or(0);
    if parsed_amt == 0 {
        return Err(AppError::BadRequest(
            "inputAmount must be a positive atomic integer string".to_string(),
        ));
    }

    if !req.target_price_usd.is_finite() || req.target_price_usd <= 0.0 {
        return Err(AppError::BadRequest(
            "targetPriceUsd must be greater than zero".to_string(),
        ));
    }

    if !(1..=5000).contains(&req.slippage_bps) {
        return Err(AppError::BadRequest(
            "slippageBps must be between 1 and 5000".to_string(),
        ));
    }

    let id = generate_order_uuid();
    let order = repository::create_limit_order(
        &state.db,
        &id,
        wallet,
        &side,
        input_mint,
        output_mint,
        input_amount,
        req.target_price_usd,
        req.slippage_bps,
    )
    .await
    .map_err(|err| {
        tracing::error!(wallet = %wallet, error = %err, "create_limit_order failed");
        AppError::Internal("Failed to create limit order".to_string())
    })?;

    Ok((StatusCode::CREATED, Json(json!({ "order": order }))))
}

/// `PATCH /api/orders/{id}` — updates a triggered/open order to `executed` (with `txSignature`) or `cancelled`.
pub async fn handle_patch_order(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    AppJson(req): AppJson<PatchOrderRequest>,
) -> Result<impl IntoResponse, AppError> {
    let wallet = req.user_wallet.trim();
    if wallet.is_empty() || !is_valid_solana_pubkey(wallet) {
        return Err(AppError::BadRequest(
            "Valid userWallet is required".to_string(),
        ));
    }

    let next_status = req.status.trim().to_ascii_lowercase();
    if next_status != "executed" && next_status != "cancelled" {
        return Err(AppError::BadRequest(
            "status must be 'executed' or 'cancelled'".to_string(),
        ));
    }

    let sig = req
        .tx_signature
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if next_status == "executed" && sig.is_none() {
        return Err(AppError::BadRequest(
            "txSignature is required when marking an order executed".to_string(),
        ));
    }

    match repository::update_limit_order_status(&state.db, id.trim(), wallet, &next_status, sig)
        .await
    {
        Ok(order) => Ok((StatusCode::OK, Json(json!({ "order": order })))),
        Err(RepoError::NotFound) => Err(AppError::NotFound("Limit order not found".to_string())),
        Err(err) => {
            tracing::error!(id = %id, error = %err, "update_limit_order_status failed");
            Err(AppError::Internal("Failed to update limit order".to_string()))
        }
    }
}

/// `DELETE /api/orders/{id}?wallet=...` — cancels an order owned by the wallet.
pub async fn handle_delete_order(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Query(q): Query<OrdersQuery>,
) -> Result<impl IntoResponse, AppError> {
    let wallet = q.wallet.unwrap_or_default().trim().to_string();
    if wallet.is_empty() || !is_valid_solana_pubkey(&wallet) {
        return Err(AppError::BadRequest(
            "Valid Solana wallet query parameter is required".to_string(),
        ));
    }

    match repository::cancel_limit_order(&state.db, id.trim(), &wallet).await {
        Ok(()) => Ok((StatusCode::OK, Json(json!({ "ok": true, "id": id })))),
        Err(RepoError::NotFound) => Err(AppError::NotFound("Limit order not found".to_string())),
        Err(err) => {
            tracing::error!(id = %id, error = %err, "cancel_limit_order failed");
            Err(AppError::Internal("Failed to cancel limit order".to_string()))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Utc;

    fn sample_order(side: &str, target: f64, status: &str) -> LimitOrder {
        LimitOrder {
            id: generate_order_uuid(),
            user_wallet: "So11111111111111111111111111111111111111112".to_string(),
            side: side.to_string(),
            input_mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v".to_string(),
            output_mint: "So11111111111111111111111111111111111111112".to_string(),
            input_amount: "1000000".to_string(),
            target_price_usd: target,
            slippage_bps: 100,
            status: status.to_string(),
            tx_signature: None,
            created_at: Utc::now(),
            updated_at: Utc::now(),
        }
    }

    #[test]
    fn test_limit_order_trigger_evaluation() {
        let buy = sample_order("buy", 55.0, "open");
        assert!(should_trigger_order(&buy, 54.5));
        assert!(should_trigger_order(&buy, 55.0));
        assert!(!should_trigger_order(&buy, 56.0));

        let sell = sample_order("sell", 65.0, "open");
        assert!(should_trigger_order(&sell, 65.0));
        assert!(should_trigger_order(&sell, 66.2));
        assert!(!should_trigger_order(&sell, 64.9));

        let executed = sample_order("buy", 55.0, "executed");
        assert!(!should_trigger_order(&executed, 50.0));
    }
}
