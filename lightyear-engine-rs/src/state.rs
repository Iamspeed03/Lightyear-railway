use std::time::Duration;

use sqlx::PgPool;
use tokio_util::{sync::CancellationToken, task::TaskTracker};

use crate::config::Config;

/// Immutable shared application state wrapped in `Arc<AppState>` (zero mutex contention on hot paths).
#[derive(Clone)]
pub struct AppState {
    pub db: PgPool,
    pub http_client: reqwest::Client,
    pub config: Config,
    pub shutdown_token: CancellationToken,
    pub task_tracker: TaskTracker,
}

impl AppState {
    pub fn new(db: PgPool, config: Config) -> Result<Self, String> {
        let http_client = build_http_client()?;
        Ok(Self {
            db,
            http_client,
            config,
            shutdown_token: CancellationToken::new(),
            task_tracker: TaskTracker::new(),
        })
    }
}

/// Builds a single pooled HTTP/2-capable `reqwest::Client` with keep-alive, TCP nodelay, and explicit timeouts.
pub fn build_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(15))
        .pool_idle_timeout(Duration::from_secs(90))
        .pool_max_idle_per_host(16)
        .tcp_nodelay(true)
        .build()
        .map_err(|e| format!("failed to build HTTP client: {e}"))
}

#[cfg(test)]
pub fn build_test_http_client() -> reqwest::Client {
    reqwest::Client::builder()
        .no_proxy()
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(15))
        .tcp_nodelay(true)
        .build()
        .unwrap()
}
