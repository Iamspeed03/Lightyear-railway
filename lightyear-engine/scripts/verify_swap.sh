#!/usr/bin/env bash
set -euo pipefail

# Reusable read-only swap dry-run & verification script for lightyear-engine.
# Reads DATABASE_URL and SOLANA_RPC_URL / HELIUS_API_KEY from environment, ../.env, or .env.
# Never signs or broadcasts transactions; cleans up temporary DB rows on exit.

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

export PORT="${VERIFY_PORT:-18080}"
export ALLOWED_ORIGINS="${ALLOWED_ORIGINS:-http://localhost:3000}"

TMP_DIR="$(mktemp -d)"
LOG_FILE="$TMP_DIR/server.log"
BIN_FILE="$TMP_DIR/engine-verify"
WALLET="${TEST_WALLET:-CvffA8FYWMZ7FTS7fFEjXt3tHmCHHai4N9rDYkFsn6qA}"
TEST_PRIVY="did:privy:verify_swap_dryrun_$(date +%s)"
TEST_SIG="verify_swap_dummy_sig_$(date +%s)"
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

go build -o "$BIN_FILE" ./cmd/api
"$BIN_FILE" >"$LOG_FILE" 2>&1 &
PID=$!

BASE="http://127.0.0.1:${PORT}"
for _ in {1..20}; do
  if curl -fsS "$BASE/health" >/dev/null 2>&1; then
    break
  fi
  sleep 0.5
done

echo "[1/5] Health & CORS preflight on :${PORT}..."
curl -fsS "$BASE/health" >/dev/null
curl -fsS -I -X OPTIONS -H "Origin: http://localhost:3000" -H "Access-Control-Request-Method: GET" "$BASE/api/quote" \
  | grep -qi "Access-Control-Allow-Origin: http://localhost:3000"

echo "[2/5] Quote & 1% TDS math (0.005 SOL -> USDC)..."
curl -fsS "$BASE/api/quote?inputMint=So11111111111111111111111111111111111111112&outputMint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v&amount=5000000" \
  > "$TMP_DIR/quote.json"

TDS_VAL=$(python3 - "$TMP_DIR/quote.json" <<'PY'
import json, sys
from decimal import Decimal, ROUND_DOWN
with open(sys.argv[1]) as f:
    d = json.load(f)
out_amt = Decimal(d["route_data"]["outAmount"])
tds = (out_amt * Decimal("0.01")).quantize(Decimal("1"), rounding=ROUND_DOWN)
net = out_amt - tds
assert str(tds) == d["compliance"]["tds_deducted"], "TDS mismatch"
assert str(net) == d["compliance"]["net_output"], "Net mismatch"
print(str(tds))
PY
)

echo "[3/5] Build unsigned swap transaction..."
python3 - "$TMP_DIR/quote.json" "$WALLET" <<'PY' \
  | curl -fsS -X POST -H "Content-Type: application/json" -d @- "$BASE/api/swap" > "$TMP_DIR/swap.json"
import json, sys
with open(sys.argv[1]) as f:
    d = json.load(f)
print(json.dumps({"userPublicKey": sys.argv[2], "quoteResponse": d["route_data"]}))
PY

echo "[4/5] Helius mainnet simulateTransaction (read-only)..."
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

echo "[5/5] DB logging, 409 replay protection, & graceful shutdown..."
curl -fsS -X POST -H "Content-Type: application/json" \
  -d "{\"privy_id\":\"$TEST_PRIVY\",\"solana_wallet\":\"$WALLET\",\"kyc_verified\":false}" \
  "$BASE/api/users" >/dev/null

STATUS1=$(curl -sS -o /dev/null -w "%{http_code}" -X POST -H "Content-Type: application/json" \
  -d "{\"tx_signature\":\"$TEST_SIG\",\"user_wallet\":\"$WALLET\",\"input_token\":\"SOL\",\"output_token\":\"USDC\",\"amount\":\"5000000\",\"tds_deducted\":\"$TDS_VAL\"}" \
  "$BASE/api/transactions")
[[ "$STATUS1" == "201" ]]

STATUS2=$(curl -sS -o /dev/null -w "%{http_code}" -X POST -H "Content-Type: application/json" \
  -d "{\"tx_signature\":\"$TEST_SIG\",\"user_wallet\":\"$WALLET\",\"input_token\":\"SOL\",\"output_token\":\"USDC\",\"amount\":\"5000000\",\"tds_deducted\":\"$TDS_VAL\"}" \
  "$BASE/api/transactions")
[[ "$STATUS2" == "409" ]]

curl -fsS "$BASE/api/transactions?wallet=$WALLET" | grep -q "$TEST_SIG"
echo "All swap verification checks passed!"
