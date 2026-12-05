package repository

import (
	"context"
	"fmt"
	"os"

	"github.com/Iamspeed03/engine/internal/models"
	"github.com/jackc/pgx/v5/pgxpool"
)

var DB *pgxpool.Pool


func InitDB() error {
	dbURL := os.Getenv("DATABASE_URL")
	if dbURL == "" {
		return fmt.Errorf("DATABASE_URL environment variable is not set")
	}

	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dbURL)
	if err != nil {
		return fmt.Errorf("unable to connect to database: %v", err)
	}

	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return fmt.Errorf("database is not responding: %v", err)
	}

	fmt.Println("Successfully connected to the PostgreSQL database! 🐘")

	// Read database migration file
	schema, err := os.ReadFile("migrations/001_init.sql")
	if err != nil {
		pool.Close()
		return fmt.Errorf("failed to read migration: %w", err)
	}

	// Start migration transaction
	tx, err := pool.Begin(ctx)
	if err != nil {
		pool.Close()
		return fmt.Errorf("failed to begin migration: %w", err)
	}

	// Execute migration
	if _, err := tx.Exec(ctx, string(schema)); err != nil {
		tx.Rollback(ctx)
		pool.Close()
		return fmt.Errorf("migration failed: %w", err)
	}

	// Commit migration
	if err := tx.Commit(ctx); err != nil {
		pool.Close()
		return fmt.Errorf("migration commit failed: %w", err)
	}

	fmt.Println("Database schema initialized successfully!")

	DB = pool
	return nil
}


func CloseDB() {
	if DB != nil {
		DB.Close()
		fmt.Println("Database connection closed.")
	}
}

// CreateUser creates the user on first wallet connection and keeps the
// Privy -> Solana wallet association current on later connections.
func CreateUser(ctx context.Context, user *models.User) error {
	query := `
		INSERT INTO users (privy_id, solana_wallet, kyc_verified)
		VALUES ($1, $2, $3)
		ON CONFLICT (privy_id)
		DO UPDATE SET solana_wallet = EXCLUDED.solana_wallet
		RETURNING id, created_at, COALESCE(pan_number, ''), kyc_verified
	`

	return DB.QueryRow(
		ctx,
		query,
		user.PrivyID,
		user.SolanaWallet,
		user.KYCVerified,
	).Scan(
		&user.ID,
		&user.CreatedAt,
		&user.PanNumber,
		&user.KYCVerified,
	)
}

func UpdateUserKYC(ctx context.Context, privyID string, panNumber string) error {
	query := `
		UPDATE users
		SET pan_number = $1, kyc_verified = true
		WHERE privy_id = $2
	`

	commandTag, err := DB.Exec(ctx, query, panNumber, privyID)
	if err != nil {
		return fmt.Errorf("failed to update KYC status: %v", err)
	}
	if commandTag.RowsAffected() == 0 {
		return fmt.Errorf("no user found with privy_id: %s", privyID)
	}
	return nil
}

func GetUserByWallet(ctx context.Context, walletAddress string) (*models.User, error) {
	query := `
		SELECT id, privy_id, solana_wallet, COALESCE(pan_number, ''), kyc_verified, created_at
		FROM users
		WHERE solana_wallet = $1
		LIMIT 1
	`

	user := &models.User{}
	err := DB.QueryRow(ctx, query, walletAddress).Scan(
		&user.ID,
		&user.PrivyID,
		&user.SolanaWallet,
		&user.PanNumber,
		&user.KYCVerified,
		&user.CreatedAt,
	)
	if err != nil {
		return nil, fmt.Errorf("user not found for wallet %s: %v", walletAddress, err)
	}
	return user, nil
}

func GetUserByPrivyID(ctx context.Context, privyID string) (*models.User, error) {
	query := `
		SELECT id, privy_id, solana_wallet, COALESCE(pan_number, ''), kyc_verified, created_at
		FROM users
		WHERE privy_id = $1
		LIMIT 1
	`

	user := &models.User{}
	err := DB.QueryRow(ctx, query, privyID).Scan(
		&user.ID,
		&user.PrivyID,
		&user.SolanaWallet,
		&user.PanNumber,
		&user.KYCVerified,
		&user.CreatedAt,
	)
	if err != nil {
		return nil, fmt.Errorf("user not found for privy_id %s: %v", privyID, err)
	}
	return user, nil
}

func SubmitKYC(ctx context.Context, privyID string, panNumber string) error {
	query := `UPDATE users SET pan_number = $1 WHERE privy_id = $2`
	_, err := DB.Exec(ctx, query, panNumber, privyID)
	return err
}

func CreateTransaction(ctx context.Context, tx *models.Transaction) error {
	query := `
		INSERT INTO transactions
			(user_id, tx_signature, input_token, output_token, amount, tds_deducted, status)
		VALUES ($1, $2, $3, $4, $5, $6, 'PENDING')
		RETURNING id, created_at
	`

	return DB.QueryRow(
		ctx,
		query,
		tx.UserID,
		tx.TxSignature,
		tx.InputToken,
		tx.OutputToken,
		tx.Amount,
		tx.TDSDeducted,
	).Scan(&tx.ID, &tx.CreatedAt)
}

func UpdateTransactionStatus(ctx context.Context, txSig string, status string) error {
	query := `UPDATE transactions SET status = $1 WHERE tx_signature = $2`
	_, err := DB.Exec(ctx, query, status, txSig)
	return err
}

func GetTransactionsByUserID(ctx context.Context, userID int) ([]models.Transaction, error) {
	query := `
		SELECT id, tx_signature, input_token, output_token, amount, tds_deducted, status, created_at
		FROM transactions
		WHERE user_id = $1
		ORDER BY created_at DESC
		LIMIT 50
	`

	rows, err := DB.Query(ctx, query, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	txs := make([]models.Transaction, 0, 50)
	for rows.Next() {
		var tx models.Transaction
		if err := rows.Scan(
			&tx.ID,
			&tx.TxSignature,
			&tx.InputToken,
			&tx.OutputToken,
			&tx.Amount,
			&tx.TDSDeducted,
			&tx.Status,
			&tx.CreatedAt,
		); err != nil {
			return nil, err
		}
		txs = append(txs, tx)
	}

	if err := rows.Err(); err != nil {
		return nil, err
	}
	return txs, nil
}

func GetTransactionByID(ctx context.Context, id string, walletAddress string) (*models.Transaction, error) {
	query := `
		SELECT t.id, t.tx_signature, t.input_token, t.output_token, t.amount, t.tds_deducted, t.status, t.created_at
		FROM transactions t
		JOIN users u ON t.user_id = u.id
		WHERE t.id = $1 AND u.solana_wallet = $2
	`

	tx := &models.Transaction{}
	err := DB.QueryRow(ctx, query, id, walletAddress).Scan(
		&tx.ID,
		&tx.TxSignature,
		&tx.InputToken,
		&tx.OutputToken,
		&tx.Amount,
		&tx.TDSDeducted,
		&tx.Status,
		&tx.CreatedAt,
	)
	if err != nil {
		return nil, fmt.Errorf("transaction not found: %v", err)
	}
	return tx, nil
}
