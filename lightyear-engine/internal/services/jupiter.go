package services

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"

	"github.com/Iamspeed03/engine/internal/models"
)

const jupiterQuoteAPI = "https://public.jupiterapi.com/quote"
const jupiterSwapAPI = "https://api.jup.ag/swap/v1/swap"

// GetQuote calls the Jupiter API to find the best swap route between two tokens
func GetQuote(inputMint, outputMint, amount string) (*models.QuoteResponse, error) {
	// 1. Build the exact URL we need to hit
	reqURL, err := url.Parse(jupiterQuoteAPI)
	if err != nil {
		return nil, err
	}

	// 2. Add our query parameters (e.g., ?inputMint=...&outputMint=...)
	q := reqURL.Query()
	q.Add("inputMint", inputMint)
	q.Add("outputMint", outputMint)
	q.Add("amount", amount)    // Note: Amounts are in lamports/decimals, not whole tokens!
	q.Add("slippageBps", "50") // 0.5% slippage tolerance
	reqURL.RawQuery = q.Encode()

	// 3. Make the HTTP GET request
	resp, err := http.Get(reqURL.String())
	if err != nil {
		return nil, fmt.Errorf("failed to call jupiter API: %v", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("jupiter API returned status: %d", resp.StatusCode)
	}

	// 4. Decode the JSON response directly into our Go struct
	var quote models.QuoteResponse
	if err := json.NewDecoder(resp.Body).Decode(&quote); err != nil {
		return nil, fmt.Errorf("failed to decode jupiter response: %v", err)
	}

	return &quote, nil
}

// GetSwapTransaction sends the chosen quote to Jupiter to build the executable transaction
func GetSwapTransaction(userWallet string, quote *models.QuoteResponse) (*models.SwapResponse, error) {
	// 1. Build the payload
	reqBody := models.SwapRequest{
		UserPublicKey: userWallet,
		QuoteResponse: *quote,
	}

	// 2. Convert our struct to JSON
	jsonData, err := json.Marshal(reqBody)
	if err != nil {
		return nil, fmt.Errorf("failed to marshal swap request: %v", err)
	}

	// 3. Make the POST request to Jupiter
	resp, err := http.Post(jupiterSwapAPI, "application/json", bytes.NewBuffer(jsonData))
	if err != nil {
		return nil, fmt.Errorf("failed to call jupiter swap API: %v", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("jupiter swap API returned status: %d", resp.StatusCode)
	}

	// 4. Decode the base64 transaction string
	var swapResp models.SwapResponse
	if err := json.NewDecoder(resp.Body).Decode(&swapResp); err != nil {
		return nil, fmt.Errorf("failed to decode jupiter swap response: %v", err)
	}

	return &swapResp, nil
}
