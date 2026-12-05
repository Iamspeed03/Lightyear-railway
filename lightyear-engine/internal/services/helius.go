package services

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
)

func GetSignatureStatus(ctx context.Context, signature string) (bool, error) {
	apiKey := os.Getenv("HELIUS_API_KEY")
	if apiKey == "" {
		return false, fmt.Errorf("HELIUS_API_KEY is not configured")
	}

	heliusURL := fmt.Sprintf(
		"https://mainnet.helius-rpc.com/?api-key=%s",
		apiKey,
	)

	payload := map[string]interface{}{
		"jsonrpc": "2.0",
		"id":      1,
		"method":  "getSignatureStatuses",
		"params":  []interface{}{[]string{signature}},
	}

	jsonData, err := json.Marshal(payload)
	if err != nil {
		return false, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, heliusURL, bytes.NewReader(jsonData))
	if err != nil {
		return false, err
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return false, err
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return false, fmt.Errorf("helius returned HTTP %d", resp.StatusCode)
	}

	var result struct {
		Result struct {
			Value []struct {
				ConfirmationStatus string      `json:"confirmationStatus"`
				Err                interface{} `json:"err"`
			} `json:"value"`
		} `json:"result"`
		Error interface{} `json:"error"`
	}

	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return false, err
	}
	if result.Error != nil {
		return false, fmt.Errorf("helius RPC returned an error")
	}

	if len(result.Result.Value) == 0 || result.Result.Value[0].ConfirmationStatus == "" {
		return false, nil
	}

	if result.Result.Value[0].Err != nil {
		return false, fmt.Errorf("transaction failed on chain")
	}

	status := result.Result.Value[0].ConfirmationStatus
	return status == "confirmed" || status == "finalized", nil
}
