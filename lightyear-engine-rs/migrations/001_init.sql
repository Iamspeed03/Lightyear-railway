-- Create the Users table
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    privy_id VARCHAR(255) UNIQUE NOT NULL,       -- Matches the user's Privy auth ID
    solana_wallet VARCHAR(255),                  -- Their connected or embedded wallet
    pan_number VARCHAR(10),                      -- For Indian KYC compliance
    kyc_verified BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Ensure all expected columns exist when upgrading an existing legacy database
ALTER TABLE users ADD COLUMN IF NOT EXISTS privy_id VARCHAR(255);
ALTER TABLE users ADD COLUMN IF NOT EXISTS solana_wallet VARCHAR(255);
ALTER TABLE users ADD COLUMN IF NOT EXISTS pan_number VARCHAR(10);
ALTER TABLE users ADD COLUMN IF NOT EXISTS kyc_verified BOOLEAN DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;

-- Safely backfill solana_wallet from legacy column names if present, and ensure privy_id uniqueness for ON CONFLICT
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'users' AND column_name = 'wallet_address'
    ) THEN
        UPDATE users SET solana_wallet = wallet_address WHERE solana_wallet IS NULL;
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'users' AND column_name = 'wallet'
    ) THEN
        UPDATE users SET solana_wallet = wallet WHERE solana_wallet IS NULL;
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'users' AND column_name = 'solana_address'
    ) THEN
        UPDATE users SET solana_wallet = solana_address WHERE solana_wallet IS NULL;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_index i
        JOIN pg_class c ON c.oid = i.indrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = i.indkey[0]
        WHERE n.nspname = current_schema()
          AND c.relname = 'users'
          AND i.indisunique
          AND i.indnatts = 1
          AND a.attname = 'privy_id'
    ) THEN
        CREATE UNIQUE INDEX IF NOT EXISTS idx_users_privy_id_unique ON users (privy_id);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_users_solana_wallet ON users (solana_wallet);

-- Create the Transactions table
CREATE TABLE IF NOT EXISTS transactions (
    id SERIAL PRIMARY KEY,
    user_id INTEGER REFERENCES users(id),        -- Links the trade to a specific user
    tx_signature VARCHAR(255) UNIQUE NOT NULL,   -- The Solana transaction hash
    input_token VARCHAR(255) NOT NULL,           -- e.g., 'SOL' or 'USDC'
    output_token VARCHAR(255) NOT NULL,
    amount NUMERIC NOT NULL,                     -- High precision numeric for swap amounts
    tds_deducted NUMERIC NOT NULL,               -- Informational 1% TDS estimate
    status VARCHAR(50) DEFAULT 'PENDING',        -- PENDING, SUCCESS, or FAILED
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE transactions ADD COLUMN IF NOT EXISTS user_id INTEGER;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS tx_signature VARCHAR(255);
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS input_token VARCHAR(255);
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS output_token VARCHAR(255);
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS amount NUMERIC;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS out_amount NUMERIC;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS route_summary TEXT;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS tds_deducted NUMERIC;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'PENDING';
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'transactions' AND column_name = 'signature'
    ) THEN
        UPDATE transactions SET tx_signature = signature WHERE tx_signature IS NULL;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_index i
        JOIN pg_class c ON c.oid = i.indrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = i.indkey[0]
        WHERE n.nspname = current_schema()
          AND c.relname = 'transactions'
          AND i.indisunique
          AND i.indnatts = 1
          AND a.attname = 'tx_signature'
    ) THEN
        CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_tx_signature_unique ON transactions (tx_signature);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_transactions_user_created ON transactions (user_id, created_at DESC);

-- Watchlists: starred Solana mints per wallet
CREATE TABLE IF NOT EXISTS watchlists (
    user_wallet TEXT NOT NULL,
    mint TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_wallet, mint)
);

ALTER TABLE watchlists ADD COLUMN IF NOT EXISTS user_wallet TEXT;
ALTER TABLE watchlists ADD COLUMN IF NOT EXISTS mint TEXT;
ALTER TABLE watchlists ADD COLUMN IF NOT EXISTS created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;

-- Execution Presets: P1 / P2 / P3 settings per wallet
CREATE TABLE IF NOT EXISTS trading_presets (
    user_wallet TEXT NOT NULL,
    preset_slot SMALLINT NOT NULL CHECK (preset_slot IN (1, 2, 3)),
    slippage_bps INT NOT NULL,
    max_priority_lamports BIGINT NOT NULL,
    quick_amounts_json TEXT NOT NULL,
    mev_guard BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_wallet, preset_slot)
);

ALTER TABLE trading_presets ADD COLUMN IF NOT EXISTS user_wallet TEXT;
ALTER TABLE trading_presets ADD COLUMN IF NOT EXISTS preset_slot SMALLINT;
ALTER TABLE trading_presets ADD COLUMN IF NOT EXISTS slippage_bps INT;
ALTER TABLE trading_presets ADD COLUMN IF NOT EXISTS max_priority_lamports BIGINT;
ALTER TABLE trading_presets ADD COLUMN IF NOT EXISTS quick_amounts_json TEXT;
ALTER TABLE trading_presets ADD COLUMN IF NOT EXISTS mev_guard BOOLEAN DEFAULT TRUE;
ALTER TABLE trading_presets ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;

-- Non-custodial Limit Orders
CREATE TABLE IF NOT EXISTS limit_orders (
    id TEXT PRIMARY KEY,
    user_wallet TEXT NOT NULL,
    side TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
    input_mint TEXT NOT NULL,
    output_mint TEXT NOT NULL,
    input_amount TEXT NOT NULL,
    target_price_usd DOUBLE PRECISION NOT NULL,
    slippage_bps INT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('open', 'triggered', 'executed', 'cancelled')),
    tx_signature TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE limit_orders ADD COLUMN IF NOT EXISTS id TEXT;
ALTER TABLE limit_orders ADD COLUMN IF NOT EXISTS user_wallet TEXT;
ALTER TABLE limit_orders ADD COLUMN IF NOT EXISTS side TEXT;
ALTER TABLE limit_orders ADD COLUMN IF NOT EXISTS input_mint TEXT;
ALTER TABLE limit_orders ADD COLUMN IF NOT EXISTS output_mint TEXT;
ALTER TABLE limit_orders ADD COLUMN IF NOT EXISTS input_amount TEXT;
ALTER TABLE limit_orders ADD COLUMN IF NOT EXISTS target_price_usd DOUBLE PRECISION;
ALTER TABLE limit_orders ADD COLUMN IF NOT EXISTS slippage_bps INT;
ALTER TABLE limit_orders ADD COLUMN IF NOT EXISTS status TEXT;
ALTER TABLE limit_orders ADD COLUMN IF NOT EXISTS tx_signature TEXT;
ALTER TABLE limit_orders ADD COLUMN IF NOT EXISTS created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE limit_orders ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX IF NOT EXISTS idx_limit_orders_wallet_status
    ON limit_orders (user_wallet, status, created_at DESC);
