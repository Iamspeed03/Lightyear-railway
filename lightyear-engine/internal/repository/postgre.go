package repository

import (
	"context"
	"errors"
	"fmt"
	"os"
	"time"

	"github.com/Iamspeed03/engine/internal/models"
	"github.com/Iamspeed03/engine/migrations"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	dbInitTimeout  = 15 * time.Second
	dbQueryTimeout = 5 * time.Second
)

var (
	DB           *pgxpool.Pool
	ErrNotFound  = errors.New("record not found")
	ErrDuplicate = errors.New("duplicate record")
)

func withDBTimeout(ctx context.Context) (context.Context, context.CancelFunc) {
	if ctx == nil {
		ctx = context.Background()
	}
	return context.WithTimeout(ctx, dbQueryTimeout)
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

func InitDB() error {
	dbURL := os.Getenv("DATABASE_URL")
	if dbURL == "" {
		return fmt.Errorf("DATABASE_URL environment variable is not set")
	}

	poolCfg, err := pgxpool.ParseConfig(dbURL)
	if err != nil {
		return fmt.Errorf("invalid DATABASE_URL: %w", err)
	}
	poolCfg.ConnConfig.ConnectTimeout = 10 * time.Second
	poolCfg.MaxConns = 15
	poolCfg.MinConns = 2
	poolCfg.MaxConnLifetime = 30 * time.Minute
	poolCfg.MaxConnIdleTime = 5 * time.Minute
	poolCfg.HealthCheckPeriod = 1 * time.Minute

	ctx, cancel := context.WithTimeout(context.Background(), dbInitTimeout)
	defer cancel()

	pool, err := pgxpool.NewWithConfig(ctx, poolCfg)
	if err != nil {
		return fmt.Errorf("unable to connect to database: %w", err)
	}

	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return fmt.Errorf("database is not responding: %w", err)
	}

	fmt.Println("Successfully connected to the PostgreSQL database! 🐘")

	schema := migrations.InitSQL
	if schema == "" {
		schemaBytes, err := os.ReadFile("migrations/001_init.sql")
		if err != nil {
			pool.Close()
			return fmt.Errorf("failed to read migration: %w", err)
		}
		schema = string(schemaBytes)
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		pool.Close()
		return fmt.Errorf("failed to begin migration: %w", err)
	}

	if _, err := tx.Exec(ctx, schema); err != nil {
		_ = tx.Rollback(ctx)
		pool.Close()
		return fmt.Errorf("migration failed: %w", err)
	}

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
	qCtx, cancel := withDBTimeout(ctx)
	defer cancel()

	query := `
		INSERT INTO users (privy_id, solana_wallet, kyc_verified)
		VALUES ($1, $2, $3)
		ON CONFLICT (privy_id)
		DO UPDATE SET solana_wallet = EXCLUDED.solana_wallet
		RETURNING id, created_at, COALESCE(pan_number, ''), COALESCE(kyc_verified, false)
	`

	return DB.QueryRow(
		qCtx,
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
	qCtx, cancel := withDBTimeout(ctx)
	defer cancel()

	query := `
		UPDATE users
		SET pan_number = $1, kyc_verified = true
		WHERE privy_id = $2
	`

	commandTag, err := DB.Exec(qCtx, query, panNumber, privyID)
	if err != nil {
		return fmt.Errorf("failed to update KYC status: %w", err)
	}
	if commandTag.RowsAffected() == 0 {
		return fmt.Errorf("no user found with privy_id %s: %w", privyID, ErrNotFound)
	}
	return nil
}

func GetUserByWallet(ctx context.Context, walletAddress string) (*models.User, error) {
	qCtx, cancel := withDBTimeout(ctx)
	defer cancel()

	query := `
		SELECT id, privy_id, COALESCE(solana_wallet, ''), COALESCE(pan_number, ''), COALESCE(kyc_verified, false), created_at
		FROM users
		WHERE solana_wallet = $1
		LIMIT 1
	`

	user := &models.User{}
	err := DB.QueryRow(qCtx, query, walletAddress).Scan(
		&user.ID,
		&user.PrivyID,
		&user.SolanaWallet,
		&user.PanNumber,
		&user.KYCVerified,
		&user.CreatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, fmt.Errorf("user not found for wallet %s: %w", walletAddress, ErrNotFound)
		}
		return nil, fmt.Errorf("failed to query user by wallet: %w", err)
	}
	return user, nil
}

