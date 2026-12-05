package services

import (
	"fmt"

	"github.com/shopspring/decimal"
)

// CalculateTDS computes exactly 1% tax on a given crypto amount using fixed-point math
// FIX: We now explicitly tell Go this returns THREE things: TDS amount, Net Amount, and an Error
func CalculateTDS(amountStr string) (string, string, error) {
	// 1. Convert the string amount into a high-precision decimal
	amount, err := decimal.NewFromString(amountStr)
	if err != nil {
		// FIX: Return two empty strings along with the error
		return "", "", fmt.Errorf("invalid amount for tax calculation: %v", err)
	}

	// 2. Define the exact 1% rate
	tdsRate := decimal.NewFromFloat(0.01)

	// 3. Multiply the amount by 0.01 and truncate any sub-decimal dust
	tdsAmount := amount.Mul(tdsRate).Truncate(0)

	// 4. Calculate the net amount the user will actually receive
	netAmount := amount.Sub(tdsAmount)

	return tdsAmount.String(), netAmount.String(), nil
}
