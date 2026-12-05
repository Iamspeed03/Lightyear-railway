package models

import "time"

// User represents a user profile in Lightyear
type User struct {
	ID           int       `json:"id"`
	PrivyID      string    `json:"privy_id"`
	SolanaWallet string    `json:"solana_wallet"`
	PanNumber    string    `json:"pan_number,omitempty"`
	KYCVerified  bool      `json:"kyc_verified"`
	CreatedAt    time.Time `json:"created_at"`
}
