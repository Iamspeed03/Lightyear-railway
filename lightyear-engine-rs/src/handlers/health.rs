use axum::{http::StatusCode, response::IntoResponse};

pub const HEALTH_MESSAGE: &str = "Lightyear Engine is online and ready for liftoff 🚀";

/// `GET /health` — exact response string and 200 OK matching Go engine.
pub async fn handle_health() -> impl IntoResponse {
    (StatusCode::OK, HEALTH_MESSAGE)
}
