#!/usr/bin/env bash
set -euo pipefail
work="$(mktemp -d)"
pid=""
cleanup() {
  if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  rm -rf "$work"
}
trap cleanup EXIT
node clawd-payout/local-validator.mjs prepare "$work/fixtures" > "$work/accounts"
args=()
while read -r address file; do args+=(--account "$address" "$file"); done < "$work/accounts"
solana-test-validator --reset --ledger "$work/ledger" --bind-address 127.0.0.1 --rpc-port 8899 --quiet "${args[@]}" > "$work/validator.log" 2>&1 &
pid=$!
if ! node clawd-payout/local-validator.mjs run clawd-payout-local-receipt.json; then
  tail -n 100 "$work/validator.log"
  exit 1
fi
