use std::time::Duration;

use axum::body::Bytes;
use reqwest::header;
use serde::Deserialize;
use serde_json::{Value, json};
use thiserror::Error;

use crate::{config::Config, error::redact_api_key};

const HELIUS_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_HELIUS_BODY_BYTES: usize = 1024 * 1024;

#[derive(Debug, Error)]
pub enum HeliusError {
    #[error("HELIUS_API_KEY is not configured")]
    NotConfigured,

    #[error("transaction failed on chain")]
    TxFailedOnChain,

    #[error("helius RPC request failed: {0}")]
    Transport(String),

    #[error("helius returned HTTP {0}")]
    UpstreamStatus(u16),

    #[error("helius RPC error {code}: {message}")]
    RpcError { code: i64, message: String },

    #[error("failed to decode helius response: {0}")]
    Decode(String),
}

#[derive(Debug, Deserialize)]
struct SignatureStatusesResponse {
    result: Option<SignatureStatusesResult>,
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
            "helius response exceeds maximum size".to_string(),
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

    let resp = client
        .post(&rpc_url)
        .timeout(HELIUS_TIMEOUT)
        .header(header::CONTENT_TYPE, "application/json")
        .json(&payload)
        .send()
        .await
        .map_err(|e| HeliusError::Transport(redact_api_key(&e.without_url().to_string())))?;

    let status = resp.status();
    let body = read_bounded_body(resp, MAX_HELIUS_BODY_BYTES).await?;

    if !status.is_success() {
        return Err(HeliusError::UpstreamStatus(status.as_u16()));
    }

    let parsed: SignatureStatusesResponse =
        serde_json::from_slice(&body).map_err(|e| HeliusError::Decode(e.to_string()))?;

    if let Some(rpc_err) = parsed.error {
        return Err(HeliusError::RpcError {
            code: rpc_err.code,
            message: redact_api_key(&rpc_err.message),
        });
    }

    let Some(entry) = parsed
        .result
        .and_then(|r| r.value.into_iter().next())
        .flatten()
    else {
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        config::{DEFAULT_JUPITER_API_URL, parse_allowed_origins},
        state::build_test_http_client,
    };
    use axum::{Router, routing::post};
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

    fn rpc_config(url: Option<String>, helius_api_key: Option<String>) -> Config {
        Config {
            listen_addr: "0.0.0.0:8080".to_string(),
            database_url: "postgres://postgres:postgres@localhost:5432/lightyear".to_string(),
            allowed_origins: parse_allowed_origins("", ""),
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
    async fn test_helius_transport_error_strips_api_key() {
        let client = build_test_http_client();
        let cfg = rpc_config(None, Some("super-secret-helius-key".to_string()));
        // Force transport failure by pointing to closed port via SOLANA_RPC_URL with api-key param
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
