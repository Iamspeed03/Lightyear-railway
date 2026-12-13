use std::time::Duration;

use axum::body::Bytes;
use reqwest::{StatusCode, header};
use serde_json::{Map, Value, json};
use thiserror::Error;

use crate::{config::Config, error::redact_api_key, models::quote::QuoteResponse};

const JUPITER_TIMEOUT: Duration = Duration::from_secs(12);
const MAX_UPSTREAM_BODY_BYTES: usize = 4 * 1024 * 1024;
const DEFAULT_PRIORITY_FEE_LAMPORTS: u64 = 1_000_000;
const MIN_PRIORITY_FEE_LAMPORTS: u64 = 50_000;
const MAX_PRIORITY_FEE_LAMPORTS: u64 = 10_000_000;

pub fn clamp_priority_lamports(requested: Option<u64>) -> u64 {
    requested
        .unwrap_or(DEFAULT_PRIORITY_FEE_LAMPORTS)
        .clamp(MIN_PRIORITY_FEE_LAMPORTS, MAX_PRIORITY_FEE_LAMPORTS)
}

#[derive(Debug, Error)]
pub enum JupiterError {
    #[error("invalid jupiter URL: {0}")]
    InvalidUrl(String),

    #[error("jupiter request failed: {0}")]
    Transport(String),

    #[error("jupiter returned HTTP {status}: {body}")]
    Upstream { status: StatusCode, body: String },

    #[error("failed to decode jupiter response: {0}")]
    Decode(String),
}

fn apply_jupiter_headers(
    builder: reqwest::RequestBuilder,
    config: &Config,
) -> reqwest::RequestBuilder {
    let builder = builder.header(header::ACCEPT, "application/json");
    match config.jupiter_api_key.as_deref() {
        Some(api_key) if !api_key.is_empty() => builder.header("x-api-key", api_key),
        _ => builder,
    }
}

async fn read_bounded_body(
    mut resp: reqwest::Response,
    max_bytes: usize,
) -> Result<Bytes, JupiterError> {
    if let Some(len) = resp.content_length()
        && len > max_bytes as u64
    {
        return Err(JupiterError::Decode(
            "upstream response exceeds maximum size".to_string(),
        ));
    }

    let mut buf = Vec::with_capacity(4096);
    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| JupiterError::Transport(redact_api_key(&e.without_url().to_string())))?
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

/// Calls Jupiter Swap v1 `/quote` with caller-specified `slippageBps`, preserving raw JSON alongside typed metadata.
pub async fn get_quote(
    client: &reqwest::Client,
    config: &Config,
    input_mint: &str,
    output_mint: &str,
    amount: &str,
    slippage_bps: i32,
) -> Result<(QuoteResponse, Map<String, Value>), JupiterError> {
    let base = config.jupiter_api_url.trim_end_matches('/');
    let mut url = url::Url::parse(&format!("{base}/quote"))
        .map_err(|e| JupiterError::InvalidUrl(e.to_string()))?;

    let slippage_str = slippage_bps.to_string();
    url.query_pairs_mut()
        .append_pair("inputMint", input_mint)
        .append_pair("outputMint", output_mint)
        .append_pair("amount", amount)
        .append_pair("slippageBps", &slippage_str);

    let req = apply_jupiter_headers(client.get(url).timeout(JUPITER_TIMEOUT), config);
    let resp = req
        .send()
        .await
        .map_err(|e| JupiterError::Transport(redact_api_key(&e.without_url().to_string())))?;

    let status = resp.status();
    let body = read_bounded_body(resp, MAX_UPSTREAM_BODY_BYTES).await?;

    if status != StatusCode::OK {
        return Err(JupiterError::Upstream {
            status,
            body: String::from_utf8_lossy(&body).into_owned(),
        });
    }

    let raw_map: Map<String, Value> =
        serde_json::from_slice(&body).map_err(|e| JupiterError::Decode(e.to_string()))?;
    let parsed: QuoteResponse = serde_json::from_value(Value::Object(raw_map.clone()))
        .map_err(|e| JupiterError::Decode(e.to_string()))?;

    Ok((parsed, raw_map))
}

