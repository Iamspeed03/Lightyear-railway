package services

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"
)

const heliusTimeout = 10 * time.Second

var (
	heliusHTTPClient   = &http.Client{Timeout: heliusTimeout}
	ErrTxFailedOnChain = errors.New("transaction failed on chain")
)

func resolveSolanaRPCURL() (string, error) {
	if apiKey := strings.TrimSpace(os.Getenv("HELIUS_API_KEY")); apiKey != "" {
		return fmt.Sprintf("https://mainnet.helius-rpc.com/?api-key=%s", url.QueryEscape(apiKey)), nil
	}
	if rpcURL := strings.TrimSpace(os.Getenv("SOLANA_RPC_URL")); rpcURL != "" {
		return rpcURL, nil
	}
	return "", fmt.Errorf("HELIUS_API_KEY is not configured")
}

func sanitizeRPCErr(err error) error {
	var urlErr *url.Error
	if errors.As(err, &urlErr) {
		return fmt.Errorf("helius RPC request failed (%s): %w", urlErr.Op, urlErr.Err)
	}
	return err
}

func GetSignatureStatus(ctx context.Context, signature string) (bool, error) {
	rpcURL, err := resolveSolanaRPCURL()
	if err != nil {
		return false, err
	}

	if ctx == nil {
		ctx = context.Background()
	}
	reqCtx, cancel := context.WithTimeout(ctx, heliusTimeout)
	defer cancel()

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

	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, rpcURL, bytes.NewReader(jsonData))
	if err != nil {
		return false, sanitizeRPCErr(err)
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := heliusHTTPClient.Do(req)
	if err != nil {
		return false, sanitizeRPCErr(err)
	}
	defer resp.Body.Close()

	bodyBytes, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return false, fmt.Errorf("failed to read helius response: %w", err)
	}

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return false, fmt.Errorf("helius returned HTTP %d", resp.StatusCode)
	}

	var result struct {
		Result struct {
			Value []*struct {
				ConfirmationStatus string      `json:"confirmationStatus"`
				Err                interface{} `json:"err"`
			} `json:"value"`
		} `json:"result"`
		Error *struct {
			Code    int    `json:"code"`
			Message string `json:"message"`
		} `json:"error"`
	}

	if err := json.Unmarshal(bodyBytes, &result); err != nil {
		return false, err
	}
	if result.Error != nil {
		return false, fmt.Errorf("helius RPC error %d: %s", result.Error.Code, result.Error.Message)
	}

	if len(result.Result.Value) == 0 || result.Result.Value[0] == nil || result.Result.Value[0].ConfirmationStatus == "" {
		return false, nil
	}

	if result.Result.Value[0].Err != nil {
		return false, ErrTxFailedOnChain
	}

	status := result.Result.Value[0].ConfirmationStatus
	return status == "confirmed" || status == "finalized", nil
}
