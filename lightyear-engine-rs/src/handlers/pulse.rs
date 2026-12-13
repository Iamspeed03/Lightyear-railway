use std::sync::Arc;

use axum::{
    Json,
    extract::{Query, State},
    http::StatusCode,
    response::IntoResponse,
};
use serde::Deserialize;

use crate::{services::discovery, state::AppState};

#[derive(Debug, Deserialize)]
pub struct SearchQuery {
    pub q: Option<String>,
}

/// `GET /api/pulse` — returns 3-column Solana discovery feed (`newPairs`, `finalStretch`, `migrated`) with 10s cache & stale fallback.
pub async fn handle_get_pulse(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    if let Some(cached) = state.pulse_cache.get("pulse") {
        return (StatusCode::OK, Json(cached));
    }

    let fresh = discovery::fetch_pulse(&state.http_client).await;
    if fresh.new_pairs.is_empty()
        && fresh.final_stretch.is_empty()
        && fresh.migrated.is_empty()
        && let Some(stale) = state.pulse_cache.get_stale("pulse")
    {
        return (StatusCode::OK, Json(stale));
    }

    state.pulse_cache.insert("pulse".to_string(), fresh.clone());
    (StatusCode::OK, Json(fresh))
}

/// `GET /api/tokens/search?q=...` — searches any Solana SPL mint or ticker via DexScreener (`chainId == "solana"`).
pub async fn handle_search_tokens(
    State(state): State<Arc<AppState>>,
    Query(query): Query<SearchQuery>,
) -> impl IntoResponse {
    let q = query.q.unwrap_or_default().trim().to_string();
    if q.is_empty() {
        return (
            StatusCode::OK,
            Json(discovery::TokenSearchResponse { tokens: Vec::new() }),
        );
    }

    let cache_key = q.to_ascii_lowercase();
    if let Some(cached) = state.search_cache.get(&cache_key) {
        return (StatusCode::OK, Json(cached));
    }

    let fresh = discovery::search_solana_tokens(&state.http_client, &q).await;
    if fresh.tokens.is_empty()
        && let Some(stale) = state.search_cache.get_stale(&cache_key)
    {
        return (StatusCode::OK, Json(stale));
    }

    state.search_cache.insert(cache_key, fresh.clone());
    (StatusCode::OK, Json(fresh))
}
