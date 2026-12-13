use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

/// Transaction record stored in PostgreSQL with string-encoded numeric amounts.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Transaction {
    pub id: i32,
    pub user_id: i32,
    pub tx_signature: String,
    pub input_token: String,
    pub output_token: String,
    pub amount: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub out_amount: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub route_summary: Option<String>,
    pub tds_deducted: String,
    pub status: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
pub struct RecordTransactionRequest {
    #[serde(default, alias = "signature")]
    pub tx_signature: String,
    #[serde(default, alias = "wallet")]
    pub user_wallet: String,
    #[serde(default, alias = "inputMint")]
    pub input_token: String,
    #[serde(default, alias = "outputMint")]
    pub output_token: String,
    #[serde(default, alias = "inAmount")]
    pub amount: String,
    #[serde(default, alias = "outAmount")]
    pub out_amount: Option<String>,
    #[serde(default, alias = "routeSummary")]
    pub route_summary: Option<String>,
    #[serde(default, alias = "tdsAmount")]
    pub tds_deducted: String,
}
