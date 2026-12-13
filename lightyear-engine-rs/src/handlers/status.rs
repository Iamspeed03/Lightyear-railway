use std::sync::Arc;

use axum::{Json, extract::State, http::StatusCode, response::IntoResponse};

use crate::{services::discovery, state::AppState};

/// `GET /api/status` — returns SOL/ETH/BTC USD prices + RPC/DB health + slot (10s TTL cache).
pub async fn handle_get_status(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    if let Some(cached) = state.status_cache.get("status") {
        return (StatusCode::OK, Json(cached));
    }

    let status = discovery::fetch_status_summary(&state.http_client, &state.config).await;
    state.status_cache.insert("status".to_string(), status.clone());
    (StatusCode::OK, Json(status))
}
