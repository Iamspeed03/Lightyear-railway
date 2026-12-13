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

/// Queries native SOL balance (`getBalance`) and SPL token balances (`getTokenAccountsByOwner`), summing multi-account mints.
pub async fn get_wallet_balances(
    client: &reqwest::Client,
    config: &Config,
    wallet: &str,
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

    let (sol_res, spl_res) = tokio::try_join!(
        post_rpc::<NativeBalanceResult>(client, &rpc_url, &sol_payload),
        post_rpc::<TokenAccountsResult>(client, &rpc_url, &spl_payload)
    )?;

    let mut mint_totals: HashMap<String, u128> = HashMap::new();
    for item in spl_res.value {
        let Some(info) = item.account.data.parsed.and_then(|p| p.info) else {
            continue;
        };
        let Some(mint) = info.mint else {
            continue;
        };
        let Some(amount_str) = info.token_amount.and_then(|t| t.amount) else {
            continue;
        };
        if let Ok(parsed_amt) = amount_str.trim().parse::<u128>() {
            let entry = mint_totals.entry(mint).or_insert(0);
            *entry = entry.saturating_add(parsed_amt);
        }
    }

    let sol_mint = "So11111111111111111111111111111111111111112";
    let mut balances: HashMap<String, String> = HashMap::with_capacity(SUPPORTED_MINTS.len());
    let mut tokens: Vec<TokenBalanceEntry> = Vec::with_capacity(SUPPORTED_MINTS.len());

    for &(symbol, mint, decimals) in SUPPORTED_MINTS {
        let raw_amount = if mint == sol_mint {
            sol_res.value.to_string()
        } else {
            mint_totals.get(mint).copied().unwrap_or(0).to_string()
        };
        balances.insert(mint.to_string(), raw_amount.clone());
        tokens.push(TokenBalanceEntry {
            symbol: symbol.to_string(),
            mint: mint.to_string(),
            decimals,
            raw_amount,
        });
    }

    Ok(WalletBalancesResponse {
        wallet: wallet.to_string(),
        sol_lamports: sol_res.value.to_string(),
        balances,
        tokens,
    })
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
                                                    "tokenAmount": { "amount": "1500000" }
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
                                                    "tokenAmount": { "amount": "500000" }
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
        assert_eq!(res.tokens.len(), 12);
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
