-- Create the Users table
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    privy_id VARCHAR(255) UNIQUE NOT NULL,       -- Matches the user's Privy auth ID
    solana_wallet VARCHAR(255),                  -- Their connected or embedded wallet
    pan_number VARCHAR(10),                      -- For Indian KYC compliance
    kyc_verified BOOLEAN DEFAULT FALSE,          
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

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

ALTER TABLE transactions ADD COLUMN IF NOT EXISTS out_amount NUMERIC;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS route_summary TEXT;

CREATE INDEX IF NOT EXISTS idx_users_solana_wallet ON users (solana_wallet);
CREATE INDEX IF NOT EXISTS idx_transactions_user_created ON transactions (user_id, created_at DESC);

-- Watchlists: starred Solana mints per wallet
CREATE TABLE IF NOT EXISTS watchlists (
    user_wallet TEXT NOT NULL,
    mint TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_wallet, mint)
);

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

CREATE INDEX IF NOT EXISTS idx_limit_orders_wallet_status
    ON limit_orders (user_wallet, status, created_at DESC);
