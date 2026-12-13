use std::time::Duration;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{PgPool, Row, postgres::PgPoolOptions, postgres::PgRow};
use thiserror::Error;

use crate::models::{transaction::Transaction, user::User};

pub const DB_INIT_TIMEOUT: Duration = Duration::from_secs(15);
pub const DB_QUERY_TIMEOUT: Duration = Duration::from_secs(5);
const INIT_SQL: &str = include_str!("../../migrations/001_init.sql");

#[derive(Debug, Error)]
pub enum RepoError {
    #[error("record not found")]
    NotFound,

    #[error("duplicate record")]
    Duplicate,

    #[error("database error: {0}")]
    Database(String),
}

impl RepoError {
    fn from_sqlx(err: sqlx::Error) -> Self {
        match err {
            sqlx::Error::RowNotFound => Self::NotFound,
            sqlx::Error::Database(db_err) if db_err.code().as_deref() == Some("23505") => {
                Self::Duplicate
            }
            other => Self::Database(other.to_string()),
        }
    }
}

/// Initializes `sqlx::PgPool` and executes embedded `001_init.sql` inside a transaction.
pub async fn init_pool(database_url: &str) -> Result<PgPool, String> {
    let pool = PgPoolOptions::new()
        .max_connections(20)
        .min_connections(2)
        .acquire_timeout(Duration::from_secs(5))
        .idle_timeout(Duration::from_secs(300))
        .max_lifetime(Duration::from_secs(1800))
        .connect(database_url)
        .await
        .map_err(|e| format!("unable to connect to database: {e}"))?;

    let init_res = tokio::time::timeout(DB_INIT_TIMEOUT, async {
        sqlx::query("SELECT 1")
            .execute(&pool)
            .await
            .map_err(|e| format!("database is not responding: {e}"))?;

        let mut tx = pool
            .begin()
            .await
            .map_err(|e| format!("failed to begin migration: {e}"))?;

        sqlx::raw_sql(INIT_SQL)
            .execute(&mut *tx)
            .await
            .map_err(|e| format!("migration failed: {e}"))?;

        tx.commit()
            .await
            .map_err(|e| format!("migration commit failed: {e}"))?;

        Ok::<(), String>(())
    })
    .await;

    match init_res {
        Ok(Ok(())) => {
            tracing::info!("Successfully connected to PostgreSQL and initialized schema");
            Ok(pool)
        }
        Ok(Err(err)) => {
            pool.close().await;
            Err(err)
        }
        Err(_) => {
            pool.close().await;
            Err("database initialization timed out".to_string())
        }
    }
}

/// Wraps any `sqlx` query future with the standard 5-second per-query timeout.
pub async fn with_db_timeout<T, F>(fut: F) -> Result<T, RepoError>
where
    F: std::future::Future<Output = Result<T, sqlx::Error>>,
{
    match tokio::time::timeout(DB_QUERY_TIMEOUT, fut).await {
        Ok(Ok(val)) => Ok(val),
        Ok(Err(err)) => Err(RepoError::from_sqlx(err)),
        Err(_) => Err(RepoError::Database("database query timed out".to_string())),
    }
}

fn row_to_user(row: &PgRow) -> Result<User, sqlx::Error> {
    Ok(User {
        id: row.try_get("id")?,
        privy_id: row.try_get("privy_id")?,
        solana_wallet: row.try_get("solana_wallet")?,
        pan_number: row.try_get("pan_number")?,
        kyc_verified: row.try_get("kyc_verified")?,
        created_at: row.try_get("created_at")?,
    })
}

/// Creates a user on first wallet connection or updates their wallet on subsequent connections.
pub async fn create_user(
    pool: &PgPool,
    privy_id: &str,
    solana_wallet: &str,
    kyc_verified: bool,
) -> Result<User, RepoError> {
    let row = with_db_timeout(
        sqlx::query(
            r#"
            INSERT INTO users (privy_id, solana_wallet, kyc_verified)
            VALUES ($1, $2, $3)
            ON CONFLICT (privy_id)
            DO UPDATE SET solana_wallet = EXCLUDED.solana_wallet
            RETURNING
                id,
                privy_id,
                COALESCE(solana_wallet, '') AS solana_wallet,
                COALESCE(pan_number, '') AS pan_number,
                COALESCE(kyc_verified, false) AS kyc_verified,
                created_at
            "#,
        )
        .bind(privy_id)
        .bind(solana_wallet)
        .bind(kyc_verified)
        .fetch_one(pool),
    )
    .await?;

    row_to_user(&row).map_err(RepoError::from_sqlx)
}

