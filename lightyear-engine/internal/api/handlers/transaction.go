package handlers

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"os"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/Iamspeed03/engine/internal/models"
	"github.com/Iamspeed03/engine/internal/repository"
	"github.com/Iamspeed03/engine/internal/services"
	"github.com/go-chi/chi/v5"
	"github.com/shopspring/decimal"
)

var (
	panRegex     = regexp.MustCompile(`^[A-Z]{5}[0-9]{4}[A-Z]{1}$`)
	pollerMu     sync.Mutex
	pollerWG     sync.WaitGroup
	pollerCtx    context.Context
	pollerCancel context.CancelFunc
)

func init() {
	pollerCtx, pollerCancel = context.WithCancel(context.Background())
}

// ShutdownPollers signals any in-flight transaction confirmation pollers to stop
// and waits until they exit or the provided shutdown context expires.
func ShutdownPollers(ctx context.Context) {
	pollerMu.Lock()
	cancel := pollerCancel
	pollerMu.Unlock()
	if cancel != nil {
		cancel()
	}

	done := make(chan struct{})
	go func() {
		pollerWG.Wait()
		close(done)
	}()

	select {
	case <-done:
	case <-ctx.Done():
		log.Println("Timed out waiting for background transaction pollers to finish")
	}
}

type RecordTransactionRequest struct {
	TxSignature string `json:"tx_signature"`
	UserWallet  string `json:"user_wallet"`
	InputToken  string `json:"input_token"`
	OutputToken string `json:"output_token"`
	Amount      string `json:"amount"`
	TDSDeducted string `json:"tds_deducted"`
}

func startConfirmationPoller(sig string) {
	pollerMu.Lock()
	baseCtx := pollerCtx
	pollerMu.Unlock()

	pollerWG.Add(1)
	go func() {
		defer pollerWG.Done()
		defer func() {
			if rec := recover(); rec != nil {
				log.Printf("Recovered panic in tx poller for %s: %v", sig, rec)
			}
		}()

		for i := 0; i < 20; i++ { // up to ~60 seconds
			select {
			case <-baseCtx.Done():
				return
			case <-time.After(3 * time.Second):
			}

			confirmed, err := services.GetSignatureStatus(baseCtx, sig)
			if err != nil {
				if errors.Is(err, services.ErrTxFailedOnChain) {
					if updateErr := repository.UpdateTransactionStatus(context.Background(), sig, "FAILED"); updateErr != nil {
						log.Printf("Failed to mark tx %s FAILED: %v", sig, updateErr)
					}
					return
				}
				// Retry transient RPC/network errors rather than prematurely failing an active tx.
				log.Printf("Transient confirmation check error for %s (attempt %d/20): %v", sig, i+1, err)
				continue
			}
			if confirmed {
				if updateErr := repository.UpdateTransactionStatus(context.Background(), sig, "SUCCESS"); updateErr != nil {
					log.Printf("Failed to mark tx %s SUCCESS: %v", sig, updateErr)
				}
				return
			}
		}

		if updateErr := repository.UpdateTransactionStatus(context.Background(), sig, "FAILED"); updateErr != nil {
			log.Printf("Failed to mark timed-out tx %s FAILED: %v", sig, updateErr)
		}
	}()
}

func HandleRecordTransaction(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	var req RecordTransactionRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Invalid request", http.StatusBadRequest)
		return
	}

	req.TxSignature = strings.TrimSpace(req.TxSignature)
	req.UserWallet = strings.TrimSpace(req.UserWallet)
	req.InputToken = strings.TrimSpace(req.InputToken)
	req.OutputToken = strings.TrimSpace(req.OutputToken)
	req.Amount = strings.TrimSpace(req.Amount)
	req.TDSDeducted = strings.TrimSpace(req.TDSDeducted)

	if req.TxSignature == "" || req.UserWallet == "" {
		http.Error(w, "tx_signature and user_wallet are required", http.StatusBadRequest)
		return
	}
	if req.InputToken == "" || req.OutputToken == "" {
		http.Error(w, "input_token and output_token are required", http.StatusBadRequest)
		return
	}

	parsedAmount, err := decimal.NewFromString(req.Amount)
	if err != nil || parsedAmount.IsNegative() {
		http.Error(w, "amount must be a valid non-negative number", http.StatusBadRequest)
		return
	}
	parsedTDS, err := decimal.NewFromString(req.TDSDeducted)
	if err != nil || parsedTDS.IsNegative() {
		http.Error(w, "tds_deducted must be a valid non-negative number", http.StatusBadRequest)
		return
	}

	user, err := repository.GetUserByWallet(r.Context(), req.UserWallet)
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			http.Error(w, "User not found for wallet: "+req.UserWallet, http.StatusNotFound)
			return
		}
		log.Printf("HandleRecordTransaction GetUserByWallet error: %v", err)
		http.Error(w, "Failed to look up user", http.StatusInternalServerError)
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
		if errors.Is(err, repository.ErrDuplicate) {
			http.Error(w, "Transaction signature already recorded", http.StatusConflict)
			return
		}
		log.Printf("HandleRecordTransaction CreateTransaction error: %v", err)
		http.Error(w, "Failed to record transaction", http.StatusInternalServerError)
		return
	}

	startConfirmationPoller(req.TxSignature)

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusCreated)
	_ = json.NewEncoder(w).Encode(map[string]interface{}{
		"status":       "pending",
		"id":           tx.ID,
		"tx_signature": tx.TxSignature,
	})
}

