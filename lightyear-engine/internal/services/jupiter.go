package services

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/Iamspeed03/engine/internal/models"
)

const (
	defaultJupiterBaseURL = "https://lite-api.jup.ag/swap/v1"
	jupiterTimeout        = 15 * time.Second
	maxUpstreamBodyBytes  = 4 << 20
)

var jupiterHTTPClient = &http.Client{
	Timeout: jupiterTimeout,
}

// UpstreamError captures non-200 HTTP responses from external APIs.
type UpstreamError struct {
	Service    string
	StatusCode int
	Body       string
}

func (e *UpstreamError) Error() string {
	return fmt.Sprintf("%s returned HTTP %d: %s", e.Service, e.StatusCode, strings.TrimSpace(e.Body))
}

func jupiterBaseURL() string {
	base := strings.TrimSpace(os.Getenv("JUPITER_API_URL"))
	if base == "" {
		base = defaultJupiterBaseURL
	}
	return strings.TrimRight(base, "/")
}

func applyJupiterHeaders(req *http.Request) {
	if apiKey := strings.TrimSpace(os.Getenv("JUPITER_API_KEY")); apiKey != "" {
		req.Header.Set("x-api-key", apiKey)
	}
}

// GetQuote calls the Jupiter Swap v1 API to find the best swap route between two tokens.
func GetQuote(ctx context.Context, inputMint, outputMint, amount string) (*models.QuoteResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	reqCtx, cancel := context.WithTimeout(ctx, jupiterTimeout)
	defer cancel()

	reqURL, err := url.Parse(jupiterBaseURL() + "/quote")
	if err != nil {
		return nil, fmt.Errorf("invalid jupiter quote URL: %w", err)
	}

	q := reqURL.Query()
	q.Set("inputMint", inputMint)
	q.Set("outputMint", outputMint)
	q.Set("amount", amount)
	q.Set("slippageBps", "50")
	reqURL.RawQuery = q.Encode()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, reqURL.String(), nil)
	if err != nil {
		return nil, fmt.Errorf("failed to build jupiter quote request: %w", err)
	}
	req.Header.Set("Accept", "application/json")
	applyJupiterHeaders(req)

	resp, err := jupiterHTTPClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("failed to call jupiter quote API: %w", err)
	}
	defer resp.Body.Close()

	bodyBytes, err := io.ReadAll(io.LimitReader(resp.Body, maxUpstreamBodyBytes))
	if err != nil {
		return nil, fmt.Errorf("failed to read jupiter quote response: %w", err)
	}

	if resp.StatusCode != http.StatusOK {
		return nil, &UpstreamError{
			Service:    "jupiter quote API",
			StatusCode: resp.StatusCode,
			Body:       string(bodyBytes),
		}
	}

	var quote models.QuoteResponse
	if err := json.Unmarshal(bodyBytes, &quote); err != nil {
		return nil, fmt.Errorf("failed to decode jupiter quote response: %w", err)
	}

	return &quote, nil
}

// BuildSwapTransaction forwards the quote to Jupiter Swap v1 /swap and returns the raw JSON payload.
func BuildSwapTransaction(ctx context.Context, userWallet string, quoteResponse map[string]interface{}) ([]byte, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	reqCtx, cancel := context.WithTimeout(ctx, jupiterTimeout)
	defer cancel()

	payload := map[string]interface{}{
		"quoteResponse":    quoteResponse,
		"userPublicKey":    userWallet,
		"wrapAndUnwrapSol": true,
	}

	jsonData, err := json.Marshal(payload)
	if err != nil {
		return nil, fmt.Errorf("failed to marshal jupiter swap payload: %w", err)
	}

	req, err := http.NewRequestWithContext(reqCtx, http.MethodPost, jupiterBaseURL()+"/swap", bytes.NewReader(jsonData))
	if err != nil {
		return nil, fmt.Errorf("failed to build jupiter swap request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	applyJupiterHeaders(req)

	resp, err := jupiterHTTPClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("failed to reach jupiter swap API: %w", err)
	}
	defer resp.Body.Close()

	bodyBytes, err := io.ReadAll(io.LimitReader(resp.Body, maxUpstreamBodyBytes))
	if err != nil {
		return nil, fmt.Errorf("failed to read jupiter swap response: %w", err)
	}

	if resp.StatusCode != http.StatusOK {
		return nil, &UpstreamError{
			Service:    "jupiter swap API",
			StatusCode: resp.StatusCode,
			Body:       string(bodyBytes),
		}
	}

	return bodyBytes, nil
}

// GetSwapTransaction sends the chosen quote to Jupiter to build the executable transaction.
func GetSwapTransaction(ctx context.Context, userWallet string, quote *models.QuoteResponse) (*models.SwapResponse, error) {
	if quote == nil {
		return nil, fmt.Errorf("quote is required")
	}
	quoteBytes, err := json.Marshal(quote)
	if err != nil {
		return nil, fmt.Errorf("failed to marshal quote: %w", err)
	}
	var quoteMap map[string]interface{}
	if err := json.Unmarshal(quoteBytes, &quoteMap); err != nil {
		return nil, fmt.Errorf("failed to convert quote: %w", err)
	}

	bodyBytes, err := BuildSwapTransaction(ctx, userWallet, quoteMap)
	if err != nil {
		return nil, err
	}

	var swapResp models.SwapResponse
	if err := json.Unmarshal(bodyBytes, &swapResp); err != nil {
		return nil, fmt.Errorf("failed to decode jupiter swap response: %w", err)
	}

	return &swapResp, nil
}