/// Forwards exact `quoteResponse` to Jupiter Swap v1 `/swap` with dynamic CU & clamped priority fee.
pub async fn build_swap_transaction(
    client: &reqwest::Client,
    config: &Config,
    user_wallet: &str,
    quote_response: &Map<String, Value>,
    max_priority_lamports: Option<u64>,
) -> Result<Value, JupiterError> {
    let base = config.jupiter_api_url.trim_end_matches('/');
    let url = format!("{base}/swap");
    let capped_lamports = clamp_priority_lamports(max_priority_lamports);

    let payload = json!({
        "quoteResponse": quote_response,
        "userPublicKey": user_wallet,
        "wrapAndUnwrapSol": true,
        "dynamicComputeUnitLimit": true,
        "prioritizationFeeLamports": {
            "priorityLevelWithMaxLamports": {
                "maxLamports": capped_lamports,
                "priorityLevel": "high"
            }
        }
    });

    let req = apply_jupiter_headers(
        client
            .post(url)
            .timeout(JUPITER_TIMEOUT)
            .header(header::CONTENT_TYPE, "application/json")
            .json(&payload),
        config,
    );

    let resp = req
        .send()
        .await
        .map_err(|e| JupiterError::Transport(redact_api_key(&e.without_url().to_string())))?;

    let status = resp.status();
    let body = read_bounded_body(resp, MAX_UPSTREAM_BODY_BYTES).await?;

    if status != StatusCode::OK {
        return Err(JupiterError::Upstream {
            status,
            body: String::from_utf8_lossy(&body).into_owned(),
        });
    }

    serde_json::from_slice::<Value>(&body).map_err(|e| JupiterError::Decode(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{config::parse_allowed_origins, state::build_test_http_client};
    use axum::{Json, Router, routing::get, routing::post};
    use tokio::net::TcpListener;

    async fn spawn_mock_jupiter() -> String {
        let app = Router::new()
            .route(
                "/quote",
                get(
                    |axum::extract::Query(params): axum::extract::Query<
                        std::collections::HashMap<String, String>,
                    >| async move {
                        Json(json!({
                            "inputMint": params.get("inputMint").cloned().unwrap_or_default(),
                            "inAmount": params.get("amount").cloned().unwrap_or_default(),
                            "outputMint": params.get("outputMint").cloned().unwrap_or_default(),
                            "outAmount": "5953582",
                            "otherAmountThreshold": "5923814",
                            "swapMode": "ExactIn",
                            "slippageBps": params.get("slippageBps").and_then(|v| v.parse::<i32>().ok()).unwrap_or(50),
                            "contextSlot": 312849104
                        }))
                    },
                ),
            )
            .route(
                "/swap",
                post(|Json(body): Json<Value>| async move {
                    assert_eq!(body["wrapAndUnwrapSol"], Value::Bool(true));
                    assert_eq!(body["dynamicComputeUnitLimit"], Value::Bool(true));
                    assert_eq!(
                        body["prioritizationFeeLamports"]["priorityLevelWithMaxLamports"]["maxLamports"],
                        json!(DEFAULT_PRIORITY_FEE_LAMPORTS)
                    );
                    (
                        StatusCode::OK,
                        [(header::CONTENT_TYPE, "application/json")],
                        r#"{"swapTransaction":"BASE64_UNSIGNED_TX","lastValidBlockHeight":312849300}"#,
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

    #[tokio::test]
    async fn test_jupiter_mock_server() {
        let base_url = spawn_mock_jupiter().await;
        let client = build_test_http_client();
        let cfg = Config {
            listen_addr: "0.0.0.0:8080".to_string(),
            database_url: "postgres://postgres:postgres@localhost:5432/lightyear".to_string(),
            allowed_origins: parse_allowed_origins("", "", ""),
            jupiter_api_url: base_url,
            jupiter_api_key: None,
            helius_api_key: None,
            solana_rpc_url: None,
            admin_secret: None,
        };

        let (quote, raw) = get_quote(&client, &cfg, "SOL", "USDC", "100000000", 100)
            .await
            .unwrap();
        assert_eq!(quote.out_amount, "5953582");
        assert_eq!(quote.slippage_bps, 100);
        assert_eq!(raw.get("contextSlot"), Some(&json!(312849104)));

        let swap_json = build_swap_transaction(&client, &cfg, "Wallet111", &raw, None)
            .await
            .unwrap();
        assert_eq!(
            swap_json["swapTransaction"],
            Value::String("BASE64_UNSIGNED_TX".to_string())
        );
        assert_eq!(clamp_priority_lamports(None), DEFAULT_PRIORITY_FEE_LAMPORTS);
        assert_eq!(clamp_priority_lamports(Some(1_000)), MIN_PRIORITY_FEE_LAMPORTS);
        assert_eq!(clamp_priority_lamports(Some(2_000_000)), 2_000_000);
        assert_eq!(clamp_priority_lamports(Some(50_000_000)), MAX_PRIORITY_FEE_LAMPORTS);
    }
}
