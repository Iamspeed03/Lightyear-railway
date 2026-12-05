package handlers

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
)

// LocalSwapRequest ensures we parse exactly what Next.js sends
type LocalSwapRequest struct {
	UserPublicKey string                 `json:"userPublicKey"`
	QuoteResponse map[string]interface{} `json:"quoteResponse"`
}

// HandleExecuteSwap receives the chosen quote and returns a signable Solana transaction
func HandleExecuteSwap(w http.ResponseWriter, r *http.Request) {
	var req LocalSwapRequest

	// 1. Parse the JSON body sent by the Next.js frontend
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Invalid swap request payload", http.StatusBadRequest)
		return
	}

	// 2. Validate that we have a wallet address
	if req.UserPublicKey == "" {
		http.Error(w, "User wallet address is required", http.StatusBadRequest)
		return
	}

	// 3. Build the EXACT payload Jupiter expects natively
	jupiterPayload := map[string]interface{}{
		"quoteResponse":    req.QuoteResponse,
		"userPublicKey":    req.UserPublicKey,
		"wrapAndUnwrapSol": true, // Critical for SOL/USDC swaps
	}

	jsonData, err := json.Marshal(jupiterPayload)
	if err != nil {
		http.Error(w, "Failed to marshal jupiter payload", http.StatusInternalServerError)
		return
	}

	// 4. Send directly to the active Jupiter Public API
	jupReq, err := http.NewRequest("POST", "https://public.jupiterapi.com/swap", bytes.NewBuffer(jsonData))
	if err != nil {
		http.Error(w, "Failed to build jupiter request", http.StatusInternalServerError)
		return
	}
	jupReq.Header.Set("Content-Type", "application/json")

	client := &http.Client{}
	resp, err := client.Do(jupReq)
	if err != nil {
		http.Error(w, "Failed to reach Jupiter API: "+err.Error(), http.StatusInternalServerError)
		return
	}
	defer resp.Body.Close()

	// 5. Read the response
	bodyBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		http.Error(w, "Failed to read jupiter response", http.StatusInternalServerError)
		return
	}

	// If Jupiter rejects it, pass the EXACT error message to the frontend so we aren't guessing
	if resp.StatusCode != http.StatusOK {
		http.Error(w, string(bodyBytes), resp.StatusCode)
		return
	}

	// 6. Send the successful transaction buffer back to the frontend
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	w.Write(bodyBytes)
}
