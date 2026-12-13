use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

/// Matches the JSON returned by Jupiter Swap v1 `/quote` and forwarded in `route_data`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct QuoteResponse {
    pub input_mint: String,
    pub in_amount: String,
    pub output_mint: String,
    pub out_amount: String,
    #[serde(default)]
    pub other_amount_threshold: String,
    pub swap_mode: String,
    #[serde(default)]
    pub slippage_bps: i32,
    #[serde(default)]
    pub price_impact_pct: String,
    #[serde(default)]
    pub route_plan: Vec<RoutePlan>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RoutePlan {
    pub swap_info: SwapInfo,
    pub percent: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SwapInfo {
    pub amm_key: String,
    #[serde(default)]
    pub label: String,
    pub input_mint: String,
    pub output_mint: String,
    pub in_amount: String,
    pub out_amount: String,
    #[serde(default)]
    pub fee_amount: String,
    #[serde(default)]
    pub fee_mint: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ComplianceInfo {
    pub gross_output: String,
    pub tds_deducted: String,
    pub net_output: String,
    pub tax_rate: &'static str,
}

#[derive(Debug, Clone, Serialize)]
pub struct EnrichedQuoteResponse {
    pub route_data: QuoteResponse,
    pub compliance: ComplianceInfo,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSwapRequest {
    #[serde(default)]
    pub user_public_key: String,
    #[serde(default)]
    pub quote_response: Option<Map<String, Value>>,
}
