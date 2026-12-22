#!/usr/bin/env bash
# Deploys the trading contract, which stands apart from the payments. Its markets are the ones in
# `deployments/markets.json`. Prints the new addresses, for `deployments/testnet.json`. Its pool starts
# empty, and `npm run ready` in `web` fills it.
set -euo pipefail
cd "$(dirname "$0")/.."

COINS=CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63      # Reflector, prices from exchanges
CURRENCIES=CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W # Reflector, exchange rates and gold
DOLLARS=$(jq -r .dollars deployments/testnet.json)

export STELLAR_NETWORK=testnet
deploy() {
  local name=$1; shift
  stellar keys generate "$name" --fund --overwrite >&2
  stellar contract deploy --source "$name" --wasm "target/wasm32v1-none/release/$name.wasm" "$@"
}

MOVES=$(deploy practice_moves)
# Amounts have 7 decimals, and fees are in thousandths of a percent.
SETUP=$(jq -c --arg coins "$COINS" --arg currencies "$CURRENCIES" --arg dollars "$DOLLARS" --arg moves "$MOVES" '
  { $dollars, practice: $moves, markets: map({ key: .symbol, value: {
      feed: (if .group == "Coins" then $coins else $currencies end),
      most: (.most * 10000000 | tostring), fee: (.fee * 1000 | round | tostring) } }) | from_entries }' deployments/markets.json)
TRADING=$(deploy trading -- --setup "$SETUP")
jq -n --arg trading "$TRADING" --arg moves "$MOVES" '{$trading, $moves}'
