use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::Duration,
};

use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
    response::IntoResponse,
};
use serde::Deserialize;
use tokio::sync::watch;

use crate::{
    error::AppError,
    repository,
    services::{discovery, helius, solana_tx::is_valid_solana_pubkey},
    state::AppState,
};

#[derive(Debug, Deserialize)]
pub struct OhlcvQuery {
    pub tf: Option<String>,
    pub refresh: Option<bool>,
}

#[derive(Debug, Deserialize)]
pub struct TradesQuery {
    pub refresh: Option<bool>,
}

struct InFlightGuard<T: Clone> {
    map: Arc<Mutex<HashMap<String, watch::Receiver<Option<T>>>>>,
    key: String,
    tx: Option<watch::Sender<Option<T>>>,
}

impl<T: Clone> Drop for InFlightGuard<T> {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.map.lock() {
            guard.remove(&self.key);
        }
    }
}

fn ohlcv_ttl_for_tf(tf: &str, has_candles: bool) -> Duration {
    if !has_candles {
        return Duration::from_secs(5);
    }
    match tf {
        "1m" | "5m" => Duration::from_secs(45),
        "15m" | "1h" => Duration::from_secs(90),
        "4h" | "1d" => Duration::from_secs(240),
        _ => Duration::from_secs(90),
    }
}

fn validate_mint(mint: &str) -> Result<String, AppError> {
    let clean = mint.trim();
    if clean.is_empty() || !is_valid_solana_pubkey(clean) {
        return Err(AppError::BadRequest(
            "Valid Solana token mint address is required".to_string(),
        ));
    }
    Ok(clean.to_string())
}

/// `GET /api/tokens/{mint}/overview` — combines live pair metrics, Jupiter price fallback, and Solana RPC `getAccountInfo`.
pub async fn handle_token_overview(
    State(state): State<Arc<AppState>>,
    Path(mint): Path<String>,
) -> Result<impl IntoResponse, AppError> {
    let mint = validate_mint(&mint)?;
    if let Some(cached) = state.overview_cache.get(&mint) {
        return Ok((StatusCode::OK, Json(cached)));
    }

    if let Some(fresh) = discovery::fetch_token_overview(
        &state.http_client,
        &state.config,
        &state.pool_cache,
        &mint,
    )
    .await
    {
        state.overview_cache.insert(mint, fresh.clone());
        return Ok((StatusCode::OK, Json(fresh)));
    }

    if let Some(stale) = state.overview_cache.get_stale(&mint) {
        return Ok((StatusCode::OK, Json(stale)));
    }

    Err(AppError::NotFound("Token overview not found".to_string()))
}

/// `GET /api/tokens/{mint}/audit` — real on-chain Mint/Freeze authority & top-20 holder concentration audit.
pub async fn handle_token_audit(
    State(state): State<Arc<AppState>>,
    Path(mint): Path<String>,
) -> Result<impl IntoResponse, AppError> {
    let mint = validate_mint(&mint)?;
    if let Some(cached) = state.audit_cache.get(&mint) {
        return Ok((StatusCode::OK, Json(cached)));
    }

    match helius::get_token_audit(&state.http_client, &state.config, &mint).await {
        Ok(audit) => {
            state.audit_cache.insert(mint, audit.clone());
            Ok((StatusCode::OK, Json(audit)))
        }
        Err(err) => {
            if let Some(stale) = state.audit_cache.get_stale(&mint) {
                return Ok((StatusCode::OK, Json(stale)));
            }
            tracing::warn!(mint = %mint, error = %err, "handle_token_audit RPC error");
            Err(AppError::BadGateway(
                "Unable to inspect token on-chain authority state".to_string(),
            ))
        }
    }
}

