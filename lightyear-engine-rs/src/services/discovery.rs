use std::{
    collections::{HashMap, HashSet},
    sync::atomic::{AtomicI64, Ordering},
    time::Duration,
};

use chrono::{Duration as ChronoDuration, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::{
    config::Config,
    services::helius,
    state::TtlCache,
};

const DISCOVERY_TIMEOUT: Duration = Duration::from_secs(6);
const SOL_MINT: &str = "So11111111111111111111111111111111111111112";
const ETH_MINT: &str = "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs";
const WBTC_MINT: &str = "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh";
const JUP_MINT: &str = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const BONK_MINT: &str = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const WIF_MINT: &str = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const JTO_MINT: &str = "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL";
const PYTH_MINT: &str = "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3";
const RAY_MINT: &str = "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R";
const RENDER_MINT: &str = "rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof";

// Short 15s cooldown on GeckoTerminal 429 so transient rate limits recover swiftly.
static GT_COOLDOWN_UNTIL_SEC: AtomicI64 = AtomicI64::new(0);
static PULSE_GT_FALLBACK_SEC: AtomicI64 = AtomicI64::new(0);

const CURATED_ACTIVE_MINTS: &[&str] = &[
    SOL_MINT,
    JUP_MINT,
    BONK_MINT,
    WIF_MINT,
    JTO_MINT,
    PYTH_MINT,
    RAY_MINT,
    RENDER_MINT,
    ETH_MINT,
    WBTC_MINT,
];

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PoolCandidate {
    pub pair_address: String,
    pub dex_id: String,
    pub base_mint: String,
    pub quote_mint: String,
    pub liquidity_usd: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct TokenSocials {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub website: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub twitter: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub telegram: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PulseToken {
    pub mint: String,
    pub pair_address: String,
    pub symbol: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_url: Option<String>,
    pub dex_id: String,
    pub created_at: i64,
    pub price_usd: f64,
    pub price_native: f64,
    pub market_cap: f64,
    pub fdv: f64,
    pub liquidity_usd: f64,
    pub volume_5m: f64,
    pub volume_24h: f64,
    pub txns_5m_buys: u64,
    pub txns_5m_sells: u64,
    pub txns_24h_buys: u64,
    pub txns_24h_sells: u64,
    pub price_change_5m: f64,
    pub price_change_24h: f64,
    pub socials: TokenSocials,
    pub decimals: Option<u8>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PulseResponse {
    pub new_pairs: Vec<PulseToken>,
    pub final_stretch: Vec<PulseToken>,
    pub migrated: Vec<PulseToken>,
    pub updated_at: i64,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TokenSearchResponse {
    pub tokens: Vec<PulseToken>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TokenOverview {
    pub mint: String,
    pub symbol: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_url: Option<String>,
    pub pair_address: String,
    pub dex_id: String,
    pub created_at: i64,
    pub price_usd: f64,
    pub price_native: f64,
    pub market_cap: f64,
    pub fdv: f64,
    pub liquidity_usd: f64,
    pub volume_5m: f64,
    pub volume_24h: f64,
    pub buys_5m: u64,
    pub sells_5m: u64,
    pub net_vol_5m: f64,
    pub price_change_5m: f64,
    pub price_change_24h: f64,
    pub decimals: u8,
    pub supply: f64,
    pub supply_raw: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mint_authority: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub freeze_authority: Option<String>,
    pub mint_authority_revoked: bool,
    pub freeze_authority_revoked: bool,
    pub socials: TokenSocials,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct OhlcvCandle {
    pub time: i64,
    pub open: f64,
    pub high: f64,
    pub low: f64,
    pub close: f64,
    pub volume: f64,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct OhlcvResponse {
    pub mint: String,
    pub timeframe: String,
    pub resolved_tf: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pair_address: Option<String>,
    pub candles: Vec<OhlcvCandle>,
    pub total_supply: f64,
    pub source: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TradeRow {
    pub tx_hash: String,
    pub timestamp: String,
    pub side: String,
    pub price_usd: f64,
    pub volume_usd: f64,
    pub token_amount: f64,
    pub maker: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TradesResponse {
    pub mint: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pair_address: Option<String>,
    pub trades: Vec<TradeRow>,
    pub source: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct StatusResponse {
    pub sol_price_usd: f64,
    pub eth_price_usd: f64,
    pub btc_price_usd: f64,
    pub rpc_status: &'static str,
    pub db_status: &'static str,
    pub slot: Option<u64>,
}

fn known_decimals(mint: &str) -> Option<u8> {
    helius::SUPPORTED_MINTS
        .iter()
        .find(|&&(_, m, _)| m == mint)
        .map(|&(_, _, d)| d)
}

fn as_f64(v: &Value) -> f64 {
    if let Some(n) = v.as_f64() {
        return if n.is_finite() { n } else { 0.0 };
    }
    if let Some(s) = v.as_str() {
        return s.parse::<f64>().ok().filter(|n| n.is_finite()).unwrap_or(0.0);
    }
    0.0
}

fn as_u64(v: &Value) -> u64 {
    if let Some(n) = v.as_u64() {
        return n;
    }
    if let Some(n) = v.as_i64() {
        return n.max(0) as u64;
    }
    if let Some(s) = v.as_str() {
        return s.parse::<u64>().unwrap_or(0);
    }
    0
}

fn as_i64(v: &Value) -> i64 {
    if let Some(n) = v.as_i64() {
        return n;
    }
    if let Some(n) = v.as_f64() {
        return if n.is_finite() { n as i64 } else { 0 };
    }
    if let Some(s) = v.as_str() {
        if let Ok(n) = s.parse::<i64>() {
            return n;
        }
        if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(s) {
            return dt.timestamp_millis();
        }
    }
    0
}

fn normalize_dex_pair(pair: &Value) -> Option<PulseToken> {
    if pair.get("chainId").and_then(|v| v.as_str()) != Some("solana") {
        return None;
    }
    let base = pair.get("baseToken")?;
    let mint = base
        .get("address")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())?
        .to_string();
    let symbol = base
        .get("symbol")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("TOKEN")
        .to_string();
    let name = base
        .get("name")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&symbol)
        .to_string();
    let pair_address = pair
        .get("pairAddress")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let dex_id = pair
        .get("dexId")
        .and_then(|v| v.as_str())
        .unwrap_or("solana")
        .to_string();

    let price_usd = as_f64(&pair["priceUsd"]);
    let price_native = as_f64(&pair["priceNative"]);
    let market_cap = as_f64(&pair["marketCap"]);
    let fdv = as_f64(&pair["fdv"]);
    let liquidity_usd = as_f64(&pair["liquidity"]["usd"]);
    let volume_5m = as_f64(&pair["volume"]["m5"]);
    let volume_24h = as_f64(&pair["volume"]["h24"]);
    let txns_5m_buys = as_u64(&pair["txns"]["m5"]["buys"]);
    let txns_5m_sells = as_u64(&pair["txns"]["m5"]["sells"]);
    let txns_24h_buys = as_u64(&pair["txns"]["h24"]["buys"]);
    let txns_24h_sells = as_u64(&pair["txns"]["h24"]["sells"]);
    let price_change_5m = as_f64(&pair["priceChange"]["m5"]);
    let price_change_24h = as_f64(&pair["priceChange"]["h24"]);
    let created_at = as_i64(&pair["pairCreatedAt"]);

    let image_url = pair
        .get("info")
        .and_then(|i| i.get("imageUrl"))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let mut socials = TokenSocials::default();
    if let Some(websites) = pair
        .get("info")
        .and_then(|i| i.get("websites"))
        .and_then(|v| v.as_array())
        && let Some(first) = websites.first().and_then(|w| w.get("url")).and_then(|u| u.as_str())
    {
        socials.website = Some(first.to_string());
    }
    if let Some(list) = pair
        .get("info")
        .and_then(|i| i.get("socials"))
        .and_then(|v| v.as_array())
    {
        for item in list {
            let kind = item.get("type").and_then(|v| v.as_str()).unwrap_or("");
            let url = item.get("url").and_then(|v| v.as_str()).unwrap_or("");
            if url.is_empty() {
                continue;
            }
            if kind == "twitter" && socials.twitter.is_none() {
                socials.twitter = Some(url.to_string());
            } else if kind == "telegram" && socials.telegram.is_none() {
                socials.telegram = Some(url.to_string());
            }
        }
    }

    Some(PulseToken {
        decimals: known_decimals(&mint),
        mint,
        pair_address,
        symbol,
        name,
        image_url,
        dex_id,
        created_at,
        price_usd,
        price_native,
        market_cap: if market_cap > 0.0 { market_cap } else { fdv },
        fdv,
        liquidity_usd,
        volume_5m,
        volume_24h,
        txns_5m_buys,
        txns_5m_sells,
        txns_24h_buys,
        txns_24h_sells,
        price_change_5m,
        price_change_24h,
        socials,
    })
}

async fn get_json_soft(client: &reqwest::Client, url: &str) -> Option<Value> {
    let is_gt = url.contains("geckoterminal.com");
    if is_gt {
        let now_sec = Utc::now().timestamp();
        if now_sec < GT_COOLDOWN_UNTIL_SEC.load(Ordering::Relaxed) {
            return None;
        }
    }
    let resp = client
        .get(url)
        .timeout(DISCOVERY_TIMEOUT)
        .header(reqwest::header::ACCEPT, "application/json")
        .send()
        .await
        .ok()?;
    if resp.status() == reqwest::StatusCode::TOO_MANY_REQUESTS && is_gt {
        GT_COOLDOWN_UNTIL_SEC.store(Utc::now().timestamp() + 15, Ordering::Relaxed);
        return None;
    }
    if !resp.status().is_success() {
        return None;
    }
    resp.json::<Value>().await.ok()
}

fn extract_mints_from_gt_pools(val: Option<&Value>) -> Vec<String> {
    let mut mints = Vec::new();
    let Some(arr) = val.and_then(|v| v.get("data")).and_then(|d| d.as_array()) else {
        return mints;
    };
    for pool in arr {
        if let Some(id) = pool
            .get("relationships")
            .and_then(|r| r.get("base_token"))
            .and_then(|b| b.get("data"))
            .and_then(|d| d.get("id"))
            .and_then(|s| s.as_str())
        {
            let mint = id.strip_prefix("solana_").unwrap_or(id).trim();
            if !mint.is_empty() && mint != SOL_MINT {
                mints.push(mint.to_string());
            }
        }
    }
    mints
}

async fn hydrate_dex_mints_all_pairs(client: &reqwest::Client, mints: &[String]) -> Vec<Value> {
    let mut pairs_out = Vec::new();
    for chunk in mints.chunks(28) {
        if chunk.is_empty() {
            continue;
        }
        let joined = chunk.join(",");
        let url = format!("https://api.dexscreener.com/tokens/v1/solana/{joined}");
        let Some(val) = get_json_soft(client, &url).await else {
            continue;
        };
        if let Some(arr) = val.as_array() {
            pairs_out.extend(arr.iter().cloned());
        }
    }
    pairs_out
}

async fn hydrate_dex_mints(client: &reqwest::Client, mints: &[String]) -> Vec<PulseToken> {
    let raw_pairs = hydrate_dex_mints_all_pairs(client, mints).await;
    let mut best_by_mint: HashMap<String, PulseToken> = HashMap::new();
    for pair in &raw_pairs {
        let Some(tok) = normalize_dex_pair(pair) else {
            continue;
        };
        let replace = match best_by_mint.get(&tok.mint) {
            Some(prev) => tok.liquidity_usd > prev.liquidity_usd,
            None => true,
        };
        if replace {
            best_by_mint.insert(tok.mint.clone(), tok);
        }
    }
    best_by_mint.into_values().collect()
}

/// Resolves ordered pool candidates for a Solana mint (cached 15m; DexScreener first, GeckoTerminal only if empty).
pub async fn resolve_pool_candidates(
    client: &reqwest::Client,
    pool_cache: &TtlCache<Vec<PoolCandidate>>,
    mint: &str,
) -> Vec<PoolCandidate> {
    if let Some(cached) = pool_cache.get(mint) {
        return cached;
    }

    let raw_pairs = hydrate_dex_mints_all_pairs(client, &[mint.to_string()]).await;
    let mut candidates: Vec<PoolCandidate> = raw_pairs
        .iter()
        .filter_map(|pair| {
            if pair.get("chainId").and_then(|v| v.as_str()) != Some("solana") {
                return None;
            }
            let pair_address = pair
                .get("pairAddress")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())?
                .to_string();
            let base_mint = pair
                .get("baseToken")
                .and_then(|b| b.get("address"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let quote_mint = pair
                .get("quoteToken")
                .and_then(|b| b.get("address"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let dex_id = pair
                .get("dexId")
                .and_then(|v| v.as_str())
                .unwrap_or("solana")
                .to_string();
            let liquidity_usd = as_f64(&pair["liquidity"]["usd"]);
            Some(PoolCandidate {
                pair_address,
                dex_id,
                base_mint,
                quote_mint,
                liquidity_usd,
            })
        })
        .collect();

    // Sort highest USD liquidity first (deduplicating identical pair addresses)
    candidates.sort_by(|a, b| b.liquidity_usd.total_cmp(&a.liquidity_usd));
    let mut seen_addrs = HashSet::new();
    candidates.retain(|c| seen_addrs.insert(c.pair_address.clone()));

    if candidates.is_empty() {
        let gt_url = format!(
            "https://api.geckoterminal.com/api/v2/networks/solana/tokens/{mint}/pools?page=1"
        );
        if let Some(val) = get_json_soft(client, &gt_url).await
            && let Some(arr) = val.get("data").and_then(|d| d.as_array())
        {
            for p in arr.iter().take(4) {
                if let Some(addr) = p
                    .get("attributes")
                    .and_then(|a| a.get("address"))
                    .and_then(|s| s.as_str())
                {
                    candidates.push(PoolCandidate {
                        pair_address: addr.to_string(),
                        dex_id: "solana".to_string(),
                        base_mint: mint.to_string(),
                        quote_mint: SOL_MINT.to_string(),
                        liquidity_usd: as_f64(&p["attributes"]["reserve_in_usd"]),
                    });
                }
            }
        }
    }

    if !candidates.is_empty() {
        pool_cache.insert(mint.to_string(), candidates.clone());
    }
    candidates
}

/// Builds the 3-column Solana Pulse feed strictly from DexScreener high-limit endpoints (preserving GeckoTerminal quota for charts/trades).
pub async fn fetch_pulse(client: &reqwest::Client) -> PulseResponse {
    let (boosts_val, profiles_val, dex_search_val) = tokio::join!(
        get_json_soft(client, "https://api.dexscreener.com/token-boosts/latest/v1"),
        get_json_soft(client, "https://api.dexscreener.com/token-profiles/latest/v1"),
        get_json_soft(
            client,
            "https://api.dexscreener.com/latest/dex/search?q=pumpswap%20solana"
        )
    );

    let mut seen: HashSet<String> = HashSet::new();
    let mut candidate_mints: Vec<String> = Vec::with_capacity(72);

    for arr_opt in [boosts_val.as_ref(), profiles_val.as_ref()] {
        if let Some(arr) = arr_opt.and_then(|v| v.as_array()) {
            for item in arr {
                if item.get("chainId").and_then(|v| v.as_str()) == Some("solana")
                    && let Some(addr) = item.get("tokenAddress").and_then(|v| v.as_str())
                {
                    let mint = addr.trim().to_string();
                    if !mint.is_empty() && mint != SOL_MINT && seen.insert(mint.clone()) {
                        candidate_mints.push(mint);
                    }
                }
            }
        }
    }

    if let Some(pairs) = dex_search_val
        .as_ref()
        .and_then(|v| v.get("pairs"))
        .and_then(|v| v.as_array())
    {
        for p in pairs {
            if p.get("chainId").and_then(|v| v.as_str()) == Some("solana")
                && let Some(addr) = p
                    .get("baseToken")
                    .and_then(|b| b.get("address"))
                    .and_then(|v| v.as_str())
            {
                let mint = addr.trim().to_string();
                if !mint.is_empty() && mint != SOL_MINT && seen.insert(mint.clone()) {
                    candidate_mints.push(mint);
                }
            }
        }
    }

    // Only touch GeckoTerminal on Pulse as an infrequent (>= 60s) fallback if DexScreener yielded < 8 pairs
    if candidate_mints.len() < 8 {
        let now_sec = Utc::now().timestamp();
        let last_gt = PULSE_GT_FALLBACK_SEC.load(Ordering::Relaxed);
        if now_sec - last_gt >= 60 {
            PULSE_GT_FALLBACK_SEC.store(now_sec, Ordering::Relaxed);
            let (gt_new_val, gt_trend_val) = tokio::join!(
                get_json_soft(
                    client,
                    "https://api.geckoterminal.com/api/v2/networks/solana/new_pools?page=1"
                ),
                get_json_soft(
                    client,
                    "https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?page=1"
                )
            );
            for mint in extract_mints_from_gt_pools(gt_new_val.as_ref())
                .into_iter()
                .chain(extract_mints_from_gt_pools(gt_trend_val.as_ref()))
            {
                if !mint.is_empty() && mint != SOL_MINT && seen.insert(mint.clone()) {
                    candidate_mints.push(mint);
                }
            }
        }
    }

    for &curated in CURATED_ACTIVE_MINTS {
        let mint = curated.to_string();
        if mint != SOL_MINT && seen.insert(mint.clone()) {
            candidate_mints.push(mint);
        }
    }

    candidate_mints.truncate(56);
    let tokens = hydrate_dex_mints(client, &candidate_mints).await;

    let mut new_pairs = tokens.clone();
    new_pairs.sort_by(|a, b| {
        b.created_at
            .cmp(&a.created_at)
            .then_with(|| b.volume_5m.total_cmp(&a.volume_5m))
    });
    new_pairs.truncate(18);

    let mut final_stretch: Vec<PulseToken> = tokens
        .iter()
        .filter(|t| {
            t.liquidity_usd >= 3_000.0
                && t.market_cap > 0.0
                && t.market_cap <= 15_000_000.0
                && (t.txns_5m_buys + t.txns_5m_sells > 0 || t.volume_5m > 0.0)
        })
        .cloned()
        .collect();
    if final_stretch.len() < 6 {
        final_stretch = tokens
            .iter()
            .filter(|t| t.liquidity_usd >= 2_000.0)
            .cloned()
            .collect();
    }
    final_stretch.sort_by(|a, b| {
        b.volume_5m
            .total_cmp(&a.volume_5m)
            .then_with(|| (b.txns_5m_buys + b.txns_5m_sells).cmp(&(a.txns_5m_buys + a.txns_5m_sells)))
    });
    final_stretch.truncate(18);

    let mut migrated: Vec<PulseToken> = tokens
        .iter()
        .filter(|t| t.liquidity_usd >= 25_000.0 || t.volume_24h >= 100_000.0)
        .cloned()
        .collect();
    if migrated.is_empty() {
        migrated = tokens;
    }
    migrated.sort_by(|a, b| {
        b.volume_24h
            .total_cmp(&a.volume_24h)
            .then_with(|| b.liquidity_usd.total_cmp(&a.liquidity_usd))
    });
    migrated.truncate(18);

    PulseResponse {
        new_pairs,
        final_stretch,
        migrated,
        updated_at: Utc::now().timestamp_millis(),
    }
}

/// Searches any Solana SPL mint address or ticker via DexScreener (`chainId == "solana"`).
pub async fn search_solana_tokens(client: &reqwest::Client, query: &str) -> TokenSearchResponse {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return TokenSearchResponse { tokens: Vec::new() };
    }

    if crate::services::solana_tx::is_valid_solana_pubkey(trimmed) {
        let mut tokens = hydrate_dex_mints(client, &[trimmed.to_string()]).await;
        tokens.sort_by(|a, b| b.liquidity_usd.total_cmp(&a.liquidity_usd));
        return TokenSearchResponse { tokens };
    }

    let Ok(mut url) = url::Url::parse("https://api.dexscreener.com/latest/dex/search") else {
        return TokenSearchResponse { tokens: Vec::new() };
    };
    url.query_pairs_mut().append_pair("q", trimmed);

    let Some(val) = get_json_soft(client, url.as_str()).await else {
        return TokenSearchResponse { tokens: Vec::new() };
    };
    let Some(pairs) = val.get("pairs").and_then(|v| v.as_array()) else {
        return TokenSearchResponse { tokens: Vec::new() };
    };

    let mut best_by_mint: HashMap<String, PulseToken> = HashMap::new();
    for pair in pairs {
        let Some(tok) = normalize_dex_pair(pair) else {
            continue;
        };
        let replace = match best_by_mint.get(&tok.mint) {
            Some(prev) => tok.liquidity_usd > prev.liquidity_usd,
            None => true,
        };
        if replace {
            best_by_mint.insert(tok.mint.clone(), tok);
        }
    }

    let mut tokens: Vec<PulseToken> = best_by_mint.into_values().collect();
    tokens.sort_by(|a, b| {
        b.volume_24h
            .total_cmp(&a.volume_24h)
            .then_with(|| b.liquidity_usd.total_cmp(&a.liquidity_usd))
    });
    tokens.truncate(20);
    TokenSearchResponse { tokens }
}

/// Combines DexScreener market metrics, Jupiter fallback USD price, and Solana RPC `getAccountInfo`.
pub async fn fetch_token_overview(
    client: &reqwest::Client,
    config: &Config,
    pool_cache: &TtlCache<Vec<PoolCandidate>>,
    mint: &str,
) -> Option<TokenOverview> {
    let single_mint = [mint.to_string()];
    let (raw_pairs, rpc_res, jup_prices) = tokio::join!(
        hydrate_dex_mints_all_pairs(client, &single_mint),
        helius::get_token_onchain_info(client, config, mint),
        fetch_usd_prices_for_mints(client, config, &single_mint)
    );

    // Populate 15m pool cache while we already have DexScreener pairs
    let mut best_tok: Option<PulseToken> = None;
    let mut candidates: Vec<PoolCandidate> = Vec::new();
    for pair in &raw_pairs {
        if let Some(tok) = normalize_dex_pair(pair) {
            let replace = match &best_tok {
                Some(prev) => tok.liquidity_usd > prev.liquidity_usd,
                None => true,
            };
            if replace {
                best_tok = Some(tok.clone());
            }
            if !tok.pair_address.is_empty() {
                candidates.push(PoolCandidate {
                    pair_address: tok.pair_address,
                    dex_id: tok.dex_id,
                    base_mint: tok.mint,
                    quote_mint: SOL_MINT.to_string(),
                    liquidity_usd: tok.liquidity_usd,
                });
            }
        }
    }
    if !candidates.is_empty() {
        candidates.sort_by(|a, b| b.liquidity_usd.total_cmp(&a.liquidity_usd));
        pool_cache.insert(mint.to_string(), candidates);
    }

    let onchain = rpc_res.ok();
    let jup_usd = jup_prices.get(mint).copied().unwrap_or(0.0);

    if best_tok.is_none() && onchain.is_none() && jup_usd <= 0.0 {
        return None;
    }

    let decimals = onchain
        .as_ref()
        .map(|o| o.decimals)
        .or_else(|| known_decimals(mint))
        .unwrap_or(6);

    let known_sym = helius::SUPPORTED_MINTS
        .iter()
        .find(|&&(_, m, _)| m == mint)
        .map(|&(s, _, _)| s.to_string());

    let mut pair_unwrapped = best_tok.unwrap_or(PulseToken {
        mint: mint.to_string(),
        pair_address: String::new(),
        symbol: known_sym.clone().unwrap_or_else(|| "TOKEN".to_string()),
        name: known_sym.unwrap_or_else(|| "Solana SPL Token".to_string()),
        image_url: None,
        dex_id: "solana".to_string(),
        created_at: 0,
        price_usd: jup_usd,
        price_native: 0.0,
        market_cap: 0.0,
        fdv: 0.0,
        liquidity_usd: 0.0,
        volume_5m: 0.0,
        volume_24h: 0.0,
        txns_5m_buys: 0,
        txns_5m_sells: 0,
        txns_24h_buys: 0,
        txns_24h_sells: 0,
        price_change_5m: 0.0,
        price_change_24h: 0.0,
        socials: TokenSocials::default(),
        decimals: Some(decimals),
    });

    if pair_unwrapped.price_usd <= 0.0 && jup_usd > 0.0 {
        pair_unwrapped.price_usd = jup_usd;
    }

    let total_tx_5m = pair_unwrapped.txns_5m_buys + pair_unwrapped.txns_5m_sells;
    let net_vol_5m = if total_tx_5m > 0 {
        let buy_ratio = (pair_unwrapped.txns_5m_buys as f64) / (total_tx_5m as f64);
        pair_unwrapped.volume_5m * (2.0 * buy_ratio - 1.0)
    } else {
        0.0
    };

    let supply_ui = onchain.as_ref().map(|o| o.supply_ui).unwrap_or_else(|| {
        if pair_unwrapped.price_usd > 0.0 && pair_unwrapped.market_cap > 0.0 {
            pair_unwrapped.market_cap / pair_unwrapped.price_usd
        } else {
            0.0
        }
    });

    let market_cap = if pair_unwrapped.market_cap > 0.0 {
        pair_unwrapped.market_cap
    } else if supply_ui > 0.0 && pair_unwrapped.price_usd > 0.0 {
        supply_ui * pair_unwrapped.price_usd
    } else {
        0.0
    };

    Some(TokenOverview {
        mint: mint.to_string(),
        symbol: pair_unwrapped.symbol,
        name: pair_unwrapped.name,
        image_url: pair_unwrapped.image_url,
        pair_address: pair_unwrapped.pair_address,
        dex_id: pair_unwrapped.dex_id,
        created_at: pair_unwrapped.created_at,
        price_usd: pair_unwrapped.price_usd,
        price_native: pair_unwrapped.price_native,
        market_cap,
        fdv: if pair_unwrapped.fdv > 0.0 { pair_unwrapped.fdv } else { market_cap },
        liquidity_usd: pair_unwrapped.liquidity_usd,
        volume_5m: pair_unwrapped.volume_5m,
        volume_24h: pair_unwrapped.volume_24h,
        buys_5m: pair_unwrapped.txns_5m_buys,
        sells_5m: pair_unwrapped.txns_5m_sells,
        net_vol_5m,
        price_change_5m: pair_unwrapped.price_change_5m,
        price_change_24h: pair_unwrapped.price_change_24h,
        decimals,
        supply: supply_ui,
        supply_raw: onchain
            .as_ref()
            .map(|o| o.supply_raw.clone())
            .unwrap_or_else(|| "0".to_string()),
        mint_authority: onchain.as_ref().and_then(|o| o.mint_authority.clone()),
        freeze_authority: onchain.as_ref().and_then(|o| o.freeze_authority.clone()),
        mint_authority_revoked: onchain
            .as_ref()
            .map(|o| o.mint_authority_revoked)
            .unwrap_or(true),
        freeze_authority_revoked: onchain
            .as_ref()
            .map(|o| o.freeze_authority_revoked)
            .unwrap_or(true),
        socials: pair_unwrapped.socials,
    })
}

fn binance_fallback_symbol(mint: &str) -> Option<&'static str> {
    match mint {
        SOL_MINT => Some("SOLUSDT"),
        ETH_MINT => Some("ETHUSDT"),
        WBTC_MINT => Some("BTCUSDT"),
        JUP_MINT => Some("JUPUSDT"),
        BONK_MINT => Some("BONKUSDT"),
        WIF_MINT => Some("WIFUSDT"),
        JTO_MINT => Some("JTOUSDT"),
        PYTH_MINT => Some("PYTHUSDT"),
        RAY_MINT => Some("RAYUSDT"),
        RENDER_MINT => Some("RENDERUSDT"),
        _ => None,
    }
}

fn tf_to_gt_params(tf: &str) -> (&'static str, u32, &'static str) {
    match tf {
        "1m" => ("minute", 1, "1m"),
        "5m" => ("minute", 5, "5m"),
        "15m" => ("minute", 15, "15m"),
        "1h" => ("hour", 1, "1h"),
        "4h" => ("hour", 4, "4h"),
        "1d" => ("day", 1, "1d"),
        _ => ("minute", 15, "15m"),
    }
}

fn clean_sort_candles(mut candles: Vec<OhlcvCandle>) -> Vec<OhlcvCandle> {
    candles.retain(|c| {
        c.time > 0
            && c.open.is_finite()
            && c.high.is_finite()
            && c.low.is_finite()
            && c.close.is_finite()
            && c.close > 0.0
            && c.open > 0.0
            && c.high > 0.0
            && c.low > 0.0
    });
    candles.sort_by_key(|c| c.time);
    candles.dedup_by_key(|c| c.time);
    candles
}

async fn try_geckoterminal_ohlcv(
    client: &reqwest::Client,
    pool: &str,
    mint: &str,
    tf: &str,
) -> Vec<OhlcvCandle> {
    let (gt_unit, gt_agg, _) = tf_to_gt_params(tf);
    let url = format!(
        "https://api.geckoterminal.com/api/v2/networks/solana/pools/{pool}/ohlcv/{gt_unit}?aggregate={gt_agg}&limit=200&currency=usd&token={mint}"
    );
    let Some(val) = get_json_soft(client, &url).await else {
        return Vec::new();
    };
    let Some(rows) = val
        .get("data")
        .and_then(|d| d.get("attributes"))
        .and_then(|a| a.get("ohlcv_list"))
        .and_then(|l| l.as_array())
    else {
        return Vec::new();
    };
    let candles: Vec<OhlcvCandle> = rows
        .iter()
        .filter_map(|row| {
            let cols = row.as_array()?;
            Some(OhlcvCandle {
                time: as_i64(cols.first()?),
                open: as_f64(cols.get(1)?),
                high: as_f64(cols.get(2)?),
                low: as_f64(cols.get(3)?),
                close: as_f64(cols.get(4)?),
                volume: as_f64(cols.get(5)?),
            })
        })
        .collect();
    clean_sort_candles(candles)
}

async fn try_dexpaprika_ohlcv(
    client: &reqwest::Client,
    pool: &str,
    tf: &str,
) -> Option<(Vec<OhlcvCandle>, &'static str)> {
    // Keyless DexPaprika supports intervals >= 1h within the last 24 hours cleanly.
    let (interval, resolved_tf) = match tf {
        "4h" => ("4h", "4h"),
        "1d" => ("24h", "1d"),
        _ => ("1h", "1h"),
    };
    let start = (Utc::now() - ChronoDuration::hours(22))
        .format("%Y-%m-%dT%H:%M:%SZ")
        .to_string();
    let url = format!(
        "https://api.dexpaprika.com/networks/solana/pools/{pool}/ohlcv?start={start}&interval={interval}&limit=150"
    );
    let val = get_json_soft(client, &url).await?;
    let arr = val.as_array()?;
    let candles: Vec<OhlcvCandle> = arr
        .iter()
        .filter_map(|row| {
            let time_str = row.get("time_open")?.as_str()?;
            let dt = chrono::DateTime::parse_from_rfc3339(time_str).ok()?;
            Some(OhlcvCandle {
                time: dt.timestamp(),
                open: as_f64(&row["open"]),
                high: as_f64(&row["high"]),
                low: as_f64(&row["low"]),
                close: as_f64(&row["close"]),
                volume: as_f64(&row["volume"]),
            })
        })
        .collect();
    let cleaned = clean_sort_candles(candles);
    if cleaned.is_empty() {
        None
    } else {
        Some((cleaned, resolved_tf))
    }
}

/// Tiered OHLCV loader: (1) Binance klines for 10 majors -> (2) GeckoTerminal pools + lower-tf fallback -> (3) DexPaprika -> (4) stale cache.
pub async fn fetch_token_ohlcv(
    client: &reqwest::Client,
    config: &Config,
    pool_cache: &TtlCache<Vec<PoolCandidate>>,
    mint: &str,
    tf: &str,
    stale_fallback: Option<OhlcvResponse>,
) -> OhlcvResponse {
    let normalized_tf = match tf.to_ascii_lowercase().as_str() {
        "1m" => "1m",
        "5m" => "5m",
        "15m" => "15m",
        "1h" => "1h",
        "4h" => "4h",
        "1d" => "1d",
        _ => "15m",
    };

    let (pools, onchain_opt) = tokio::join!(
        resolve_pool_candidates(client, pool_cache, mint),
        helius::get_token_onchain_info(client, config, mint)
    );
    let primary_pair = pools.first().map(|p| p.pair_address.clone());
    let total_supply = onchain_opt.map(|o| o.supply_ui).unwrap_or(0.0);

    // Tier 1: Binance Spot klines across all 10 Binance-listed Solana majors
    if let Some(pair_sym) = binance_fallback_symbol(mint) {
        let (_, _, binance_int) = tf_to_gt_params(normalized_tf);
        let url = format!(
            "https://api.binance.com/api/v3/klines?symbol={pair_sym}&interval={binance_int}&limit=150"
        );
        if let Some(val) = get_json_soft(client, &url).await
            && let Some(arr) = val.as_array()
        {
            let candles: Vec<OhlcvCandle> = arr
                .iter()
                .filter_map(|row| {
                    let cols = row.as_array()?;
                    let ms = as_i64(cols.first()?);
                    Some(OhlcvCandle {
                        time: ms / 1000,
                        open: as_f64(cols.get(1)?),
                        high: as_f64(cols.get(2)?),
                        low: as_f64(cols.get(3)?),
                        close: as_f64(cols.get(4)?),
                        volume: as_f64(cols.get(5)?),
                    })
                })
                .collect();
            let cleaned = clean_sort_candles(candles);
            if !cleaned.is_empty() {
                return OhlcvResponse {
                    mint: mint.to_string(),
                    timeframe: normalized_tf.to_string(),
                    resolved_tf: normalized_tf.to_string(),
                    pair_address: primary_pair,
                    candles: cleaned,
                    total_supply,
                    source: "binance".to_string(),
                };
            }
        }
    }

    // Tier 2: GeckoTerminal across top 2 DexScreener pools (with 5m/1m fallback for brand-new pools)
    let tf_attempts: Vec<&str> = match normalized_tf {
        "1m" => vec!["1m"],
        "5m" => vec!["5m", "1m"],
        _ => vec![normalized_tf, "5m", "1m"],
    };

    for candidate in pools.iter().take(2) {
        for &attempt_tf in &tf_attempts {
            let candles =
                try_geckoterminal_ohlcv(client, &candidate.pair_address, mint, attempt_tf).await;
            if !candles.is_empty() {
                return OhlcvResponse {
                    mint: mint.to_string(),
                    timeframe: normalized_tf.to_string(),
                    resolved_tf: attempt_tf.to_string(),
                    pair_address: Some(candidate.pair_address.clone()),
                    candles,
                    total_supply,
                    source: "geckoterminal".to_string(),
                };
            }
        }
    }

    // Tier 3: DexPaprika keyless Solana pool OHLCV fallback
    for candidate in pools.iter().take(2) {
        if let Some((candles, resolved_tf)) =
            try_dexpaprika_ohlcv(client, &candidate.pair_address, normalized_tf).await
        {
            return OhlcvResponse {
                mint: mint.to_string(),
                timeframe: normalized_tf.to_string(),
                resolved_tf: resolved_tf.to_string(),
                pair_address: Some(candidate.pair_address.clone()),
                candles,
                total_supply,
                source: "dexpaprika".to_string(),
            };
        }
    }

    // Tier 4: Stale cache fallback
    if let Some(mut stale) = stale_fallback
        && !stale.candles.is_empty()
    {
        if stale.total_supply <= 0.0 && total_supply > 0.0 {
            stale.total_supply = total_supply;
        }
        if stale.pair_address.is_none() {
            stale.pair_address = primary_pair;
        }
        stale.source = "stale-cache".to_string();
        return stale;
    }

    OhlcvResponse {
        mint: mint.to_string(),
        timeframe: normalized_tf.to_string(),
        resolved_tf: normalized_tf.to_string(),
        pair_address: primary_pair,
        candles: Vec::new(),
        total_supply,
        source: "unavailable".to_string(),
    }
}

/// Fetches recent on-chain trades from top DexScreener pools via GeckoTerminal, falling back cleanly on 429s.
pub async fn fetch_token_trades(
    client: &reqwest::Client,
    pool_cache: &TtlCache<Vec<PoolCandidate>>,
    mint: &str,
    stale_fallback: Option<TradesResponse>,
) -> TradesResponse {
    let pools = resolve_pool_candidates(client, pool_cache, mint).await;
    let primary_pair = pools.first().map(|p| p.pair_address.clone());

    for candidate in pools.iter().take(2) {
        let url = format!(
            "https://api.geckoterminal.com/api/v2/networks/solana/pools/{}/trades",
            candidate.pair_address
        );
        if let Some(val) = get_json_soft(client, &url).await
            && let Some(arr) = val.get("data").and_then(|d| d.as_array())
        {
            let trades: Vec<TradeRow> = arr
                .iter()
                .take(40)
                .filter_map(|item| {
                    let attr = item.get("attributes")?;
                    let kind = attr.get("kind").and_then(|v| v.as_str()).unwrap_or("buy");
                    let from_addr = attr
                        .get("from_token_address")
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    let to_addr = attr
                        .get("to_token_address")
                        .and_then(|v| v.as_str())
                        .unwrap_or("");
                    let (price_usd, token_amount) = if to_addr == mint {
                        (as_f64(&attr["price_to_in_usd"]), as_f64(&attr["to_token_amount"]))
                    } else if from_addr == mint {
                        (
                            as_f64(&attr["price_from_in_usd"]),
                            as_f64(&attr["from_token_amount"]),
                        )
                    } else {
                        (
                            as_f64(&attr["price_from_in_usd"]),
                            as_f64(&attr["from_token_amount"]),
                        )
                    };
                    Some(TradeRow {
                        tx_hash: attr
                            .get("tx_hash")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string(),
                        timestamp: attr
                            .get("block_timestamp")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string(),
                        side: kind.to_string(),
                        price_usd,
                        volume_usd: as_f64(&attr["volume_in_usd"]),
                        token_amount,
                        maker: attr
                            .get("tx_from_address")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .to_string(),
                    })
                })
                .collect();

            if !trades.is_empty() {
                return TradesResponse {
                    mint: mint.to_string(),
                    pair_address: Some(candidate.pair_address.clone()),
                    trades,
                    source: "geckoterminal".to_string(),
                };
            }
        }
    }

    if let Some(mut stale) = stale_fallback
        && !stale.trades.is_empty()
    {
        stale.source = "stale-cache".to_string();
        return stale;
    }

    TradesResponse {
        mint: mint.to_string(),
        pair_address: primary_pair,
        trades: Vec::new(),
        source: "unavailable".to_string(),
    }
}

/// Batch-fetches live USD prices for arbitrary mints via Jupiter Price v3 with DexScreener fallback.
pub async fn fetch_usd_prices_for_mints(
    client: &reqwest::Client,
    config: &Config,
    mints: &[String],
) -> HashMap<String, f64> {
    let mut prices = HashMap::new();
    let unique: Vec<String> = mints
        .iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();

    if unique.is_empty() {
        return prices;
    }

    for chunk in unique.chunks(40) {
        let joined = chunk.join(",");
        let jup_url = format!("https://lite-api.jup.ag/price/v3?ids={joined}");
        let mut req = client
            .get(&jup_url)
            .timeout(DISCOVERY_TIMEOUT)
            .header(reqwest::header::ACCEPT, "application/json");
        if let Some(key) = config.jupiter_api_key.as_deref().filter(|k| !k.is_empty()) {
            req = req.header("x-api-key", key);
        }
        if let Ok(resp) = req.send().await
            && resp.status().is_success()
            && let Ok(val) = resp.json::<Value>().await
        {
            for mint in chunk {
                if let Some(p) = val
                    .get(mint)
                    .and_then(|item| item.get("usdPrice"))
                    .map(as_f64)
                    .filter(|&n| n > 0.0)
                {
                    prices.insert(mint.clone(), p);
                }
            }
        }
    }

    let missing: Vec<String> = unique
        .into_iter()
        .filter(|m| !prices.contains_key(m))
        .collect();
    if !missing.is_empty() {
        for tok in hydrate_dex_mints(client, &missing).await {
            if tok.price_usd > 0.0 {
                prices.insert(tok.mint, tok.price_usd);
            }
        }
    }

    prices
}

/// Fetches global SOL/ETH/BTC USD prices + RPC slot status for the persistent terminal bottom ticker.
pub async fn fetch_status_summary(client: &reqwest::Client, config: &Config) -> StatusResponse {
    let major_mints = vec![
        SOL_MINT.to_string(),
        ETH_MINT.to_string(),
        WBTC_MINT.to_string(),
    ];
    let (prices, slot_res) = tokio::join!(
        fetch_usd_prices_for_mints(client, config, &major_mints),
        helius::get_current_slot(client, config)
    );

    let rpc_status = if slot_res.is_ok() {
        if config.helius_api_key.is_some() {
            "helius"
        } else {
            "solana-rpc"
        }
    } else {
        "degraded"
    };

    StatusResponse {
        sol_price_usd: prices.get(SOL_MINT).copied().unwrap_or(0.0),
        eth_price_usd: prices.get(ETH_MINT).copied().unwrap_or(0.0),
        btc_price_usd: prices.get(WBTC_MINT).copied().unwrap_or(0.0),
        rpc_status,
        db_status: "connected",
        slot: slot_res.ok(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_clean_sort_candles_dedups_and_filters() {
        let raw = vec![
            OhlcvCandle { time: 300, open: 1.2, high: 1.3, low: 1.1, close: 1.25, volume: 10.0 },
            OhlcvCandle { time: 100, open: 1.0, high: 1.1, low: 0.9, close: 1.05, volume: 5.0 },
            OhlcvCandle { time: 100, open: 9.0, high: 9.0, low: 9.0, close: 9.0, volume: 1.0 },
            OhlcvCandle { time: 200, open: 0.0, high: 1.0, low: 1.0, close: 1.0, volume: 0.0 },
            OhlcvCandle { time: 250, open: 1.1, high: 1.2, low: 1.0, close: f64::NAN, volume: 2.0 },
        ];
        let cleaned = clean_sort_candles(raw);
        assert_eq!(cleaned.len(), 2);
        assert_eq!(cleaned[0].time, 100);
        assert_eq!(cleaned[1].time, 300);
    }

    #[test]
    fn test_binance_coverage_all_ten_majors() {
        for m in [
            SOL_MINT, ETH_MINT, WBTC_MINT, JUP_MINT, BONK_MINT,
            WIF_MINT, JTO_MINT, PYTH_MINT, RAY_MINT, RENDER_MINT,
        ] {
            assert!(binance_fallback_symbol(m).is_some(), "missing binance mapping for {m}");
        }
    }
}
