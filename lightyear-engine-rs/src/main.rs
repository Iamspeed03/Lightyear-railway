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

use std::{process::ExitCode, sync::Arc, time::Duration};

use lightyear_engine_rs::{build_router, config::Config, repository, state::AppState};
use tokio::net::TcpListener;
use tracing_subscriber::{EnvFilter, fmt};

const SHUTDOWN_DRAIN_TIMEOUT: Duration = Duration::from_secs(15);

#[tokio::main]
async fn main() -> ExitCode {
    if dotenvy::dotenv().is_err() {
        eprintln!("Warning: No .env file found, relying on system environment variables.");
    }

    init_tracing();

    let config = match Config::from_env() {
        Ok(cfg) => cfg,
        Err(err) => {
            tracing::error!(error = %err, "Configuration error");
            return ExitCode::FAILURE;
        }
    };

    let pool = match repository::init_pool(&config.database_url).await {
        Ok(pool) => pool,
        Err(err) => {
            tracing::error!(error = %err, "Failed to initialize database");
            return ExitCode::FAILURE;
        }
    };

    let listen_addr = config.listen_addr.clone();
    let state = match AppState::new(pool, config) {
        Ok(s) => Arc::new(s),
        Err(err) => {
            tracing::error!(error = %err, "Failed to construct application state");
            return ExitCode::FAILURE;
        }
    };

    let listener = match TcpListener::bind(&listen_addr).await {
        Ok(l) => l,
        Err(err) => {
            tracing::error!(addr = %listen_addr, error = %err, "Failed to bind TCP listener");
            state.db.close().await;
            return ExitCode::FAILURE;
        }
    };

    tracing::info!(addr = %listen_addr, "Starting Lightyear Rust Engine");

    let app = build_router(Arc::clone(&state));
    let shutdown_state = Arc::clone(&state);

    let server_res = axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal(Arc::clone(&shutdown_state)))
        .await;

    if let Err(err) = server_res {
        tracing::error!(error = %err, "HTTP server exited with error");
    }

    // Drain active background confirmation pollers cleanly before closing PgPool.
    shutdown_state.shutdown_token.cancel();
    shutdown_state.task_tracker.close();
    if tokio::time::timeout(SHUTDOWN_DRAIN_TIMEOUT, shutdown_state.task_tracker.wait())
        .await
        .is_err()
    {
        tracing::warn!("Timed out waiting for background transaction pollers to finish");
    }

    shutdown_state.db.close().await;
    tracing::info!("Lightyear Rust Engine shut down cleanly");
    ExitCode::SUCCESS
}

fn init_tracing() {
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info"));
    fmt().with_env_filter(filter).with_target(false).init();
}

async fn shutdown_signal(state: Arc<AppState>) {
    let ctrl_c = async {
        if let Err(err) = tokio::signal::ctrl_c().await {
            tracing::error!(error = %err, "Failed to install Ctrl+C handler");
        }
    };

    #[cfg(unix)]
    let terminate = async {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut sig) => {
                sig.recv().await;
            }
            Err(err) => {
                tracing::error!(error = %err, "Failed to install SIGTERM handler");
            }
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        () = ctrl_c => {},
        () = terminate => {},
    }

    tracing::info!("Shutdown signal received, draining active requests...");
    state.shutdown_token.cancel();
}