pub async fn get_user_by_privy_id(pool: &PgPool, privy_id: &str) -> Result<User, RepoError> {
    let row = with_db_timeout(
        sqlx::query(
            r#"
            SELECT
                id,
                privy_id,
                COALESCE(solana_wallet, '') AS solana_wallet,
                COALESCE(pan_number, '') AS pan_number,
                COALESCE(kyc_verified, false) AS kyc_verified,
                created_at
            FROM users
            WHERE privy_id = $1
            LIMIT 1
            "#,
        )
        .bind(privy_id)
        .fetch_one(pool),
    )
    .await?;

    row_to_user(&row).map_err(RepoError::from_sqlx)
}

pub async fn get_user_by_wallet(pool: &PgPool, wallet_address: &str) -> Result<User, RepoError> {
    let row = with_db_timeout(
        sqlx::query(
            r#"
            SELECT
                id,
                privy_id,
                COALESCE(solana_wallet, '') AS solana_wallet,
                COALESCE(pan_number, '') AS pan_number,
                COALESCE(kyc_verified, false) AS kyc_verified,
                created_at
            FROM users
            WHERE solana_wallet = $1
            LIMIT 1
            "#,
        )
        .bind(wallet_address)
        .fetch_one(pool),
    )
    .await?;

    row_to_user(&row).map_err(RepoError::from_sqlx)
}

pub async fn submit_kyc(pool: &PgPool, privy_id: &str, pan_number: &str) -> Result<(), RepoError> {
    let res = with_db_timeout(
        sqlx::query("UPDATE users SET pan_number = $1 WHERE privy_id = $2")
            .bind(pan_number)
            .bind(privy_id)
            .execute(pool),
    )
    .await?;

    if res.rows_affected() == 0 {
        return Err(RepoError::NotFound);
    }
    Ok(())
}

pub async fn update_user_kyc(
    pool: &PgPool,
    privy_id: &str,
    pan_number: &str,
) -> Result<(), RepoError> {
    let res = with_db_timeout(
        sqlx::query("UPDATE users SET pan_number = $1, kyc_verified = true WHERE privy_id = $2")
            .bind(pan_number)
            .bind(privy_id)
            .execute(pool),
    )
    .await?;

    if res.rows_affected() == 0 {
        return Err(RepoError::NotFound);
    }
    Ok(())
}

fn row_to_transaction(row: &PgRow) -> Result<Transaction, sqlx::Error> {
    Ok(Transaction {
        id: row.try_get("id")?,
        user_id: row.try_get("user_id")?,
        tx_signature: row.try_get("tx_signature")?,
        input_token: row.try_get("input_token")?,
        output_token: row.try_get("output_token")?,
        amount: row.try_get("amount")?,
        out_amount: row.try_get("out_amount")?,
        route_summary: row.try_get("route_summary")?,
        tds_deducted: row.try_get("tds_deducted")?,
        status: row.try_get("status")?,
        created_at: row.try_get("created_at")?,
    })
}

