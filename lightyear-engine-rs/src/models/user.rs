use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

/// User profile matching Go's `models.User` JSON contract (`pan_number` omitted when empty).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct User {
    pub id: i32,
    pub privy_id: String,
    pub solana_wallet: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub pan_number: String,
    pub kyc_verified: bool,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
pub struct CreateUserRequest {
    #[serde(default)]
    pub privy_id: String,
    #[serde(default)]
    pub solana_wallet: String,
    #[serde(default)]
    pub kyc_verified: bool,
}

#[derive(Debug, Deserialize)]
pub struct KycRequest {
    #[serde(default)]
    pub privy_id: String,
    #[serde(default)]
    pub pan_number: String,
}

/// Validates Indian PAN format (`^[A-Z]{5}[0-9]{4}[A-Z]{1}$`) on already-uppercased trimmed input.
pub fn is_valid_pan(pan: &str) -> bool {
    let bytes = pan.as_bytes();
    bytes.len() == 10
        && bytes[0..5].iter().all(u8::is_ascii_uppercase)
        && bytes[5..9].iter().all(u8::is_ascii_digit)
        && bytes[9].is_ascii_uppercase()
}
