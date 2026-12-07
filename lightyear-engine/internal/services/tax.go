package services

import (
	"fmt"

	"github.com/shopspring/decimal"
)

// CalculateTDS computes exactly 1% tax on a given crypto amount using fixed-point math.
func CalculateTDS(amountStr string) (string, string, error) {
	amount, err := decimal.NewFromString(amountStr)
	if err != nil {
		return "", "", fmt.Errorf("invalid amount for tax calculation: %w", err)
	}
	if amount.IsNegative() {
		return "", "", fmt.Errorf("amount cannot be negative")
	}

	tdsRate := decimal.RequireFromString("0.01")
	tdsAmount := amount.Mul(tdsRate).Truncate(0)
	netAmount := amount.Sub(tdsAmount)

	return tdsAmount.String(), netAmount.String(), nil
}