/// Inserts or idempotently updates a swap receipt by `tx_signature`.
pub async fn create_transaction(
    pool: &PgPool,
    user_id: i32,
    tx_signature: &str,
    input_token: &str,
    output_token: &str,
    amount: &str,
    out_amount: Option<&str>,
    route_summary: Option<&str>,
    tds_deducted: &str,
) -> Result<Transaction, RepoError> {
    let row = with_db_timeout(
        sqlx::query(
            r#"
            INSERT INTO transactions
                (user_id, tx_signature, input_token, output_token, amount, out_amount, route_summary, tds_deducted, status)
            VALUES ($1, $2, $3, $4, $5::numeric, $6::numeric, $7, $8::numeric, 'PENDING')
            ON CONFLICT (tx_signature)
            DO UPDATE SET
                out_amount = COALESCE(EXCLUDED.out_amount, transactions.out_amount),
                route_summary = COALESCE(EXCLUDED.route_summary, transactions.route_summary),
                status = CASE
                    WHEN transactions.status = 'SUCCESS' THEN 'SUCCESS'
                    ELSE transactions.status
                END
            RETURNING
                id,
                COALESCE(user_id, 0) AS user_id,
                tx_signature,
                input_token,
                output_token,
                amount::text AS amount,
                out_amount::text AS out_amount,
                route_summary,
                tds_deducted::text AS tds_deducted,
                COALESCE(status, 'PENDING') AS status,
                created_at
            "#,
        )
        .bind(user_id)
        .bind(tx_signature)
        .bind(input_token)
        .bind(output_token)
        .bind(amount)
        .bind(out_amount)
        .bind(route_summary)
        .bind(tds_deducted)
        .fetch_one(pool),
    )
    .await?;

    row_to_transaction(&row).map_err(RepoError::from_sqlx)
}
pub async fn update_transaction_status(
    pool: &PgPool,
    tx_signature: &str,
    status: &str,
) -> Result<(), RepoError> {
    with_db_timeout(
        sqlx::query("UPDATE transactions SET status = $1 WHERE tx_signature = $2")
            .bind(status)
            .bind(tx_signature)
            .execute(pool),
    )
    .await?;
    Ok(())
}

pub async fn get_transactions_by_user_id(
    pool: &PgPool,
    user_id: i32,
) -> Result<Vec<Transaction>, RepoError> {
    let rows = with_db_timeout(
        sqlx::query(
            r#"
            SELECT
                id,
                COALESCE(user_id, 0) AS user_id,
                tx_signature,
                input_token,
                output_token,
                amount::text AS amount,
                out_amount::text AS out_amount,
                route_summary,
                tds_deducted::text AS tds_deducted,
                COALESCE(status, 'PENDING') AS status,
                created_at
            FROM transactions
            WHERE user_id = $1
            ORDER BY created_at DESC
            LIMIT 50
            "#,
        )
        .bind(user_id)
        .fetch_all(pool),
    )
    .await?;

    rows.iter()
        .map(row_to_transaction)
        .collect::<Result<Vec<_>, _>>()
        .map_err(RepoError::from_sqlx)
}

pub async fn get_transaction_by_id_for_wallet(
    pool: &PgPool,
    tx_id: i32,
    wallet_address: &str,
) -> Result<Transaction, RepoError> {
    let row = with_db_timeout(
        sqlx::query(
            r#"
            SELECT
                t.id,
                COALESCE(t.user_id, 0) AS user_id,
                t.tx_signature,
                t.input_token,
                t.output_token,
                t.amount::text AS amount,
                t.out_amount::text AS out_amount,
                t.route_summary,
                t.tds_deducted::text AS tds_deducted,
                COALESCE(t.status, 'PENDING') AS status,
                t.created_at
            FROM transactions t
            INNER JOIN users u ON u.id = t.user_id
            WHERE t.id = $1 AND u.solana_wallet = $2
            LIMIT 1
            "#,
        )
        .bind(tx_id)
        .bind(wallet_address)
        .fetch_one(pool),
    )
    .await?;

    row_to_transaction(&row).map_err(RepoError::from_sqlx)
}

