use std::time::Duration;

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
