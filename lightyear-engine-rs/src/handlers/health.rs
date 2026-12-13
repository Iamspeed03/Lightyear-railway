use std::{sync::Arc, time::Duration};

use axum::{Json, extract::State, http::StatusCode, response::IntoResponse};
use serde_json::json;

use crate::state::AppState;

pub const HEALTH_MESSAGE: &str = "Lightyear Engine is online and ready for liftoff";

/// `GET /health` — reports engine status, DB connectivity, and RPC readiness without leaking secrets.
pub async fn handle_health(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let db_ok = tokio::time::timeout(
        Duration::from_secs(2),
        sqlx::query("SELECT 1").execute(&state.db),
    )
    .await
    .is_ok_and(|res| res.is_ok());

    let rpc_configured = state.config.resolve_solana_rpc_url().is_some();
    let status_label = if db_ok { "ok" } else { "degraded" };

    (
        StatusCode::OK,
        Json(json!({
            "status": status_label,
            "message": HEALTH_MESSAGE,
            "database": if db_ok { "connected" } else { "unavailable" },
            "rpc": if rpc_configured { "configured" } else { "public_fallback" },
        })),
    )
}
