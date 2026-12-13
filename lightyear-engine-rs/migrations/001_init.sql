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
