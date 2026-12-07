package handlers

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strings"

	"github.com/Iamspeed03/engine/internal/services"
	"github.com/shopspring/decimal"
)

func HandleGetQuote(w http.ResponseWriter, r *http.Request) {
	inputMint := strings.TrimSpace(r.URL.Query().Get("inputMint"))
	outputMint := strings.TrimSpace(r.URL.Query().Get("outputMint"))
	amount := strings.TrimSpace(r.URL.Query().Get("amount"))

	if inputMint == "" || outputMint == "" || amount == "" {
		http.Error(w, "Missing required parameters", http.StatusBadRequest)
		return
	}

	parsedAmount, err := decimal.NewFromString(amount)
	if err != nil || !parsedAmount.IsInteger() || !parsedAmount.IsPositive() {
		http.Error(w, "amount must be a positive integer in base units", http.StatusBadRequest)
		return
	}

	// 1. Fetch the raw quote from Jupiter
	quote, err := services.GetQuote(r.Context(), inputMint, outputMint, amount)
	if err != nil {
		log.Printf("HandleGetQuote error: %v", err)
		var upstreamErr *services.UpstreamError
		if errors.As(err, &upstreamErr) {
			if upstreamErr.StatusCode == http.StatusBadRequest {
				http.Error(w, "Invalid quote parameters: "+upstreamErr.Body, http.StatusBadRequest)
				return
			}
			http.Error(w, "Upstream quote service error", http.StatusBadGateway)
			return
		}
		http.Error(w, "Failed to fetch quote", http.StatusBadGateway)
		return
	}

	// 2. Calculate the TDS and Net Output using our high-precision math service
	tdsAmount, netOutput, err := services.CalculateTDS(quote.OutAmount)
	if err != nil {
		log.Printf("HandleGetQuote compliance calculation error: %v", err)
		http.Error(w, "Failed to calculate compliance data", http.StatusInternalServerError)
		return
	}

	// 3. Package the raw Web3 data AND the Web2 compliance data together
	enrichedResponse := map[string]interface{}{
		"route_data": quote,
		"compliance": map[string]string{
			"gross_output": quote.OutAmount,
			"tds_deducted": tdsAmount,
			"net_output":   netOutput,
			"tax_rate":     "1.00%",
		},
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(enrichedResponse)
}
