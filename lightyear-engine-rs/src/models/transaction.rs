use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

/// Transaction record matching Go's `models.Transaction` (string-encoded `amount` and `tds_deducted`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Transaction {
    pub id: i32,
    pub user_id: i32,
    pub tx_signature: String,
    pub input_token: String,
    pub output_token: String,
    pub amount: String,
    pub tds_deducted: String,
    pub status: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
pub struct RecordTransactionRequest {
    #[serde(default)]
    pub tx_signature: String,
    #[serde(default)]
    pub user_wallet: String,
    #[serde(default)]
    pub input_token: String,
    #[serde(default)]
    pub output_token: String,
    #[serde(default)]
    pub amount: String,
    #[serde(default)]
    pub tds_deducted: String,
}
