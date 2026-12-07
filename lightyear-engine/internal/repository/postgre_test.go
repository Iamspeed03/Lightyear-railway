package repository

import (
	"context"
	"errors"
	"os"
	"testing"

	"github.com/Iamspeed03/engine/internal/models"
	"github.com/jackc/pgx/v5/pgconn"
)

func TestWithDBTimeout(t *testing.T) {
	ctx, cancel := withDBTimeout(context.Background())
	defer cancel()
	if _, ok := ctx.Deadline(); !ok {
		t.Fatal("expected deadline on db context")
	}
}

func TestIsUniqueViolation(t *testing.T) {
	if !isUniqueViolation(&pgconn.PgError{Code: "23505"}) {
		t.Fatal("expected 23505 to be recognized as unique violation")
	}
	if isUniqueViolation(&pgconn.PgError{Code: "22P02"}) {
		t.Fatal("did not expect 22P02 to be recognized as unique violation")
	}
}

func TestRepositoryIntegration(t *testing.T) {
	if os.Getenv("DATABASE_URL") == "" {
		t.Skip("DATABASE_URL not set; skipping DB integration test")
	}

	if err := InitDB(); err != nil {
		t.Fatalf("InitDB failed: %v", err)
	}
	defer CloseDB()

	ctx := context.Background()
	testPrivyID := "did:privy:audit_repo_test_user"
	testWallet := "AuditRepoTestWallet111111111111111111111111"
	testSig := "AuditRepoTestSig1111111111111111111111111111"

	defer func() {
		_, _ = DB.Exec(ctx, "DELETE FROM transactions WHERE tx_signature = $1", testSig)
		_, _ = DB.Exec(ctx, "DELETE FROM users WHERE privy_id = $1", testPrivyID)
	}()

	u := &models.User{
		PrivyID:      testPrivyID,
		SolanaWallet: testWallet,
	}
	if err := CreateUser(ctx, u); err != nil {
		t.Fatalf("CreateUser failed: %v", err)
	}
	if u.ID == 0 {
		t.Fatal("expected non-zero user ID")
	}

	gotByPrivy, err := GetUserByPrivyID(ctx, testPrivyID)
	if err != nil {
		t.Fatalf("GetUserByPrivyID failed: %v", err)
	}
	if gotByPrivy.SolanaWallet != testWallet {
		t.Fatalf("expected wallet %q, got %q", testWallet, gotByPrivy.SolanaWallet)
	}

	if err := SubmitKYC(ctx, testPrivyID, "ABCDE1234F"); err != nil {
		t.Fatalf("SubmitKYC failed: %v", err)
	}
	if err := SubmitKYC(ctx, "did:privy:missing_user", "ABCDE1234F"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("expected ErrNotFound for missing user SubmitKYC, got %v", err)
	}

	if err := UpdateUserKYC(ctx, testPrivyID, "ABCDE1234F"); err != nil {
		t.Fatalf("UpdateUserKYC failed: %v", err)
	}

	tx := &models.Transaction{
		UserID:      u.ID,
		TxSignature: testSig,
		InputToken:  "SOL",
		OutputToken: "USDC",
		Amount:      "100000000",
		TDSDeducted: "1000000",
	}
	if err := CreateTransaction(ctx, tx); err != nil {
		t.Fatalf("CreateTransaction failed: %v", err)
	}
	if err := CreateTransaction(ctx, tx); !errors.Is(err, ErrDuplicate) {
		t.Fatalf("expected ErrDuplicate on duplicate tx_signature, got %v", err)
	}

	list, err := GetTransactionsByUserID(ctx, u.ID)
	if err != nil {
		t.Fatalf("GetTransactionsByUserID failed: %v", err)
	}
	if len(list) != 1 || list[0].UserID != u.ID || list[0].Amount != "100000000" {
		t.Fatalf("unexpected transactions list: %+v", list)
	}
}
