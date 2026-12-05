package models

import "time"

type Transaction struct {
	ID          int       `json:"id"`
	UserID      int       `json:"user_id"`
	TxSignature string    `json:"tx_signature"`
	InputToken  string    `json:"input_token"`
	OutputToken string    `json:"output_token"`
	Amount      string    `json:"amount"`
	TDSDeducted string    `json:"tds_deducted"`
	Status      string    `json:"status"`
	CreatedAt   time.Time `json:"created_at"`
}
