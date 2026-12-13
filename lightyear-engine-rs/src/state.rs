use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use sqlx::PgPool;
use tokio_util::{sync::CancellationToken, task::TaskTracker};

use crate::{
    config::Config,
    models::quote::EnrichedQuoteResponse,
    services::helius::WalletBalancesResponse,
};

const QUOTE_CACHE_TTL: Duration = Duration::from_millis(1200);
const BALANCE_CACHE_TTL: Duration = Duration::from_secs(6);
const MAX_CACHE_ENTRIES: usize = 512;

#[derive(Clone)]
struct CacheEntry<V> {
    value: V,
    expires_at: Instant,
}

/// Bounded, synchronous in-memory TTL cache (lock is never held across `.await`).
#[derive(Clone)]
pub struct TtlCache<V> {
    ttl: Duration,
    max_entries: usize,
    inner: Arc<Mutex<HashMap<String, CacheEntry<V>>>>,
}

impl<V: Clone> TtlCache<V> {
    pub fn new(ttl: Duration, max_entries: usize) -> Self {
        Self {
            ttl,
            max_entries,
            inner: Arc::new(Mutex::new(HashMap::with_capacity(64))),
        }
    }

    pub fn get(&self, key: &str) -> Option<V> {
        let now = Instant::now();
        let mut guard = self.inner.lock().ok()?;
        if let Some(entry) = guard.get(key) {
            if now <= entry.expires_at {
                return Some(entry.value.clone());
            }
            guard.remove(key);
        }
        None
    }

    pub fn insert(&self, key: String, value: V) {
        let now = Instant::now();
        let Ok(mut guard) = self.inner.lock() else {
            return;
        };
        if guard.len() >= self.max_entries {
            guard.retain(|_, v| now <= v.expires_at);
            if guard.len() >= self.max_entries
                && let Some(oldest_key) = guard
                    .iter()
                    .min_by_key(|(_, v)| v.expires_at)
                    .map(|(k, _)| k.clone())
            {
                guard.remove(&oldest_key);
            }
        }
        guard.insert(
            key,
            CacheEntry {
                value,
                expires_at: now + self.ttl,
            },
        );
    }

    pub fn invalidate(&self, key: &str) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.remove(key);
        }
    }
}

/// Immutable shared application state wrapped in `Arc<AppState>` (zero lock contention across `.await`).
#[derive(Clone)]
pub struct AppState {
    pub db: PgPool,
    pub http_client: reqwest::Client,
    pub config: Config,
    pub quote_cache: TtlCache<EnrichedQuoteResponse>,
    pub balance_cache: TtlCache<WalletBalancesResponse>,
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
            quote_cache: TtlCache::new(QUOTE_CACHE_TTL, MAX_CACHE_ENTRIES),
            balance_cache: TtlCache::new(BALANCE_CACHE_TTL, MAX_CACHE_ENTRIES),
            shutdown_token: CancellationToken::new(),
            task_tracker: TaskTracker::new(),
        })
    }
}

/// Builds a single pooled HTTP/2-capable `reqwest::Client` with keep-alive, TCP nodelay, compression, and tuned timeouts.
pub fn build_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(3))
        .timeout(Duration::from_secs(12))
        .pool_idle_timeout(Duration::from_secs(90))
        .pool_max_idle_per_host(32)
        .tcp_nodelay(true)
        .build()
        .map_err(|e| format!("failed to build HTTP client: {e}"))
}

#[cfg(test)]
pub fn build_test_http_client() -> reqwest::Client {
    reqwest::Client::builder()
        .no_proxy()
        .connect_timeout(Duration::from_secs(3))
        .timeout(Duration::from_secs(12))
        .tcp_nodelay(true)
        .build()
        .unwrap()
}