func HandleGetTransactions(w http.ResponseWriter, r *http.Request) {
	walletAddress := strings.TrimSpace(r.URL.Query().Get("wallet"))
	if walletAddress == "" {
		http.Error(w, "wallet parameter required", http.StatusBadRequest)
		return
	}

	user, err := repository.GetUserByWallet(r.Context(), walletAddress)
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode([]models.Transaction{})
			return
		}
		log.Printf("HandleGetTransactions GetUserByWallet error: %v", err)
		http.Error(w, "Failed to look up user", http.StatusInternalServerError)
		return
	}

	txs, err := repository.GetTransactionsByUserID(r.Context(), user.ID)
	if err != nil {
		log.Printf("HandleGetTransactions error: %v", err)
		http.Error(w, "Failed to fetch transactions", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(txs)
}

func HandleGetTDSCertificate(w http.ResponseWriter, r *http.Request) {
	txID := strings.TrimSpace(chi.URLParam(r, "id"))
	walletAddress := strings.TrimSpace(r.URL.Query().Get("wallet"))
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
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	var req struct {
		PrivyID   string `json:"privy_id"`
		PanNumber string `json:"pan_number"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Invalid request", http.StatusBadRequest)
		return
	}

	req.PrivyID = strings.TrimSpace(req.PrivyID)
	req.PanNumber = strings.ToUpper(strings.TrimSpace(req.PanNumber))

	if req.PrivyID == "" {
		http.Error(w, "privy_id is required", http.StatusBadRequest)
		return
	}
	if !panRegex.MatchString(req.PanNumber) {
		http.Error(w, "Invalid PAN format. Must be like ABCDE1234F", http.StatusBadRequest)
		return
	}
	if err := repository.SubmitKYC(r.Context(), req.PrivyID, req.PanNumber); err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			http.Error(w, "User not found", http.StatusNotFound)
			return
		}
		log.Printf("HandleSubmitKYC error: %v", err)
		http.Error(w, "Failed to submit KYC", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(map[string]string{"status": "pending"})
}

func HandleGetMe(w http.ResponseWriter, r *http.Request) {
	privyID := strings.TrimSpace(r.URL.Query().Get("privy_id"))
	if privyID == "" {
		http.Error(w, "privy_id required", http.StatusBadRequest)
		return
	}
	user, err := repository.GetUserByPrivyID(r.Context(), privyID)
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			http.Error(w, "User not found", http.StatusNotFound)
			return
		}
		log.Printf("HandleGetMe error: %v", err)
		http.Error(w, "Failed to fetch user", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(user)
}

func HandleApproveKYC(w http.ResponseWriter, r *http.Request) {
	adminSecret := os.Getenv("ADMIN_SECRET")
	if adminSecret == "" {
		http.Error(w, "Admin endpoint is not configured", http.StatusServiceUnavailable)
		return
	}
	provided := r.Header.Get("X-Admin-Secret")
	if subtle.ConstantTimeCompare([]byte(provided), []byte(adminSecret)) != 1 {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	var req struct {
		PrivyID   string `json:"privy_id"`
		PanNumber string `json:"pan_number"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Invalid request", http.StatusBadRequest)
		return
	}

	req.PrivyID = strings.TrimSpace(req.PrivyID)
	req.PanNumber = strings.ToUpper(strings.TrimSpace(req.PanNumber))

	if req.PrivyID == "" {
		http.Error(w, "privy_id is required", http.StatusBadRequest)
		return
	}
	if !panRegex.MatchString(req.PanNumber) {
		http.Error(w, "Invalid PAN format. Must be like ABCDE1234F", http.StatusBadRequest)
		return
	}

	if err := repository.UpdateUserKYC(r.Context(), req.PrivyID, req.PanNumber); err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			http.Error(w, "User not found", http.StatusNotFound)
			return
		}
		log.Printf("HandleApproveKYC error: %v", err)
		http.Error(w, "Failed to approve KYC", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(map[string]string{"status": "approved"})
}
