package handlers

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"time"

	"github.com/Iamspeed03/engine/internal/models"
	"github.com/Iamspeed03/engine/internal/repository"
	"github.com/Iamspeed03/engine/internal/services"
	"github.com/go-chi/chi/v5"
)

var panRegex = regexp.MustCompile(`^[A-Z]{5}[0-9]{4}[A-Z]{1}$`)

type RecordTransactionRequest struct {
	TxSignature string `json:"tx_signature"`
	UserWallet  string `json:"user_wallet"`
	InputToken  string `json:"input_token"`
	OutputToken string `json:"output_token"`
	Amount      string `json:"amount"`
	TDSDeducted string `json:"tds_deducted"`
}

func HandleRecordTransaction(w http.ResponseWriter, r *http.Request) {
	var req RecordTransactionRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Invalid request", http.StatusBadRequest)
		return
	}

	if req.TxSignature == "" || req.UserWallet == "" {
		http.Error(w, "tx_signature and user_wallet are required", http.StatusBadRequest)
		return
	}

	user, err := repository.GetUserByWallet(r.Context(), req.UserWallet)
	if err != nil {
		http.Error(w, "User not found for wallet: "+req.UserWallet, http.StatusNotFound)
		return
	}

	tx := &models.Transaction{
		UserID:      user.ID,
		TxSignature: req.TxSignature,
		InputToken:  req.InputToken,
		OutputToken: req.OutputToken,
		Amount:      req.Amount,
		TDSDeducted: req.TDSDeducted,
		Status:      "PENDING",
	}

	if err := repository.CreateTransaction(r.Context(), tx); err != nil {
		http.Error(w, "Failed to record transaction: "+err.Error(), http.StatusInternalServerError)
		return
	}

	go func(sig string) {
		ctx := context.Background()
		for i := 0; i < 20; i++ { // up to ~60 seconds
			time.Sleep(3 * time.Second)

			confirmed, err := services.GetSignatureStatus(ctx, sig)
			if err != nil {
				_ = repository.UpdateTransactionStatus(ctx, sig, "FAILED")
				return
			}
			if confirmed {
				_ = repository.UpdateTransactionStatus(ctx, sig, "SUCCESS")
				return
			}
		}
		_ = repository.UpdateTransactionStatus(ctx, sig, "FAILED")
	}(req.TxSignature)

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusCreated)
	_ = json.NewEncoder(w).Encode(map[string]interface{}{
		"status":       "pending",
		"id":           tx.ID,
		"tx_signature": tx.TxSignature,
	})
}

func HandleGetTransactions(w http.ResponseWriter, r *http.Request) {
	walletAddress := r.URL.Query().Get("wallet")
	if walletAddress == "" {
		http.Error(w, "wallet parameter required", http.StatusBadRequest)
		return
	}

	user, err := repository.GetUserByWallet(r.Context(), walletAddress)
	if err != nil {
		http.Error(w, "User not found", http.StatusNotFound)
		return
	}

	txs, err := repository.GetTransactionsByUserID(r.Context(), user.ID)
	if err != nil {
		http.Error(w, "Failed to fetch transactions: "+err.Error(), http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(txs)
}

func HandleGetTDSCertificate(w http.ResponseWriter, r *http.Request) {
	txID := chi.URLParam(r, "id")
	walletAddress := r.URL.Query().Get("wallet")
	if txID == "" || walletAddress == "" {
		http.Error(w, "id and wallet are required", http.StatusBadRequest)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]string{
		"status":  "stub",
		"message": "TDS certificate generation coming in next batch",
		"tx_id":   txID,
		"wallet":  walletAddress,
	})
}

func HandleSubmitKYC(w http.ResponseWriter, r *http.Request) {
	var req struct {
		PrivyID   string `json:"privy_id"`
		PanNumber string `json:"pan_number"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Invalid request", http.StatusBadRequest)
		return
	}
	if !panRegex.MatchString(req.PanNumber) {
		http.Error(w, "Invalid PAN format. Must be like ABCDE1234F", http.StatusBadRequest)
		return
	}
	if err := repository.SubmitKYC(r.Context(), req.PrivyID, req.PanNumber); err != nil {
		http.Error(w, "Failed to submit KYC", http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(map[string]string{"status": "pending"})
}

func HandleGetMe(w http.ResponseWriter, r *http.Request) {
	privyID := r.URL.Query().Get("privy_id")
	if privyID == "" {
		http.Error(w, "privy_id required", http.StatusBadRequest)
		return
	}
	decoded, err := url.QueryUnescape(privyID)
	if err != nil {
		decoded = privyID
	}
	user, err := repository.GetUserByPrivyID(r.Context(), decoded)
	if err != nil {
		http.Error(w, "User not found", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(user)
}

func HandleApproveKYC(w http.ResponseWriter, r *http.Request) {
	if r.Header.Get("X-Admin-Secret") != os.Getenv("ADMIN_SECRET") {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}
	var req struct {
		PrivyID   string `json:"privy_id"`
		PanNumber string `json:"pan_number"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Invalid request", http.StatusBadRequest)
		return
	}
	if err := repository.UpdateUserKYC(r.Context(), req.PrivyID, req.PanNumber); err != nil {
		http.Error(w, "Failed to approve KYC", http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(map[string]string{"status": "approved"})
}