/// `GET /api/tokens/{mint}/ohlcv?tf=1m|5m|15m|1h|4h|1d&refresh=bool` — tiered OHLCV with per-key in-flight deduplication.
pub async fn handle_token_ohlcv(
    State(state): State<Arc<AppState>>,
    Path(mint): Path<String>,
    Query(query): Query<OhlcvQuery>,
) -> Result<impl IntoResponse, AppError> {
    let mint = validate_mint(&mint)?;
    let tf = query.tf.as_deref().unwrap_or("15m").trim().to_ascii_lowercase();
    let force_refresh = query.refresh.unwrap_or(false);
    let cache_key = format!("{mint}:{tf}");

    if !force_refresh && let Some(cached) = state.ohlcv_cache.get(&cache_key) {
        return Ok((StatusCode::OK, Json(cached)));
    }

    let mut wait_rx: Option<watch::Receiver<Option<discovery::OhlcvResponse>>> = None;
    let mut leader_guard: Option<InFlightGuard<discovery::OhlcvResponse>> = None;

    if let Ok(mut inflight) = state.ohlcv_inflight.lock() {
        if let Some(existing) = inflight.get(&cache_key) {
            wait_rx = Some(existing.clone());
        } else {
            let (tx, rx) = watch::channel(None);
            inflight.insert(cache_key.clone(), rx);
            leader_guard = Some(InFlightGuard {
                map: Arc::clone(&state.ohlcv_inflight),
                key: cache_key.clone(),
                tx: Some(tx),
            });
        }
    }

    if let Some(mut rx) = wait_rx {
        if let Some(res) = rx.borrow().clone() {
            return Ok((StatusCode::OK, Json(res)));
        }
        if rx.changed().await.is_ok()
            && let Some(res) = rx.borrow().clone()
        {
            return Ok((StatusCode::OK, Json(res)));
        }
    }

    let stale = state.ohlcv_cache.get_stale(&cache_key);
    let fresh = discovery::fetch_token_ohlcv(
        &state.http_client,
        &state.config,
        &state.pool_cache,
        &mint,
        &tf,
        stale,
    )
    .await;

    let ttl = ohlcv_ttl_for_tf(&tf, !fresh.candles.is_empty());
    state.ohlcv_cache.insert_with_ttl(cache_key, fresh.clone(), ttl);

    if let Some(mut guard) = leader_guard
        && let Some(tx) = guard.tx.take()
    {
        let _ = tx.send(Some(fresh.clone()));
    }

    Ok((StatusCode::OK, Json(fresh)))
}

/// `GET /api/tokens/{mint}/trades?refresh=bool` — recent on-chain trades with in-flight deduplication and Lightyear DB fallback.
pub async fn handle_token_trades(
    State(state): State<Arc<AppState>>,
    Path(mint): Path<String>,
    Query(query): Query<TradesQuery>,
) -> Result<impl IntoResponse, AppError> {
    let mint = validate_mint(&mint)?;
    let force_refresh = query.refresh.unwrap_or(false);
    if !force_refresh && let Some(cached) = state.trades_cache.get(&mint) {
        return Ok((StatusCode::OK, Json(cached)));
    }

    let mut wait_rx: Option<watch::Receiver<Option<discovery::TradesResponse>>> = None;
    let mut leader_guard: Option<InFlightGuard<discovery::TradesResponse>> = None;

    if let Ok(mut inflight) = state.trades_inflight.lock() {
        if let Some(existing) = inflight.get(&mint) {
            wait_rx = Some(existing.clone());
        } else {
            let (tx, rx) = watch::channel(None);
            inflight.insert(mint.clone(), rx);
            leader_guard = Some(InFlightGuard {
                map: Arc::clone(&state.trades_inflight),
                key: mint.clone(),
                tx: Some(tx),
            });
        }
    }

    if let Some(mut rx) = wait_rx {
        if let Some(res) = rx.borrow().clone() {
            return Ok((StatusCode::OK, Json(res)));
        }
        if rx.changed().await.is_ok()
            && let Some(res) = rx.borrow().clone()
        {
            return Ok((StatusCode::OK, Json(res)));
        }
    }

    let stale = state.trades_cache.get_stale(&mint);
    let mut fresh =
        discovery::fetch_token_trades(&state.http_client, &state.pool_cache, &mint, stale).await;
    if fresh.trades.is_empty() {
        let lookup_sym = helius::SUPPORTED_MINTS
            .iter()
            .find(|&&(_, m, _)| m == mint)
            .map(|&(s, _, _)| s)
            .unwrap_or(&mint);
        if let Ok(db_rows) = repository::get_recent_transactions_for_token(&state.db, lookup_sym).await
            && !db_rows.is_empty()
        {
            fresh.trades = db_rows
                .into_iter()
                .map(|tx| {
                    let is_buy = tx.output_token.eq_ignore_ascii_case(lookup_sym);
                    let token_amount = if is_buy {
                        tx.out_amount
                            .as_deref()
                            .and_then(|s| s.parse::<f64>().ok())
                            .unwrap_or(0.0)
                    } else {
                        tx.amount.parse::<f64>().unwrap_or(0.0)
                    };
                    discovery::TradeRow {
                        tx_hash: tx.tx_signature,
                        timestamp: tx.created_at.to_rfc3339(),
                        side: if is_buy { "buy" } else { "sell" }.to_string(),
                        price_usd: 0.0,
                        volume_usd: 0.0,
                        token_amount,
                        maker: "Lightyear".to_string(),
                    }
                })
                .collect();
            fresh.source = "Lightyear DB".to_string();
        }
    }

    let ttl = if fresh.trades.is_empty() {
        Duration::from_secs(4)
    } else {
        Duration::from_secs(8)
    };
    state.trades_cache.insert_with_ttl(mint, fresh.clone(), ttl);

    if let Some(mut guard) = leader_guard
        && let Some(tx) = guard.tx.take()
    {
        let _ = tx.send(Some(fresh.clone()));
    }

    Ok((StatusCode::OK, Json(fresh)))
}
