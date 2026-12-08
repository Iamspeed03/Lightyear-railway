use rust_decimal::Decimal;
use thiserror::Error;

pub const TDS_TAX_RATE_LABEL: &str = "1.00%";

#[derive(Debug, Error)]
pub enum TaxError {
    #[error("invalid amount for tax calculation: {0}")]
    InvalidAmount(String),

    #[error("amount cannot be negative")]
    NegativeAmount,

    #[error("arithmetic overflow during tax calculation")]
    Overflow,
}

/// Computes exact 1% TDS using `rust_decimal`, truncated toward zero to integer base units.
pub fn calculate_tds(amount_str: &str) -> Result<(String, String), TaxError> {
    let amount = Decimal::from_str_exact(amount_str.trim())
        .map_err(|e| TaxError::InvalidAmount(e.to_string()))?;

    if amount.is_sign_negative() {
        return Err(TaxError::NegativeAmount);
    }

    let tds_rate =
        Decimal::from_str_exact("0.01").map_err(|e| TaxError::InvalidAmount(e.to_string()))?;

    let tds_amount = amount
        .checked_mul(tds_rate)
        .ok_or(TaxError::Overflow)?
        .trunc();

    let net_amount = amount.checked_sub(tds_amount).ok_or(TaxError::Overflow)?;

    Ok((tds_amount.to_string(), net_amount.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_calculate_tds() {
        let (tds, net) = calculate_tds("5953582").unwrap();
        assert_eq!(tds, "59535");
        assert_eq!(net, "5894047");

        let (tds_zero, net_zero) = calculate_tds("99").unwrap();
        assert_eq!(tds_zero, "0");
        assert_eq!(net_zero, "99");

        let (tds_exact, net_exact) = calculate_tds("5000000").unwrap();
        assert_eq!(tds_exact, "50000");
        assert_eq!(net_exact, "4950000");

        assert!(matches!(
            calculate_tds("-10"),
            Err(TaxError::NegativeAmount)
        ));
        assert!(matches!(
            calculate_tds("not-a-number"),
            Err(TaxError::InvalidAmount(_))
        ));
    }
}
