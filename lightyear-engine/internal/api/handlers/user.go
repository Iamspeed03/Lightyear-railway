package handlers

import (
	"encoding/json"
	"log"
	"net/http"
	"strings"

	"github.com/Iamspeed03/engine/internal/models"
	"github.com/Iamspeed03/engine/internal/repository"
)

func HandleCreateUser(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	var user models.User
	if err := json.NewDecoder(r.Body).Decode(&user); err != nil {
		http.Error(w, "Invalid request payload", http.StatusBadRequest)
		return
	}

	user.PrivyID = strings.TrimSpace(user.PrivyID)
	user.SolanaWallet = strings.TrimSpace(user.SolanaWallet)

	if user.PrivyID == "" {
		http.Error(w, "Privy ID is required", http.StatusBadRequest)
		return
	}
	if user.SolanaWallet == "" {
		http.Error(w, "Solana wallet is required", http.StatusBadRequest)
		return
	}

	if err := repository.CreateUser(r.Context(), &user); err != nil {
		log.Printf("HandleCreateUser error: %v", err)
		http.Error(w, "Failed to create/update user", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusCreated)
	_ = json.NewEncoder(w).Encode(map[string]interface{}{
		"status":      "success",
		"message":     "User authenticated and saved",
		"user_id":     user.ID,
		"privy_id":    user.PrivyID,
		"wallet":      user.SolanaWallet,
		"kycVerified": user.KYCVerified,
	})
}
