#!/usr/bin/env bash
set -euo pipefail

# Reusable read-only swap dry-run & verification script for lightyear-engine-rs.
# Loads ../.env then .env without printing secrets, runs on isolated port 18081,
# uses read-only simulateTransaction only, and cleans up synthetic DB rows on exit.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENGINE_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$ENGINE_DIR"

if [[ -f "../.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "../.env"
  set +a
fi

if [[ -f ".env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source ".env"
  set +a
fi

: "${DATABASE_URL:?DATABASE_URL must be set in environment or .env}"
RPC_URL="${SOLANA_RPC_URL:-}"
if [[ -z "$RPC_URL" && -n "${HELIUS_API_KEY:-}" ]]; then
  RPC_URL="https://mainnet.helius-rpc.com/?api-key=${HELIUS_API_KEY}"
fi
: "${RPC_URL:?Set SOLANA_RPC_URL or HELIUS_API_KEY in environment or .env}"

export PORT="${VERIFY_PORT:-18081}"
export ALLOWED_ORIGINS="${ALLOWED_ORIGINS:-http://localhost:3000}"
export ADMIN_SECRET="${ADMIN_SECRET:-verify_rs_ephemeral_admin_guard}"

TMP_DIR="$(mktemp -d)"
LOG_FILE="$TMP_DIR/server.log"
WALLET="${TEST_WALLET:-CvffA8FYWMZ7FTS7fFEjXt3tHmCHHai4N9rDYkFsn6qA}"
UNKNOWN_WALLET="UnknownWalletRsVerify11111111111111111111111"
TEST_PRIVY="did:privy:verify_swap_rs_$(date +%s)"
TEST_SIG="verify_swap_rs_dummy_sig_$(date +%s)"
PID=""

cleanup() {
  if [[ -n "$PID" ]] && kill -0 "$PID" 2>/dev/null; then
    kill -TERM "$PID"
    wait "$PID" || true
  fi
  if command -v psql >/dev/null 2>&1; then
    psql "$DATABASE_URL" -q -c "DELETE FROM transactions WHERE tx_signature = '$TEST_SIG';" >/dev/null 2>&1 || true
    psql "$DATABASE_URL" -q -c "DELETE FROM users WHERE privy_id = '$TEST_PRIVY';" >/dev/null 2>&1 || true
  fi
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

cargo build --release --offline >/dev/null 2>&1 || cargo build --release >/dev/null
./target/release/lightyear-engine-rs >"$LOG_FILE" 2>&1 &
PID=$!

BASE="http://127.0.0.1:${PORT}"
for _ in {1..30}; do
  if curl --noproxy 127.0.0.1 -fsS "$BASE/health" >/dev/null 2>&1; then
    break
  fi
  sleep 0.25
done

echo "[1/6] Health & CORS preflight on :${PORT}..."
HEALTH_BODY="$(curl --noproxy 127.0.0.1 -fsS "$BASE/health")"
[[ "$HEALTH_BODY" == "Lightyear Engine is online and ready for liftoff 🚀" ]]
curl --noproxy 127.0.0.1 -fsS -I -X OPTIONS \
  -H "Origin: http://localhost:3000" \
  -H "Access-Control-Request-Method: GET" \
  "$BASE/api/quote" \
  | grep -qi "Access-Control-Allow-Origin: http://localhost:3000"

echo "[2/6] Quote & 1% TDS math (5000000 lamports SOL -> USDC)..."
curl --noproxy 127.0.0.1 -fsS \
  "$BASE/api/quote?inputMint=So11111111111111111111111111111111111111112&outputMint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v&amount=5000000" \
  > "$TMP_DIR/quote.json"

TDS_VAL=$(python3 - "$TMP_DIR/quote.json" <<'PY'
import json, sys
from decimal import Decimal, ROUND_DOWN
with open(sys.argv[1]) as f:
    d = json.load(f)
out_amt = Decimal(d["route_data"]["outAmount"])
tds = (out_amt * Decimal("0.01")).quantize(Decimal("1"), rounding=ROUND_DOWN)
net = out_amt - tds
assert d["compliance"]["tax_rate"] == "1.00%", "tax_rate mismatch"
assert str(tds) == d["compliance"]["tds_deducted"], "TDS mismatch"
assert str(net) == d["compliance"]["net_output"], "Net mismatch"
print(str(tds))
PY
)

echo "[3/6] Build unsigned swap transaction..."
python3 - "$TMP_DIR/quote.json" "$WALLET" <<'PY' \
  | curl --noproxy 127.0.0.1 -fsS -X POST -H "Content-Type: application/json" -d @- "$BASE/api/swap" > "$TMP_DIR/swap.json"
import json, sys
with open(sys.argv[1]) as f:
    d = json.load(f)
print(json.dumps({"userPublicKey": sys.argv[2], "quoteResponse": d["route_data"]}))
PY

echo "[4/6] Helius mainnet simulateTransaction (read-only)..."
python3 - "$TMP_DIR/swap.json" <<'PY' \
  | curl -fsS -X POST -H "Content-Type: application/json" -d @- "$RPC_URL" > "$TMP_DIR/sim.json"
import json, sys
with open(sys.argv[1]) as f:
    tx_b64 = json.load(f)["swapTransaction"]
assert len(tx_b64) > 0
print(json.dumps({
    "jsonrpc": "2.0",
    "id": 1,
    "method": "simulateTransaction",
    "params": [tx_b64, {"encoding": "base64", "sigVerify": False, "replaceRecentBlockhash": True}],
}))
PY

python3 - "$TMP_DIR/sim.json" <<'PY'
import json, sys
with open(sys.argv[1]) as f:
    d = json.load(f)
val = d["result"]["value"]
assert val["err"] is None, f"Simulation error: {val['err']}"
print(f"Simulation OK (err=null, unitsConsumed={val.get('unitsConsumed')})")
PY

echo "[5/6] Users, transactions (201/409/200 []/known), and admin auth guard (401)..."
curl --noproxy 127.0.0.1 -fsS -X POST -H "Content-Type: application/json" \
  -d "{\"privy_id\":\"$TEST_PRIVY\",\"solana_wallet\":\"$WALLET\",\"kyc_verified\":false}" \
  "$BASE/api/users" >/dev/null

STATUS1=$(curl --noproxy 127.0.0.1 -sS -o /dev/null -w "%{http_code}" -X POST -H "Content-Type: application/json" \
  -d "{\"tx_signature\":\"$TEST_SIG\",\"user_wallet\":\"$WALLET\",\"input_token\":\"SOL\",\"output_token\":\"USDC\",\"amount\":\"5000000\",\"tds_deducted\":\"$TDS_VAL\"}" \
  "$BASE/api/transactions")
[[ "$STATUS1" == "201" ]]

STATUS2=$(curl --noproxy 127.0.0.1 -sS -o /dev/null -w "%{http_code}" -X POST -H "Content-Type: application/json" \
  -d "{\"tx_signature\":\"$TEST_SIG\",\"user_wallet\":\"$WALLET\",\"input_token\":\"SOL\",\"output_token\":\"USDC\",\"amount\":\"5000000\",\"tds_deducted\":\"$TDS_VAL\"}" \
  "$BASE/api/transactions")
[[ "$STATUS2" == "409" ]]

UNKNOWN_BODY="$(curl --noproxy 127.0.0.1 -fsS "$BASE/api/transactions?wallet=$UNKNOWN_WALLET")"
[[ "$UNKNOWN_BODY" == "[]" ]]

curl --noproxy 127.0.0.1 -fsS "$BASE/api/transactions?wallet=$WALLET" | grep -q "$TEST_SIG"

ADMIN_STATUS=$(curl --noproxy 127.0.0.1 -sS -o /dev/null -w "%{http_code}" -X POST \
  -H "Content-Type: application/json" \
  -d "{\"privy_id\":\"$TEST_PRIVY\",\"pan_number\":\"ABCDE1234F\"}" \
  "$BASE/api/admin/kyc/approve")
[[ "$ADMIN_STATUS" == "401" ]]

echo "[6/6] Clean SIGTERM drain..."
kill -TERM "$PID"
wait "$PID"
EXIT_CODE=$?
PID=""
[[ "$EXIT_CODE" -eq 0 ]]

echo "All Rust engine verification checks passed!"
