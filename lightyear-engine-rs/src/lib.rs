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
    routing::{delete, get, patch, post},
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
        .route("/pulse", get(handlers::pulse::handle_get_pulse))
        .route("/tokens/search", get(handlers::pulse::handle_search_tokens))
        .route(
            "/tokens/{mint}/overview",
            get(handlers::token_analytics::handle_token_overview),
        )
        .route(
            "/tokens/{mint}/audit",
            get(handlers::token_analytics::handle_token_audit),
        )
        .route(
            "/tokens/{mint}/ohlcv",
            get(handlers::token_analytics::handle_token_ohlcv),
        )
        .route(
            "/tokens/{mint}/trades",
            get(handlers::token_analytics::handle_token_trades),
        )
        .route(
            "/watchlist",
            get(handlers::user_prefs::handle_get_watchlist)
                .post(handlers::user_prefs::handle_add_watchlist),
        )
        .route(
            "/watchlist/{mint}",
            delete(handlers::user_prefs::handle_remove_watchlist),
        )
        .route(
            "/presets",
            get(handlers::user_prefs::handle_get_presets)
                .put(handlers::user_prefs::handle_upsert_preset),
        )
        .route(
            "/orders",
            get(handlers::orders::handle_list_orders)
                .post(handlers::orders::handle_create_order),
        )
        .route(
            "/orders/{id}",
            patch(handlers::orders::handle_patch_order)
                .delete(handlers::orders::handle_delete_order),
        )
        .route("/portfolio", get(handlers::portfolio::handle_get_portfolio))
        .route("/status", get(handlers::status::handle_get_status))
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
            Method::PATCH,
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

    #[tokio::test]
    async fn test_new_routes_validation_and_patch_cors() {
        let origins = parse_allowed_origins("", "", "");
        let app = build_router(test_state(origins));

        let patch_pre = app
            .clone()
            .oneshot(
                Request::builder()
                    .method(Method::OPTIONS)
                    .uri("/api/orders/abc")
                    .header("Origin", "http://localhost:3000")
                    .header("Access-Control-Request-Method", "PATCH")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(patch_pre.status(), StatusCode::OK);
        assert_eq!(
            patch_pre
                .headers()
                .get("Access-Control-Allow-Methods")
                .and_then(|v| v.to_str().ok())
                .is_some_and(|m| m.contains("PATCH")),
            true
        );

        let presets_default = app
            .clone()
            .oneshot(
                Request::builder()
                    .method(Method::GET)
                    .uri("/api/presets")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(presets_default.status(), StatusCode::OK);

        for uri in [
            "/api/tokens/not-a-mint/audit",
            "/api/tokens/not-a-mint/overview",
            "/api/watchlist?wallet=bad",
            "/api/orders?wallet=bad",
            "/api/portfolio?wallet=bad",
        ] {
            let res = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method(Method::GET)
                        .uri(uri)
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(res.status(), StatusCode::BAD_REQUEST, "uri={uri}");
        }
    }
}
