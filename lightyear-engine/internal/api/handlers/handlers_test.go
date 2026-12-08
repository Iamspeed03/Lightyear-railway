package handlers

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/Iamspeed03/engine/internal/repository"
	"github.com/go-chi/chi/v5"
)

func TestHandleApproveKYCAuthGuard(t *testing.T) {
	// Case 1: ADMIN_SECRET unset must NEVER bypass auth
	t.Setenv("ADMIN_SECRET", "")
	req := httptest.NewRequest(http.MethodPost, "/api/admin/kyc/approve", bytes.NewBufferString(`{"privy_id":"u1","pan_number":"ABCDE1234F"}`))
	rec := httptest.NewRecorder()
	HandleApproveKYC(rec, req)
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 when ADMIN_SECRET unset, got %d", rec.Code)
	}

	// Case 2: Wrong or missing header must return 401
	t.Setenv("ADMIN_SECRET", "super-secret")
	req2 := httptest.NewRequest(http.MethodPost, "/api/admin/kyc/approve", bytes.NewBufferString(`{"privy_id":"u1","pan_number":"ABCDE1234F"}`))
	req2.Header.Set("X-Admin-Secret", "wrong-secret")
	rec2 := httptest.NewRecorder()
	HandleApproveKYC(rec2, req2)
	if rec2.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for wrong secret, got %d", rec2.Code)
	}
}

func TestHandleGetQuoteValidation(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/api/quote?inputMint=A&outputMint=B&amount=-5", nil)
	rec := httptest.NewRecorder()
	HandleGetQuote(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for negative amount, got %d", rec.Code)
	}

	req2 := httptest.NewRequest(http.MethodGet, "/api/quote?inputMint=A&outputMint=B&amount=1.5", nil)
	rec2 := httptest.NewRecorder()
	HandleGetQuote(rec2, req2)
	if rec2.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for fractional amount, got %d", rec2.Code)
	}
}

func TestHandleExecuteSwapValidation(t *testing.T) {
	req := httptest.NewRequest(http.MethodPost, "/api/swap", bytes.NewBufferString(`{"userPublicKey":"Wallet111"}`))
	rec := httptest.NewRecorder()
	HandleExecuteSwap(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 when quoteResponse missing, got %d", rec.Code)
	}
}

func TestHandleGetTDSCertificate(t *testing.T) {
	r := chi.NewRouter()
	r.Get("/api/transactions/{id}/tds-cert", HandleGetTDSCertificate)

	req := httptest.NewRequest(http.MethodGet, "/api/transactions/42/tds-cert?wallet=Wallet111", nil)
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
}

func TestHandleGetTransactionsUnknownWalletReturnsEmptyArray(t *testing.T) {
	reqMissing := httptest.NewRequest(http.MethodGet, "/api/transactions", nil)
	recMissing := httptest.NewRecorder()
	HandleGetTransactions(recMissing, reqMissing)
	if recMissing.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 when wallet omitted, got %d", recMissing.Code)
	}

	if os.Getenv("DATABASE_URL") == "" {
		t.Skip("DATABASE_URL not set; skipping unknown-wallet DB test")
	}
	if err := repository.InitDB(); err != nil {
		t.Fatalf("InitDB failed: %v", err)
	}
	defer repository.CloseDB()

	req := httptest.NewRequest(http.MethodGet, "/api/transactions?wallet=UnknownWallet1111111111111111111111111", nil)
	rec := httptest.NewRecorder()
	HandleGetTransactions(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 OK for unknown wallet, got %d (%s)", rec.Code, rec.Body.String())
	}
	if strings.TrimSpace(rec.Body.String()) != "[]" {
		t.Fatalf("expected [] body, got %q", rec.Body.String())
	}
}