func GetUserByPrivyID(ctx context.Context, privyID string) (*models.User, error) {
	qCtx, cancel := withDBTimeout(ctx)
	defer cancel()

	query := `
		SELECT id, privy_id, COALESCE(solana_wallet, ''), COALESCE(pan_number, ''), COALESCE(kyc_verified, false), created_at
		FROM users
		WHERE privy_id = $1
		LIMIT 1
	`

	user := &models.User{}
	err := DB.QueryRow(qCtx, query, privyID).Scan(
		&user.ID,
		&user.PrivyID,
		&user.SolanaWallet,
		&user.PanNumber,
		&user.KYCVerified,
		&user.CreatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, fmt.Errorf("user not found for privy_id %s: %w", privyID, ErrNotFound)
		}
		return nil, fmt.Errorf("failed to query user by privy_id: %w", err)
	}
	return user, nil
}

func SubmitKYC(ctx context.Context, privyID string, panNumber string) error {
	qCtx, cancel := withDBTimeout(ctx)
	defer cancel()

	query := `UPDATE users SET pan_number = $1 WHERE privy_id = $2`
	commandTag, err := DB.Exec(qCtx, query, panNumber, privyID)
	if err != nil {
		return fmt.Errorf("failed to submit KYC: %w", err)
	}
	if commandTag.RowsAffected() == 0 {
		return fmt.Errorf("no user found with privy_id %s: %w", privyID, ErrNotFound)
	}
	return nil
}

func CreateTransaction(ctx context.Context, tx *models.Transaction) error {
	qCtx, cancel := withDBTimeout(ctx)
	defer cancel()

	query := `
		INSERT INTO transactions
			(user_id, tx_signature, input_token, output_token, amount, tds_deducted, status)
		VALUES ($1, $2, $3, $4, $5, $6, 'PENDING')
		RETURNING id, created_at
	`

	err := DB.QueryRow(
		qCtx,
		query,
		tx.UserID,
		tx.TxSignature,
		tx.InputToken,
		tx.OutputToken,
		tx.Amount,
		tx.TDSDeducted,
	).Scan(&tx.ID, &tx.CreatedAt)
	if err != nil {
		if isUniqueViolation(err) {
			return fmt.Errorf("transaction signature already exists: %w", ErrDuplicate)
		}
		return fmt.Errorf("failed to create transaction: %w", err)
	}
	return nil
}

func UpdateTransactionStatus(ctx context.Context, txSig string, status string) error {
	qCtx, cancel := withDBTimeout(ctx)
	defer cancel()

	query := `UPDATE transactions SET status = $1 WHERE tx_signature = $2`
	_, err := DB.Exec(qCtx, query, status, txSig)
	return err
}

func GetTransactionsByUserID(ctx context.Context, userID int) ([]models.Transaction, error) {
	qCtx, cancel := withDBTimeout(ctx)
	defer cancel()

	query := `
		SELECT id, COALESCE(user_id, 0), tx_signature, input_token, output_token, amount::text, tds_deducted::text, COALESCE(status, 'PENDING'), created_at
		FROM transactions
		WHERE user_id = $1
		ORDER BY created_at DESC
		LIMIT 50
	`

	rows, err := DB.Query(qCtx, query, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	txs := make([]models.Transaction, 0, 50)
	for rows.Next() {
		var tx models.Transaction
		if err := rows.Scan(
			&tx.ID,
			&tx.UserID,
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
	qCtx, cancel := withDBTimeout(ctx)
	defer cancel()

	query := `
		SELECT t.id, COALESCE(t.user_id, 0), t.tx_signature, t.input_token, t.output_token, t.amount::text, t.tds_deducted::text, COALESCE(t.status, 'PENDING'), t.created_at
		FROM transactions t
		JOIN users u ON t.user_id = u.id
		WHERE t.id = $1 AND u.solana_wallet = $2
	`

	tx := &models.Transaction{}
	err := DB.QueryRow(qCtx, query, id, walletAddress).Scan(
		&tx.ID,
		&tx.UserID,
		&tx.TxSignature,
		&tx.InputToken,
		&tx.OutputToken,
		&tx.Amount,
		&tx.TDSDeducted,
		&tx.Status,
		&tx.CreatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, fmt.Errorf("transaction not found: %w", ErrNotFound)
		}
		return nil, fmt.Errorf("failed to query transaction: %w", err)
	}
	return tx, nil
}
