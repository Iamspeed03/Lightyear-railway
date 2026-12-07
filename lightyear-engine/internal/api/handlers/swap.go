package handlers

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strings"

	"github.com/Iamspeed03/engine/internal/services"
)

// LocalSwapRequest ensures we parse exactly what Next.js sends
type LocalSwapRequest struct {
	UserPublicKey string                 `json:"userPublicKey"`
	QuoteResponse map[string]interface{} `json:"quoteResponse"`
}

// HandleExecuteSwap receives the chosen quote and returns a signable Solana transaction
func HandleExecuteSwap(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	var req LocalSwapRequest

	// 1. Parse the JSON body sent by the Next.js frontend
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Invalid swap request payload", http.StatusBadRequest)
		return
	}

	req.UserPublicKey = strings.TrimSpace(req.UserPublicKey)
	if req.UserPublicKey == "" {
		http.Error(w, "User wallet address is required", http.StatusBadRequest)
		return
	}
	if len(req.QuoteResponse) == 0 {
		http.Error(w, "quoteResponse is required", http.StatusBadRequest)
		return
	}

	// 2. Build unsigned swap transaction via shared Jupiter service
	bodyBytes, err := services.BuildSwapTransaction(r.Context(), req.UserPublicKey, req.QuoteResponse)
	if err != nil {
		log.Printf("HandleExecuteSwap error: %v", err)
		var upstreamErr *services.UpstreamError
		if errors.As(err, &upstreamErr) {
			http.Error(w, upstreamErr.Body, upstreamErr.StatusCode)
			return
		}
		http.Error(w, "Failed to reach Jupiter API", http.StatusBadGateway)
		return
	}

	// 3. Send the successful unsigned transaction buffer back to the frontend
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(bodyBytes)
}
