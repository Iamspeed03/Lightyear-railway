use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::json;
use thiserror::Error;

/// Typed application error mapping domain/service failures to exact HTTP status codes.
#[derive(Debug, Error)]
pub enum AppError {
    #[error("{0}")]
    BadRequest(String),

    #[error("Unauthorized")]
    Unauthorized,

    #[error("{0}")]
    NotFound(String),

    #[error("{0}")]
    Conflict(String),

    #[error("{0}")]
    ServiceUnavailable(String),

    #[error("{0}")]
    BadGateway(String),

    #[error("Upstream returned HTTP {status}")]
    UpstreamVerbatim { status: StatusCode, body: String },

    #[error("{0}")]
    Internal(String),
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        match self {
            Self::BadRequest(msg) => (StatusCode::BAD_REQUEST, Json(json!({ "error": msg }))).into_response(),
            Self::Unauthorized => (StatusCode::UNAUTHORIZED, Json(json!({ "error": "Unauthorized" }))).into_response(),
            Self::NotFound(msg) => (StatusCode::NOT_FOUND, Json(json!({ "error": msg }))).into_response(),
            Self::Conflict(msg) => (StatusCode::CONFLICT, Json(json!({ "error": msg }))).into_response(),
            Self::ServiceUnavailable(msg) => (StatusCode::SERVICE_UNAVAILABLE, Json(json!({ "error": msg }))).into_response(),
            Self::BadGateway(msg) => (StatusCode::BAD_GATEWAY, Json(json!({ "error": msg }))).into_response(),
            Self::UpstreamVerbatim { status, body } => (status, body).into_response(),
            Self::Internal(msg) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": msg }))).into_response(),
        }
    }
}

/// Strips any `api-key=...` query parameter from strings before logging or returning errors.
pub fn redact_api_key(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;

    while let Some(idx) = rest.find("api-key=") {
        out.push_str(&rest[..idx]);
        out.push_str("api-key=REDACTED");
        let after = &rest[idx + "api-key=".len()..];
        match after.find(['&', ' ', '"', '\'', '\n', '\r']) {
            Some(end) => rest = &after[end..],
            None => {
                rest = "";
                break;
            }
        }
    }
    out.push_str(rest);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_redact_api_key() {
        let raw = "error posting to https://mainnet.helius-rpc.com/?api-key=secret-123&foo=bar";
        let sanitized = redact_api_key(raw);
        assert!(!sanitized.contains("secret-123"));
        assert_eq!(
            sanitized,
            "error posting to https://mainnet.helius-rpc.com/?api-key=REDACTED&foo=bar"
        );
    }
}
