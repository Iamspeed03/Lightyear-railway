package services

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestCalculateTDS(t *testing.T) {
	tds, net, err := CalculateTDS("5953582")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if tds != "59535" || net != "5894047" {
		t.Fatalf("unexpected TDS calculation: tds=%s net=%s", tds, net)
	}

	if _, _, err := CalculateTDS("-10"); err == nil {
		t.Fatal("expected error for negative amount")
	}
	if _, _, err := CalculateTDS("not-a-number"); err == nil {
		t.Fatal("expected error for invalid number")
	}
}

func TestJupiterMockServer(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/quote":
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"inputMint":  r.URL.Query().Get("inputMint"),
				"inAmount":   r.URL.Query().Get("amount"),
				"outputMint": r.URL.Query().Get("outputMint"),
				"outAmount":  "5953582",
				"swapMode":   "ExactIn",
			})
		case "/swap":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"swapTransaction":"BASE64_UNSIGNED_TX"}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	t.Setenv("JUPITER_API_URL", srv.URL)
	quote, err := GetQuote(context.Background(), "SOL", "USDC", "100000000")
	if err != nil {
		t.Fatalf("GetQuote failed: %v", err)
	}
	if quote.OutAmount != "5953582" {
		t.Fatalf("unexpected outAmount %q", quote.OutAmount)
	}

	rawSwap, err := BuildSwapTransaction(context.Background(), "Wallet111", map[string]interface{}{"outAmount": "5953582"})
	if err != nil {
		t.Fatalf("BuildSwapTransaction failed: %v", err)
	}
	if !strings.Contains(string(rawSwap), "BASE64_UNSIGNED_TX") {
		t.Fatalf("unexpected swap body %s", string(rawSwap))
	}
}

func TestHeliusMockAndSanitization(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"jsonrpc":"2.0","id":1,"result":{"value":[{"confirmationStatus":"confirmed","err":null}]}}`))
	}))
	defer srv.Close()

	t.Setenv("HELIUS_API_KEY", "")
	t.Setenv("SOLANA_RPC_URL", srv.URL)

	confirmed, err := GetSignatureStatus(context.Background(), "sig123")
	if err != nil || !confirmed {
		t.Fatalf("expected confirmed=true, err=nil; got confirmed=%v err=%v", confirmed, err)
	}

	failSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"jsonrpc":"2.0","id":1,"result":{"value":[{"confirmationStatus":"confirmed","err":{"InstructionError":[0,"Custom"]}}]}}`))
	}))
	defer failSrv.Close()
	t.Setenv("SOLANA_RPC_URL", failSrv.URL)

	_, err = GetSignatureStatus(context.Background(), "sig123")
	if !errors.Is(err, ErrTxFailedOnChain) {
		t.Fatalf("expected ErrTxFailedOnChain, got %v", err)
	}

	err = sanitizeRPCErr(&json.SyntaxError{})
	if err == nil {
		t.Fatal("expected error preserved")
	}
}
