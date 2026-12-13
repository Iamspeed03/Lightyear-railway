use std::{
    collections::{HashMap, HashSet},
    sync::Arc,
};

use axum::{
    Json,
    extract::{Query, State},
    http::StatusCode,
    response::IntoResponse,
};
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::{
    error::AppError,
    repository,
    services::{discovery, helius, solana_tx::is_valid_solana_pubkey},
    state::AppState,
};

#[derive(Debug, Deserialize)]
pub struct PortfolioQuery {
    pub wallet: Option<String>,
    pub refresh: Option<bool>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PortfolioPosition {
    pub mint: String,
    pub symbol: String,
    pub decimals: u8,
    pub raw_amount: String,
    pub holding_amount: f64,
    pub price_usd: f64,
    pub holding_usd: f64,
    pub bought_usd: f64,
    pub sold_usd: f64,
    pub pnl_usd: f64,
    pub pnl_pct: f64,
}

fn symbol_to_mint(symbol_or_mint: &str) -> String {
    let trimmed = symbol_or_mint.trim();
    if is_valid_solana_pubkey(trimmed) {
        return trimmed.to_string();
    }
    let upper = trimmed.to_ascii_uppercase();
    helius::SUPPORTED_MINTS
        .iter()
        .find(|&&(sym, _, _)| sym == upper)
        .map(|&(_, mint, _)| mint.to_string())
        .unwrap_or_else(|| trimmed.to_string())
}

fn mint_to_symbol(mint: &str) -> String {
    helius::SUPPORTED_MINTS
        .iter()
        .find(|&&(_, m, _)| m == mint)
        .map(|&(sym, _, _)| sym.to_string())
        .unwrap_or_else(|| {
            if mint.len() >= 8 {
                format!("{}…{}", &mint[..4], &mint[mint.len() - 4..])
            } else {
                mint.to_string()
            }
        })
}

/// `GET /api/portfolio?wallet=...` — merges live RPC SOL/SPL balances, confirmed DB trades, and live USD prices.
pub async fn handle_get_portfolio(
    State(state): State<Arc<AppState>>,
    Query(q): Query<PortfolioQuery>,
) -> Result<impl IntoResponse, AppError> {
    let wallet = q.wallet.unwrap_or_default().trim().to_string();
    if wallet.is_empty() || !is_valid_solana_pubkey(&wallet) {
        return Err(AppError::BadRequest(
            "Valid Solana wallet query parameter is required".to_string(),
        ));
    }

    let force_refresh = q.refresh.unwrap_or(false);
    if !force_refresh && let Some(cached) = state.portfolio_cache.get(&wallet) {
        return Ok((StatusCode::OK, Json(cached)));
    }

    let (balances_res, txs_res, orders_res) = tokio::join!(
        helius::get_wallet_balances(&state.http_client, &state.config, &wallet, None),
        repository::get_transactions_by_wallet(&state.db, &wallet),
        repository::list_limit_orders(&state.db, &wallet, None)
    );

    let balances = balances_res.map_err(|err| {
        tracing::error!(wallet = %wallet, error = %err, "portfolio balances RPC failed");
        AppError::BadGateway("Failed to fetch Solana balances".to_string())
    })?;
    let txs = txs_res.unwrap_or_default();
    let orders = orders_res.unwrap_or_default();

    let mut mint_set: HashSet<String> = HashSet::new();
    for entry in &balances.tokens {
        if entry.raw_amount != "0" || !entry.symbol.is_empty() {
            mint_set.insert(entry.mint.clone());
        }
    }
    for tx in &txs {
        mint_set.insert(symbol_to_mint(&tx.input_token));
        mint_set.insert(symbol_to_mint(&tx.output_token));
    }

    let mint_list: Vec<String> = mint_set.into_iter().collect();
    let prices =
        discovery::fetch_usd_prices_for_mints(&state.http_client, &state.config, &mint_list).await;

    let mut bought_map: HashMap<String, f64> = HashMap::new();
    let mut sold_map: HashMap<String, f64> = HashMap::new();

    for tx in &txs {
        if tx.status == "FAILED" {
            continue;
        }
        let in_mint = symbol_to_mint(&tx.input_token);
        let out_mint = symbol_to_mint(&tx.output_token);
        let in_amt = tx.amount.parse::<f64>().unwrap_or(0.0);
        let out_amt = tx
            .out_amount
            .as_deref()
            .and_then(|s| s.parse::<f64>().ok())
            .unwrap_or(0.0);
        let in_usd = in_amt * prices.get(&in_mint).copied().unwrap_or(0.0);
        let out_usd = out_amt * prices.get(&out_mint).copied().unwrap_or(0.0);
        let trade_usd = if out_usd > 0.0 { out_usd } else { in_usd };

        *sold_map.entry(in_mint).or_insert(0.0) += trade_usd;
        *bought_map.entry(out_mint).or_insert(0.0) += trade_usd;
    }

    let mut positions: Vec<PortfolioPosition> = Vec::new();
    let mut total_balance_usd = 0.0;
    let mut total_pnl_usd = 0.0;
    let mut sol_balance = 0.0;

    for entry in &balances.tokens {
        let raw_u128 = entry.raw_amount.parse::<u128>().unwrap_or(0);
        let holding_amount = (raw_u128 as f64) / 10f64.powi(i32::from(entry.decimals));
        if entry.symbol == "SOL" {
            sol_balance = holding_amount;
        }
        let bought_usd = bought_map.get(&entry.mint).copied().unwrap_or(0.0);
        let sold_usd = sold_map.get(&entry.mint).copied().unwrap_or(0.0);
        if holding_amount <= 0.0 && bought_usd <= 0.0 && sold_usd <= 0.0 {
            continue;
        }
        let price_usd = prices.get(&entry.mint).copied().unwrap_or(0.0);
        let holding_usd = holding_amount * price_usd;
        let pnl_usd = if bought_usd > 0.0 {
            (holding_usd + sold_usd) - bought_usd
        } else {
            0.0
        };
        let pnl_pct = if bought_usd > 0.0 {
            (pnl_usd / bought_usd) * 100.0
        } else {
            0.0
        };

        total_balance_usd += holding_usd;
        total_pnl_usd += pnl_usd;

        let symbol = if entry.symbol.is_empty() {
            mint_to_symbol(&entry.mint)
        } else {
            entry.symbol.clone()
        };

        positions.push(PortfolioPosition {
            mint: entry.mint.clone(),
            symbol,
            decimals: entry.decimals,
            raw_amount: entry.raw_amount.clone(),
            holding_amount,
            price_usd,
            holding_usd,
            bought_usd,
            sold_usd,
            pnl_usd,
            pnl_pct,
        });
    }

    positions.sort_by(|a, b| b.holding_usd.total_cmp(&a.holding_usd));

    let open_orders_count = orders
        .iter()
        .filter(|o| o.status == "open" || o.status == "triggered")
        .count();
    let confirmed_swaps_count = txs.iter().filter(|t| t.status == "SUCCESS").count();

    let payload = json!({
        "wallet": wallet,
        "totalBalanceUsd": total_balance_usd,
        "solBalance": sol_balance,
        "totalPnlUsd": total_pnl_usd,
        "openOrdersCount": open_orders_count,
        "totalSwapsCount": confirmed_swaps_count,
        "positions": positions,
    });

    state.portfolio_cache.insert(wallet, payload.clone());
    Ok((StatusCode::OK, Json(payload)))
}
