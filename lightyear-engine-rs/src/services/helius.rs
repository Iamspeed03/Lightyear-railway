use std::{collections::HashMap, time::Duration};

use axum::body::Bytes;
use reqwest::header;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use thiserror::Error;

use crate::{config::Config, error::redact_api_key};

const HELIUS_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_HELIUS_BODY_BYTES: usize = 2 * 1024 * 1024;
const SPL_TOKEN_PROGRAM_ID: &str = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const SPL_TOKEN_2022_PROGRAM_ID: &str = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const FALLBACK_MAINNET_RPC: &str = "https://api.mainnet-beta.solana.com";

pub const SUPPORTED_MINTS: &[(&str, &str, u8)] = &[
    ("SOL", "So11111111111111111111111111111111111111112", 9),
    ("USDC", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", 6),
    ("USDT", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", 6),
    ("JUP", "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", 6),
    ("ETH", "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs", 8),
    ("WBTC", "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh", 8),
    ("BONK", "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", 5),
    ("WIF", "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", 6),
    ("JTO", "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL", 9),
    ("PYTH", "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3", 6),
    ("RAY", "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R", 6),
    ("RENDER", "rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof", 8),
];

#[derive(Debug, Error)]
pub enum HeliusError {
    #[error("Solana RPC is not configured")]
    NotConfigured,

    #[error("transaction failed on chain")]
    TxFailedOnChain,

    #[error("Solana RPC request failed: {0}")]
    Transport(String),

    #[error("Solana RPC returned HTTP {0}")]
    UpstreamStatus(u16),

    #[error("Solana RPC error {code}: {message}")]
    RpcError { code: i64, message: String },

    #[error("failed to decode Solana RPC response: {0}")]
    Decode(String),
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TokenBalanceEntry {
    pub symbol: String,
    pub mint: String,
    pub decimals: u8,
    pub raw_amount: String,
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WalletBalancesResponse {
    pub wallet: String,
    pub sol_lamports: String,
    pub balances: HashMap<String, String>,
    pub tokens: Vec<TokenBalanceEntry>,
}

#[derive(Debug, Deserialize)]
struct RpcEnvelope<T> {
    result: Option<T>,
    error: Option<RpcErrorObj>,
}

#[derive(Debug, Deserialize)]
struct SignatureStatusesResult {
    value: Vec<Option<SignatureStatusEntry>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SignatureStatusEntry {
    #[serde(default)]
    confirmation_status: String,
    err: Option<Value>,
}

#[derive(Debug, Deserialize)]
struct NativeBalanceResult {
    value: u64,
}

#[derive(Debug, Deserialize)]
struct TokenAccountsResult {
    value: Vec<TokenAccountItem>,
}

#[derive(Debug, Deserialize)]
struct TokenAccountItem {
    account: TokenAccountData,
}

#[derive(Debug, Deserialize)]
struct TokenAccountData {
    data: ParsedAccountWrapper,
}

#[derive(Debug, Deserialize)]
struct ParsedAccountWrapper {
    parsed: Option<ParsedAccountInfo>,
}

#[derive(Debug, Deserialize)]
struct ParsedAccountInfo {
    info: Option<SplTokenInfo>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SplTokenInfo {
    mint: Option<String>,
    token_amount: Option<SplTokenAmount>,
}

#[derive(Debug, Deserialize)]
struct SplTokenAmount {
    amount: Option<String>,
    decimals: Option<u8>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TokenOnchainInfo {
    pub mint: String,
    pub decimals: u8,
    pub supply_raw: String,
    pub supply_ui: f64,
    pub mint_authority: Option<String>,
    pub freeze_authority: Option<String>,
    pub mint_authority_revoked: bool,
    pub freeze_authority_revoked: bool,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct HolderEntry {
    pub address: String,
    pub ui_amount: f64,
    pub pct_of_supply: f64,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TokenAuditResponse {
    pub mint: String,
    pub decimals: u8,
    pub supply_ui: f64,
    pub mint_authority_revoked: bool,
    pub freeze_authority_revoked: bool,
    pub top10_holders_pct: Option<f64>,
    pub largest_holder_pct: Option<f64>,
    pub holder_distribution_risk: String,
    pub holders: Vec<HolderEntry>,
    pub safety_status: String,
}

#[derive(Debug, Deserialize)]
struct AccountInfoEnvelope {
    value: Option<AccountInfoValue>,
}

#[derive(Debug, Deserialize)]
struct AccountInfoValue {
    data: Option<Value>,
}

#[derive(Debug, Deserialize)]
struct LargestAccountsEnvelope {
    value: Vec<LargestAccountEntry>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LargestAccountEntry {
    address: String,
    ui_amount: Option<f64>,
    amount: Option<String>,
    decimals: Option<u8>,
}

#[derive(Debug, Deserialize)]
struct RpcErrorObj {
    code: i64,
    message: String,
}

async fn read_bounded_body(
    mut resp: reqwest::Response,
    max_bytes: usize,
) -> Result<Bytes, HeliusError> {
    if let Some(len) = resp.content_length()
        && len > max_bytes as u64
    {
        return Err(HeliusError::Decode(
            "RPC response exceeds maximum size".to_string(),
        ));
    }

    let mut buf = Vec::with_capacity(2048);
    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| HeliusError::Transport(redact_api_key(&e.without_url().to_string())))?
    {
        let remaining = max_bytes.saturating_sub(buf.len());
        if remaining == 0 {
            break;
        }
        let take = chunk.len().min(remaining);
        buf.extend_from_slice(&chunk[..take]);
        if take < chunk.len() {
            break;
        }
    }
    Ok(Bytes::from(buf))
}

async fn post_rpc<T: for<'de> Deserialize<'de>>(
    client: &reqwest::Client,
    rpc_url: &str,
    payload: &Value,
) -> Result<T, HeliusError> {
    let resp = client
        .post(rpc_url)
        .timeout(HELIUS_TIMEOUT)
        .header(header::CONTENT_TYPE, "application/json")
        .json(payload)
        .send()
        .await
        .map_err(|e| HeliusError::Transport(redact_api_key(&e.without_url().to_string())))?;

    let status = resp.status();
    let body = read_bounded_body(resp, MAX_HELIUS_BODY_BYTES).await?;

    if !status.is_success() {
        return Err(HeliusError::UpstreamStatus(status.as_u16()));
    }

    let parsed: RpcEnvelope<T> =
        serde_json::from_slice(&body).map_err(|e| HeliusError::Decode(e.to_string()))?;

    if let Some(rpc_err) = parsed.error {
        return Err(HeliusError::RpcError {
            code: rpc_err.code,
            message: redact_api_key(&rpc_err.message),
        });
    }

    parsed
        .result
        .ok_or_else(|| HeliusError::Decode("missing RPC result".to_string()))
}

/// Calls Solana `getSignatureStatuses` RPC to check confirmation/finality without panicking or leaking keys.
pub async fn get_signature_status(
    client: &reqwest::Client,
    config: &Config,
    signature: &str,
) -> Result<bool, HeliusError> {
    let rpc_url = config
        .resolve_solana_rpc_url()
        .ok_or(HeliusError::NotConfigured)?;

    let payload = json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "getSignatureStatuses",
        "params": [[signature]],
    });

    let result: SignatureStatusesResult = post_rpc(client, &rpc_url, &payload).await?;

    let Some(entry) = result.value.into_iter().next().flatten() else {
        return Ok(false);
    };

    if entry.confirmation_status.is_empty() {
        return Ok(false);
    }

    if entry.err.is_some() {
        return Err(HeliusError::TxFailedOnChain);
    }

    Ok(entry.confirmation_status == "confirmed" || entry.confirmation_status == "finalized")
}

/// Queries native SOL balance (`getBalance`) and SPL + Token-2022 balances concurrently, summing multi-account mints.
pub async fn get_wallet_balances(
    client: &reqwest::Client,
    config: &Config,
    wallet: &str,
    extra_mint: Option<&str>,
) -> Result<WalletBalancesResponse, HeliusError> {
    let rpc_url = config
        .resolve_solana_rpc_url()
        .unwrap_or_else(|| FALLBACK_MAINNET_RPC.to_string());

    let sol_payload = json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "getBalance",
        "params": [wallet, { "commitment": "confirmed" }],
    });

    let spl_payload = json!({
        "jsonrpc": "2.0",
        "id": 2,
        "method": "getTokenAccountsByOwner",
        "params": [
            wallet,
            { "programId": SPL_TOKEN_PROGRAM_ID },
            { "encoding": "jsonParsed", "commitment": "confirmed" }
        ],
    });

    let spl22_payload = json!({
        "jsonrpc": "2.0",
        "id": 3,
        "method": "getTokenAccountsByOwner",
        "params": [
            wallet,
            { "programId": SPL_TOKEN_2022_PROGRAM_ID },
            { "encoding": "jsonParsed", "commitment": "confirmed" }
        ],
    });

    let (sol_res, spl_res, spl22_res) = tokio::join!(
        post_rpc::<NativeBalanceResult>(client, &rpc_url, &sol_payload),
        post_rpc::<TokenAccountsResult>(client, &rpc_url, &spl_payload),
        post_rpc::<TokenAccountsResult>(client, &rpc_url, &spl22_payload)
    );

    let sol_res = sol_res?;
    let spl_res = spl_res?;

    let mut mint_totals: HashMap<String, (u128, u8)> = HashMap::new();
    let mut absorb_accounts = |items: Vec<TokenAccountItem>| {
        for item in items {
            let Some(info) = item.account.data.parsed.and_then(|p| p.info) else {
                continue;
            };
            let Some(mint) = info.mint else {
                continue;
            };
            let Some(tok_amt) = info.token_amount else {
                continue;
            };
            let decimals = tok_amt.decimals.unwrap_or(6);
            let Some(amount_str) = tok_amt.amount else {
                continue;
            };
            if let Ok(parsed_amt) = amount_str.trim().parse::<u128>() {
                let entry = mint_totals.entry(mint).or_insert((0, decimals));
                entry.0 = entry.0.saturating_add(parsed_amt);
                entry.1 = decimals;
            }
        }
    };

    absorb_accounts(spl_res.value);
    if let Ok(extra) = spl22_res {
        absorb_accounts(extra.value);
    }

    let sol_mint = "So11111111111111111111111111111111111111112";
    let mut balances: HashMap<String, String> = HashMap::with_capacity(SUPPORTED_MINTS.len() + 8);
    let mut tokens: Vec<TokenBalanceEntry> = Vec::with_capacity(SUPPORTED_MINTS.len() + 8);
    let mut seen_mints: std::collections::HashSet<String> =
        std::collections::HashSet::with_capacity(SUPPORTED_MINTS.len() + 8);

    for &(symbol, mint, decimals) in SUPPORTED_MINTS {
        seen_mints.insert(mint.to_string());
        let raw_amount = if mint == sol_mint {
            sol_res.value.to_string()
        } else {
            mint_totals.get(mint).map(|x| x.0).unwrap_or(0).to_string()
        };
        balances.insert(mint.to_string(), raw_amount.clone());
        tokens.push(TokenBalanceEntry {
            symbol: symbol.to_string(),
            mint: mint.to_string(),
            decimals,
            raw_amount,
        });
    }

    // Include any non-zero arbitrary SPL / Token-2022 balances held by the wallet
    for (mint, (amt, decimals)) in &mint_totals {
        if *amt == 0 || seen_mints.contains(mint) {
            continue;
        }
        seen_mints.insert(mint.clone());
        let raw_amount = amt.to_string();
        balances.insert(mint.clone(), raw_amount.clone());
        tokens.push(TokenBalanceEntry {
            symbol: String::new(),
            mint: mint.clone(),
            decimals: *decimals,
            raw_amount,
        });
    }

    // If caller requested an explicit Pulse mint not currently held, resolve its live RPC decimals
    if let Some(mint) = extra_mint.map(str::trim).filter(|m| !m.is_empty())
        && !seen_mints.contains(mint)
    {
        let decimals = get_token_onchain_info(client, config, mint)
            .await
            .map(|info| info.decimals)
            .unwrap_or(6);
        balances.insert(mint.to_string(), "0".to_string());
        tokens.push(TokenBalanceEntry {
            symbol: String::new(),
            mint: mint.to_string(),
            decimals,
            raw_amount: "0".to_string(),
        });
    }

    Ok(WalletBalancesResponse {
        wallet: wallet.to_string(),
        sol_lamports: sol_res.value.to_string(),
        balances,
        tokens,
    })
}

/// Fetches parsed SPL / Token-2022 mint metadata (`decimals`, `supply`, `mintAuthority`, `freezeAuthority`).
pub async fn get_token_onchain_info(
    client: &reqwest::Client,
    config: &Config,
    mint: &str,
) -> Result<TokenOnchainInfo, HeliusError> {
    if mint == "So11111111111111111111111111111111111111112" {
        return Ok(TokenOnchainInfo {
            mint: mint.to_string(),
            decimals: 9,
            supply_raw: "0".to_string(),
            supply_ui: 0.0,
            mint_authority: None,
            freeze_authority: None,
            mint_authority_revoked: true,
            freeze_authority_revoked: true,
        });
    }

    let rpc_url = config
        .resolve_solana_rpc_url()
        .unwrap_or_else(|| FALLBACK_MAINNET_RPC.to_string());

    let payload = json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "getAccountInfo",
        "params": [mint, { "encoding": "jsonParsed", "commitment": "confirmed" }],
    });

    let res: AccountInfoEnvelope = post_rpc(client, &rpc_url, &payload).await?;
    let info = res
        .value
        .and_then(|v| v.data)
        .and_then(|d| d.get("parsed").cloned())
        .and_then(|p| p.get("info").cloned())
        .ok_or_else(|| HeliusError::Decode("missing parsed mint account info".to_string()))?;

    let decimals = info
        .get("decimals")
        .and_then(|v| v.as_u64())
        .map(|d| d.min(18) as u8)
        .unwrap_or(6);
    let supply_raw = info
        .get("supply")
        .and_then(|v| v.as_str())
        .unwrap_or("0")
        .to_string();
    let supply_u128 = supply_raw.parse::<u128>().unwrap_or(0);
    let supply_ui = (supply_u128 as f64) / 10f64.powi(i32::from(decimals));

    let mint_authority = info
        .get("mintAuthority")
        .and_then(|v| v.as_str())
        .map(str::to_string);
    let freeze_authority = info
        .get("freezeAuthority")
        .and_then(|v| v.as_str())
        .map(str::to_string);

    Ok(TokenOnchainInfo {
        mint: mint.to_string(),
        decimals,
        supply_raw,
        supply_ui,
        mint_authority_revoked: mint_authority.is_none(),
        freeze_authority_revoked: freeze_authority.is_none(),
        mint_authority,
        freeze_authority,
    })
}

/// Concurrently fetches on-chain mint/freeze authority and top-20 largest holders, tolerating rate-limited holder calls.
pub async fn get_token_audit(
    client: &reqwest::Client,
    config: &Config,
    mint: &str,
) -> Result<TokenAuditResponse, HeliusError> {
    let rpc_url = config
        .resolve_solana_rpc_url()
        .unwrap_or_else(|| FALLBACK_MAINNET_RPC.to_string());

    let largest_payload = json!({
        "jsonrpc": "2.0",
        "id": 2,
        "method": "getTokenLargestAccounts",
        "params": [mint, { "commitment": "confirmed" }],
    });

    let (info_res, largest_res) = tokio::join!(
        get_token_onchain_info(client, config, mint),
        post_rpc::<LargestAccountsEnvelope>(client, &rpc_url, &largest_payload)
    );

    let info = info_res?;
    let mut holders = Vec::new();

    if let Ok(largest) = largest_res {
        for entry in largest.value.into_iter().take(20) {
            let dec = entry.decimals.unwrap_or(info.decimals);
            let ui_amount = entry.ui_amount.unwrap_or_else(|| {
                let raw = entry
                    .amount
                    .as_deref()
                    .and_then(|s| s.parse::<u128>().ok())
                    .unwrap_or(0);
                (raw as f64) / 10f64.powi(i32::from(dec))
            });
            let pct_of_supply = if info.supply_ui > 0.0 {
                ((ui_amount / info.supply_ui) * 100.0).min(100.0)
            } else {
                0.0
            };
            holders.push(HolderEntry {
                address: entry.address,
                ui_amount,
                pct_of_supply,
            });
        }
    }

    let largest_holder_pct = holders.first().map(|h| h.pct_of_supply);
    let top10_holders_pct = if holders.is_empty() {
        None
    } else {
        Some(
            holders
                .iter()
                .take(10)
                .map(|h| h.pct_of_supply)
                .sum::<f64>()
                .min(100.0),
        )
    };

    let holder_distribution_risk = match top10_holders_pct {
        Some(pct) if pct >= 60.0 => "high".to_string(),
        Some(pct) if pct >= 30.0 => "medium".to_string(),
        Some(_) => "low".to_string(),
        None => "unknown".to_string(),
    };

    let safety_status = if !info.mint_authority_revoked
        || top10_holders_pct.is_some_and(|pct| pct >= 65.0)
    {
        "risk".to_string()
    } else if !info.freeze_authority_revoked
        || top10_holders_pct.is_some_and(|pct| pct >= 35.0)
        || holders.is_empty()
    {
        "caution".to_string()
    } else {
        "safe".to_string()
    };

    Ok(TokenAuditResponse {
        mint: info.mint,
        decimals: info.decimals,
        supply_ui: info.supply_ui,
        mint_authority_revoked: info.mint_authority_revoked,
        freeze_authority_revoked: info.freeze_authority_revoked,
        top10_holders_pct,
        largest_holder_pct,
        holder_distribution_risk,
        holders,
        safety_status,
    })
}

/// Reads current confirmed Solana slot via RPC `getSlot`.
pub async fn get_current_slot(
    client: &reqwest::Client,
    config: &Config,
) -> Result<u64, HeliusError> {
    let rpc_url = config
        .resolve_solana_rpc_url()
        .unwrap_or_else(|| FALLBACK_MAINNET_RPC.to_string());

    let payload = json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "getSlot",
        "params": [{ "commitment": "confirmed" }],
    });

    post_rpc::<u64>(client, &rpc_url, &payload).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        config::{DEFAULT_JUPITER_API_URL, parse_allowed_origins},
        state::build_test_http_client,
    };
    use axum::{Json, Router, routing::post};
    use tokio::net::TcpListener;

    async fn spawn_mock_rpc(response_body: &'static str) -> String {
        let app = Router::new().route(
            "/",
            post(move || async move {
                (
                    reqwest::StatusCode::OK,
                    [(header::CONTENT_TYPE, "application/json")],
                    response_body,
                )
            }),
        );
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });
        format!("http://{addr}")
    }

    async fn spawn_mock_balance_rpc() -> String {
        let app = Router::new().route(
            "/",
            post(|Json(req): Json<Value>| async move {
                let method = req.get("method").and_then(|v| v.as_str()).unwrap_or("");
                if method == "getBalance" {
                    Json(json!({
                        "jsonrpc": "2.0",
                        "id": 1,
                        "result": { "value": 2500000000u64 }
                    }))
                } else {
                    let program_id = req["params"][1]["programId"].as_str().unwrap_or("");
                    if program_id == SPL_TOKEN_2022_PROGRAM_ID {
                        return Json(json!({
                            "jsonrpc": "2.0",
                            "id": 3,
                            "result": {
                                "value": [
                                    {
                                        "account": {
                                            "data": {
                                                "parsed": {
                                                    "info": {
                                                        "mint": "HeLp6NuQkmYB4pYWo2zYs22mESHXPQYzXbB8n4V98jwC",
                                                        "tokenAmount": { "amount": "420000000", "decimals": 9 }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                ]
                            }
                        }));
                    }
                    Json(json!({
                        "jsonrpc": "2.0",
                        "id": 2,
                        "result": {
                            "value": [
                                {
                                    "account": {
                                        "data": {
                                            "parsed": {
                                                "info": {
                                                    "mint": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
                                                    "tokenAmount": { "amount": "1500000", "decimals": 6 }
                                                }
                                            }
                                        }
                                    }
                                },
                                {
                                    "account": {
                                        "data": {
                                            "parsed": {
                                                "info": {
                                                    "mint": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
                                                    "tokenAmount": { "amount": "500000", "decimals": 6 }
                                                }
                                            }
                                        }
                                    }
                                }
                            ]
                        }
                    }))
                }
            }),
        );
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });
        format!("http://{addr}")
    }

    fn rpc_config(url: Option<String>, helius_api_key: Option<String>) -> Config {
        Config {
            listen_addr: "0.0.0.0:8080".to_string(),
            database_url: "postgres://postgres:postgres@localhost:5432/lightyear".to_string(),
            allowed_origins: parse_allowed_origins("", "", ""),
            jupiter_api_url: DEFAULT_JUPITER_API_URL.to_string(),
            jupiter_api_key: None,
            helius_api_key,
            solana_rpc_url: url,
            admin_secret: None,
        }
    }

    #[tokio::test]
    async fn test_helius_confirmed_and_failed_on_chain() {
        let client = build_test_http_client();

        let ok_url = spawn_mock_rpc(
            r#"{"jsonrpc":"2.0","id":1,"result":{"value":[{"confirmationStatus":"confirmed","err":null}]}}"#,
        )
        .await;
        let confirmed = get_signature_status(&client, &rpc_config(Some(ok_url), None), "sig123")
            .await
            .unwrap();
        assert!(confirmed);

        let fail_url = spawn_mock_rpc(
            r#"{"jsonrpc":"2.0","id":1,"result":{"value":[{"confirmationStatus":"confirmed","err":{"InstructionError":[0,"Custom"]}}]}}"#,
        )
        .await;
        let err = get_signature_status(&client, &rpc_config(Some(fail_url), None), "sig123")
            .await
            .unwrap_err();
        assert!(matches!(err, HeliusError::TxFailedOnChain));
    }

    #[tokio::test]
    async fn test_wallet_balances_sums_multiple_accounts_and_zero_fills() {
        let rpc_url = spawn_mock_balance_rpc().await;
        let client = build_test_http_client();
        let res = get_wallet_balances(
            &client,
            &rpc_config(Some(rpc_url), None),
            "So11111111111111111111111111111111111111112",
            None,
        )
        .await
        .unwrap();

        assert_eq!(res.sol_lamports, "2500000000");
        assert_eq!(
            res.balances.get("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v").map(String::as_str),
            Some("2000000")
        );
        assert_eq!(
            res.balances.get("JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN").map(String::as_str),
            Some("0")
        );
        assert_eq!(
            res.balances.get("HeLp6NuQkmYB4pYWo2zYs22mESHXPQYzXbB8n4V98jwC").map(String::as_str),
            Some("420000000")
        );
        assert_eq!(res.tokens.len(), 13);
    }

    #[tokio::test]
    async fn test_helius_transport_error_strips_api_key() {
        let client = build_test_http_client();
        let cfg = rpc_config(None, Some("super-secret-helius-key".to_string()));
        let cfg_with_url = Config {
            helius_api_key: None,
            solana_rpc_url: Some("http://127.0.0.1:1/?api-key=super-secret-helius-key".to_string()),
            ..cfg
        };

        let err = get_signature_status(&client, &cfg_with_url, "sig123")
            .await
            .unwrap_err();
        let msg = err.to_string();
        assert!(!msg.contains("super-secret-helius-key"));
    }
}