pub async fn get_transactions_by_wallet(
    pool: &PgPool,
    wallet_address: &str,
) -> Result<Vec<Transaction>, RepoError> {
    let rows = with_db_timeout(
        sqlx::query(
            r#"
            SELECT
                t.id,
                COALESCE(t.user_id, 0) AS user_id,
                t.tx_signature,
                t.input_token,
                t.output_token,
                t.amount::text AS amount,
                t.out_amount::text AS out_amount,
                t.route_summary,
                t.tds_deducted::text AS tds_deducted,
                COALESCE(t.status, 'PENDING') AS status,
                t.created_at
            FROM transactions t
            INNER JOIN users u ON u.id = t.user_id
            WHERE u.solana_wallet = $1
            ORDER BY t.created_at DESC
            LIMIT 200
            "#,
        )
        .bind(wallet_address)
        .fetch_all(pool),
    )
    .await?;

    rows.iter()
        .map(row_to_transaction)
        .collect::<Result<Vec<_>, _>>()
        .map_err(RepoError::from_sqlx)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchlistItem {
    pub mint: String,
    pub created_at: DateTime<Utc>,
}

pub async fn get_watchlist(pool: &PgPool, wallet: &str) -> Result<Vec<WatchlistItem>, RepoError> {
    let rows = with_db_timeout(
        sqlx::query(
            "SELECT mint, created_at FROM watchlists WHERE user_wallet = $1 ORDER BY created_at DESC LIMIT 100",
        )
        .bind(wallet)
        .fetch_all(pool),
    )
    .await?;

    rows.iter()
        .map(|r| {
            Ok(WatchlistItem {
                mint: r.try_get("mint")?,
                created_at: r.try_get("created_at")?,
            })
        })
        .collect::<Result<Vec<_>, sqlx::Error>>()
        .map_err(RepoError::from_sqlx)
}

pub async fn add_watchlist(pool: &PgPool, wallet: &str, mint: &str) -> Result<(), RepoError> {
    with_db_timeout(
        sqlx::query(
            "INSERT INTO watchlists (user_wallet, mint) VALUES ($1, $2) ON CONFLICT (user_wallet, mint) DO NOTHING",
        )
        .bind(wallet)
        .bind(mint)
        .execute(pool),
    )
    .await?;
    Ok(())
}

pub async fn remove_watchlist(pool: &PgPool, wallet: &str, mint: &str) -> Result<(), RepoError> {
    with_db_timeout(
        sqlx::query("DELETE FROM watchlists WHERE user_wallet = $1 AND mint = $2")
            .bind(wallet)
            .bind(mint)
            .execute(pool),
    )
    .await?;
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TradingPreset {
    pub preset_slot: i16,
    pub slippage_bps: i32,
    pub max_priority_lamports: i64,
    pub quick_amounts: Vec<f64>,
    pub mev_guard: bool,
    pub updated_at: DateTime<Utc>,
}

pub fn default_presets() -> Vec<TradingPreset> {
    let now = Utc::now();
    vec![
        TradingPreset {
            preset_slot: 1,
            slippage_bps: 50,
            max_priority_lamports: 1_000_000,
            quick_amounts: vec![0.05, 0.1, 0.25, 0.5],
            mev_guard: true,
            updated_at: now,
        },
        TradingPreset {
            preset_slot: 2,
            slippage_bps: 100,
            max_priority_lamports: 2_000_000,
            quick_amounts: vec![0.1, 0.5, 1.0, 2.0],
            mev_guard: true,
            updated_at: now,
        },
        TradingPreset {
            preset_slot: 3,
            slippage_bps: 300,
            max_priority_lamports: 5_000_000,
            quick_amounts: vec![0.25, 1.0, 2.5, 5.0],
            mev_guard: true,
            updated_at: now,
        },
    ]
}

pub async fn get_presets(pool: &PgPool, wallet: &str) -> Result<Vec<TradingPreset>, RepoError> {
    let rows = with_db_timeout(
        sqlx::query(
            r#"
            SELECT preset_slot, slippage_bps, max_priority_lamports, quick_amounts_json, mev_guard, updated_at
            FROM trading_presets
            WHERE user_wallet = $1
            ORDER BY preset_slot ASC
            "#,
        )
        .bind(wallet)
        .fetch_all(pool),
    )
    .await?;

    let mut presets = default_presets();
    for r in rows {
        let slot: i16 = r.try_get("preset_slot").map_err(RepoError::from_sqlx)?;
        let slippage_bps: i32 = r.try_get("slippage_bps").map_err(RepoError::from_sqlx)?;
        let max_priority_lamports: i64 = r
            .try_get("max_priority_lamports")
            .map_err(RepoError::from_sqlx)?;
        let json_str: String = r
            .try_get("quick_amounts_json")
            .map_err(RepoError::from_sqlx)?;
        let mev_guard: bool = r.try_get("mev_guard").map_err(RepoError::from_sqlx)?;
        let updated_at: DateTime<Utc> = r.try_get("updated_at").map_err(RepoError::from_sqlx)?;

        let quick_amounts: Vec<f64> = serde_json::from_str(&json_str).unwrap_or_default();
        if let Some(target) = presets.iter_mut().find(|p| p.preset_slot == slot) {
            target.slippage_bps = slippage_bps;
            target.max_priority_lamports = max_priority_lamports;
            if !quick_amounts.is_empty() {
                target.quick_amounts = quick_amounts;
            }
            target.mev_guard = mev_guard;
            target.updated_at = updated_at;
        }
    }

    Ok(presets)
}

pub async fn upsert_preset(
    pool: &PgPool,
    wallet: &str,
    slot: i16,
    slippage_bps: i32,
    max_priority_lamports: i64,
    quick_amounts: &[f64],
    mev_guard: bool,
) -> Result<TradingPreset, RepoError> {
    let quick_json =
        serde_json::to_string(quick_amounts).unwrap_or_else(|_| "[0.05,0.1,0.25,0.5]".to_string());
    let r = with_db_timeout(
        sqlx::query(
            r#"
            INSERT INTO trading_presets
                (user_wallet, preset_slot, slippage_bps, max_priority_lamports, quick_amounts_json, mev_guard, updated_at)
            VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP)
            ON CONFLICT (user_wallet, preset_slot)
            DO UPDATE SET
                slippage_bps = EXCLUDED.slippage_bps,
                max_priority_lamports = EXCLUDED.max_priority_lamports,
                quick_amounts_json = EXCLUDED.quick_amounts_json,
                mev_guard = EXCLUDED.mev_guard,
                updated_at = CURRENT_TIMESTAMP
            RETURNING preset_slot, slippage_bps, max_priority_lamports, quick_amounts_json, mev_guard, updated_at
            "#,
        )
        .bind(wallet)
        .bind(slot)
        .bind(slippage_bps)
        .bind(max_priority_lamports)
        .bind(&quick_json)
        .bind(mev_guard)
        .fetch_one(pool),
    )
    .await?;

    let ret_json: String = r
        .try_get("quick_amounts_json")
        .map_err(RepoError::from_sqlx)?;
    Ok(TradingPreset {
        preset_slot: r.try_get("preset_slot").map_err(RepoError::from_sqlx)?,
        slippage_bps: r.try_get("slippage_bps").map_err(RepoError::from_sqlx)?,
        max_priority_lamports: r
            .try_get("max_priority_lamports")
            .map_err(RepoError::from_sqlx)?,
        quick_amounts: serde_json::from_str(&ret_json).unwrap_or_else(|_| quick_amounts.to_vec()),
        mev_guard: r.try_get("mev_guard").map_err(RepoError::from_sqlx)?,
        updated_at: r.try_get("updated_at").map_err(RepoError::from_sqlx)?,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LimitOrder {
    pub id: String,
    pub user_wallet: String,
    pub side: String,
    pub input_mint: String,
    pub output_mint: String,
    pub input_amount: String,
    pub target_price_usd: f64,
    pub slippage_bps: i32,
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tx_signature: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

fn row_to_limit_order(row: &PgRow) -> Result<LimitOrder, sqlx::Error> {
    Ok(LimitOrder {
        id: row.try_get("id")?,
        user_wallet: row.try_get("user_wallet")?,
        side: row.try_get("side")?,
        input_mint: row.try_get("input_mint")?,
        output_mint: row.try_get("output_mint")?,
        input_amount: row.try_get("input_amount")?,
        target_price_usd: row.try_get("target_price_usd")?,
        slippage_bps: row.try_get("slippage_bps")?,
        status: row.try_get("status")?,
        tx_signature: row.try_get("tx_signature")?,
        created_at: row.try_get("created_at")?,
        updated_at: row.try_get("updated_at")?,
    })
}

pub async fn list_limit_orders(
    pool: &PgPool,
    wallet: &str,
    mint_filter: Option<&str>,
) -> Result<Vec<LimitOrder>, RepoError> {
    let rows = match mint_filter {
        Some(m) => {
            with_db_timeout(
                sqlx::query(
                    r#"
                    SELECT id, user_wallet, side, input_mint, output_mint, input_amount, target_price_usd, slippage_bps, status, tx_signature, created_at, updated_at
                    FROM limit_orders
                    WHERE user_wallet = $1 AND (input_mint = $2 OR output_mint = $2)
                    ORDER BY created_at DESC
                    LIMIT 100
                    "#,
                )
                .bind(wallet)
                .bind(m)
                .fetch_all(pool),
            )
            .await?
        }
        None => {
            with_db_timeout(
                sqlx::query(
                    r#"
                    SELECT id, user_wallet, side, input_mint, output_mint, input_amount, target_price_usd, slippage_bps, status, tx_signature, created_at, updated_at
                    FROM limit_orders
                    WHERE user_wallet = $1
                    ORDER BY created_at DESC
                    LIMIT 100
                    "#,
                )
                .bind(wallet)
                .fetch_all(pool),
            )
            .await?
        }
    };

    rows.iter()
        .map(row_to_limit_order)
        .collect::<Result<Vec<_>, _>>()
        .map_err(RepoError::from_sqlx)
}

pub async fn create_limit_order(
    pool: &PgPool,
    id: &str,
    wallet: &str,
    side: &str,
    input_mint: &str,
    output_mint: &str,
    input_amount: &str,
    target_price_usd: f64,
    slippage_bps: i32,
) -> Result<LimitOrder, RepoError> {
    let row = with_db_timeout(
        sqlx::query(
            r#"
            INSERT INTO limit_orders
                (id, user_wallet, side, input_mint, output_mint, input_amount, target_price_usd, slippage_bps, status)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'open')
            RETURNING id, user_wallet, side, input_mint, output_mint, input_amount, target_price_usd, slippage_bps, status, tx_signature, created_at, updated_at
            "#,
        )
        .bind(id)
        .bind(wallet)
        .bind(side)
        .bind(input_mint)
        .bind(output_mint)
        .bind(input_amount)
        .bind(target_price_usd)
        .bind(slippage_bps)
        .fetch_one(pool),
    )
    .await?;

    row_to_limit_order(&row).map_err(RepoError::from_sqlx)
}

pub async fn mark_orders_triggered(pool: &PgPool, order_ids: &[String]) -> Result<(), RepoError> {
    for id in order_ids {
        let _ = with_db_timeout(
            sqlx::query(
                "UPDATE limit_orders SET status = 'triggered', updated_at = CURRENT_TIMESTAMP WHERE id = $1 AND status = 'open'",
            )
            .bind(id)
            .execute(pool),
        )
        .await;
    }
    Ok(())
}

pub async fn update_limit_order_status(
    pool: &PgPool,
    id: &str,
    wallet: &str,
    next_status: &str,
    tx_signature: Option<&str>,
) -> Result<LimitOrder, RepoError> {
    let row = with_db_timeout(
        sqlx::query(
            r#"
            UPDATE limit_orders
            SET status = $3,
                tx_signature = COALESCE($4, tx_signature),
                updated_at = CURRENT_TIMESTAMP
            WHERE id = $1 AND user_wallet = $2
            RETURNING id, user_wallet, side, input_mint, output_mint, input_amount, target_price_usd, slippage_bps, status, tx_signature, created_at, updated_at
            "#,
        )
        .bind(id)
        .bind(wallet)
        .bind(next_status)
        .bind(tx_signature)
        .fetch_one(pool),
    )
    .await?;

    row_to_limit_order(&row).map_err(RepoError::from_sqlx)
}

pub async fn cancel_limit_order(
    pool: &PgPool,
    id: &str,
    wallet: &str,
) -> Result<(), RepoError> {
    let res = with_db_timeout(
        sqlx::query(
            "UPDATE limit_orders SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = $1 AND user_wallet = $2",
        )
        .bind(id)
        .bind(wallet)
        .execute(pool),
    )
    .await?;

    if res.rows_affected() == 0 {
        return Err(RepoError::NotFound);
    }
    Ok(())
}

pub async fn get_recent_transactions_for_token(
    pool: &PgPool,
    symbol_or_mint: &str,
) -> Result<Vec<Transaction>, RepoError> {
    let rows = with_db_timeout(
        sqlx::query(
            r#"
            SELECT
                id,
                COALESCE(user_id, 0) AS user_id,
                tx_signature,
                input_token,
                output_token,
                amount::text AS amount,
                out_amount::text AS out_amount,
                route_summary,
                tds_deducted::text AS tds_deducted,
                COALESCE(status, 'PENDING') AS status,
                created_at
            FROM transactions
            WHERE status != 'FAILED'
              AND (UPPER(input_token) = UPPER($1) OR UPPER(output_token) = UPPER($1))
            ORDER BY created_at DESC
            LIMIT 20
            "#,
        )
        .bind(symbol_or_mint)
        .fetch_all(pool),
    )
    .await?;

    rows.iter()
        .map(row_to_transaction)
        .collect::<Result<Vec<_>, _>>()
        .map_err(RepoError::from_sqlx)
}
