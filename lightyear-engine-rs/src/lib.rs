#![cfg_attr(
    not(test),
    deny(
        clippy::unwrap_used,
        clippy::expect_used,
        clippy::panic,
        clippy::todo,
        clippy::unimplemented
    )
)]

pub mod config;
pub mod error;
pub mod handlers;
pub mod models;
pub mod repository;
pub mod services;
pub mod state;

use std::{sync::Arc, time::Duration};

use axum::{
    Router,
    extract::DefaultBodyLimit,
    http::{HeaderName, HeaderValue, Method, StatusCode, header},
    routing::{get, post},
};
use tower_http::{
    catch_panic::CatchPanicLayer,
    compression::CompressionLayer,
    cors::{AllowOrigin, CorsLayer},
    timeout::TimeoutLayer,
    trace::TraceLayer,
};

use crate::state::AppState;

const STANDARD_BODY_LIMIT: usize = 64 * 1024;
const SWAP_BODY_LIMIT: usize = 1024 * 1024;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(60);

/// Builds the Axum router with CORS, body limits, panic recovery, tracing, and request timeout.
pub fn build_router(state: Arc<AppState>) -> Router {
    let cors = build_cors_layer(&state.config.allowed_origins);

    let swap_router = Router::new()
        .route("/swap", post(handlers::swap::handle_execute_swap))
        .layer(DefaultBodyLimit::max(SWAP_BODY_LIMIT));

    let api_router = Router::new()
        .route("/users", post(handlers::users::handle_create_user))
        .route("/users/me", get(handlers::users::handle_get_me))
        .route("/users/kyc", post(handlers::users::handle_submit_kyc))
        .route(
            "/admin/kyc/approve",
            post(handlers::users::handle_approve_kyc),
        )
        .route("/balances", get(handlers::balances::handle_get_balances))
        .route("/quote", get(handlers::quote::handle_get_quote))
        .route(
            "/transactions",
            post(handlers::transactions::handle_record_transaction)
                .get(handlers::transactions::handle_get_transactions),
        )
        .route(
            "/transactions/{id}/tds-cert",
            get(handlers::transactions::handle_get_tds_certificate),
        )
        .layer(DefaultBodyLimit::max(STANDARD_BODY_LIMIT))
        .merge(swap_router);

    Router::new()
        .route("/health", get(handlers::health::handle_health))
        .nest("/api", api_router)
        .layer(CompressionLayer::new())
        .layer(CatchPanicLayer::new())
        .layer(TimeoutLayer::with_status_code(
            StatusCode::REQUEST_TIMEOUT,
            REQUEST_TIMEOUT,
        ))
        .layer(TraceLayer::new_for_http())
        .layer(cors)
        .with_state(state)
}

fn build_cors_layer(allowed_origins: &[String]) -> CorsLayer {
    let header_origins: Vec<HeaderValue> = allowed_origins
        .iter()
        .filter_map(|origin| match HeaderValue::from_str(origin) {
            Ok(val) => Some(val),
            Err(err) => {
                tracing::warn!(origin = %origin, error = %err, "Ignoring invalid CORS origin");
                None
            }
        })
        .collect();

    CorsLayer::new()
        .allow_origin(AllowOrigin::list(header_origins))
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers([
            header::ACCEPT,
            header::AUTHORIZATION,
            header::CONTENT_TYPE,
            HeaderName::from_static("x-admin-secret"),
        ])
        .allow_credentials(true)
}

#[cfg(test)]
pub(crate) mod tests {
    use axum::body::Body;
    use axum::http::Request;
    use http_body_util::BodyExt;
    use sqlx::postgres::PgPoolOptions;
    use tower::ServiceExt;

    use super::*;
    use crate::config::{Config, DEFAULT_JUPITER_API_URL, parse_allowed_origins};

    pub fn test_state(allowed_origins: Vec<String>) -> Arc<AppState> {
        let pool = PgPoolOptions::new()
            .connect_lazy("postgres://postgres:postgres@localhost:5432/lightyear")
            .unwrap();
        let config = Config {
            listen_addr: "0.0.0.0:8080".to_string(),
            database_url: "postgres://postgres:postgres@localhost:5432/lightyear".to_string(),
            allowed_origins,
            jupiter_api_url: DEFAULT_JUPITER_API_URL.to_string(),
            jupiter_api_key: None,
            helius_api_key: None,
            solana_rpc_url: None,
            admin_secret: None,
        };
        Arc::new(AppState::new(pool, config).unwrap())
    }

    pub fn test_state_with_config(admin_secret: Option<String>) -> Arc<AppState> {
        let pool = PgPoolOptions::new()
            .connect_lazy("postgres://postgres:postgres@localhost:5432/lightyear")
            .unwrap();
        let config = Config {
            listen_addr: "0.0.0.0:8080".to_string(),
            database_url: "postgres://postgres:postgres@localhost:5432/lightyear".to_string(),
            allowed_origins: vec!["http://localhost:3000".to_string()],
            jupiter_api_url: DEFAULT_JUPITER_API_URL.to_string(),
            jupiter_api_key: None,
            helius_api_key: None,
            solana_rpc_url: None,
            admin_secret,
        };
        Arc::new(AppState::new(pool, config).unwrap())
    }

    #[tokio::test]
    async fn test_health_and_cors_preflight() {
        let origins = parse_allowed_origins(
            "https://cockpit.up.railway.app,https://custom.lightyear.app",
            "",
            "",
        );
        let app = build_router(test_state(origins));

        let res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method(Method::GET)
                    .uri("/health")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let body = res.into_body().collect().await.unwrap().to_bytes();
        let health_json: serde_json::Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(health_json["message"], handlers::health::HEALTH_MESSAGE);

        for origin in [
            "http://localhost:3000",
            "http://localhost:3005",
            "http://127.0.0.1:3005",
            "https://lightyear.up.railway.app",
            "https://cockpit.up.railway.app",
            "https://custom.lightyear.app",
        ] {
            let pre = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method(Method::OPTIONS)
                        .uri("/api/quote")
                        .header("Origin", origin)
                        .header("Access-Control-Request-Method", "GET")
                        .header(
                            "Access-Control-Request-Headers",
                            "Content-Type,X-Admin-Secret",
                        )
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(pre.status(), StatusCode::OK);
            assert_eq!(
                pre.headers()
                    .get("Access-Control-Allow-Origin")
                    .and_then(|v| v.to_str().ok()),
                Some(origin)
            );
        }

        let bad_pre = app
            .oneshot(
                Request::builder()
                    .method(Method::OPTIONS)
                    .uri("/api/quote")
                    .header("Origin", "https://evil.example.com")
                    .header("Access-Control-Request-Method", "GET")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert!(
            bad_pre
                .headers()
                .get("Access-Control-Allow-Origin")
                .is_none()
        );
    }
}
