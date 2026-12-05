package handlers

import (
	"encoding/json"
	"net/http"

	"github.com/Iamspeed03/engine/internal/services"
)

func HandleGetQuote(w http.ResponseWriter, r *http.Request) {
	inputMint := r.URL.Query().Get("inputMint")
	outputMint := r.URL.Query().Get("outputMint")
	amount := r.URL.Query().Get("amount")

	if inputMint == "" || outputMint == "" || amount == "" {
		http.Error(w, "Missing required parameters", http.StatusBadRequest)
		return
	}

	// 1. Fetch the raw quote from Jupiter
	quote, err := services.GetQuote(inputMint, outputMint, amount)
	if err != nil {
		http.Error(w, "Failed to fetch quote", http.StatusInternalServerError)
		return
	}

	// 2. Calculate the TDS and Net Output using our high-precision math service
	tdsAmount, netOutput, err := services.CalculateTDS(quote.OutAmount)
	if err != nil {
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
	json.NewEncoder(w).Encode(enrichedResponse)
}
