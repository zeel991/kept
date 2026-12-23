#!/usr/bin/env bash
# Deploys the contracts to Stellar's test network with new throwaway keys, and prints their
# addresses as JSON. `scripts/deploy.sh desk` replaces only the desk, the payment code and the mail
# reader.
# Only the desk's guardian has a say afterwards, and only over new payments: it
# can stop them and set how large they may be. On the test network it is a throwaway key too.
set -euo pipefail
cd "$(dirname "$0")/.."

POOL=CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF      # Blend, TestnetV2
DOLLARS=CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU   # Blend's test USDC
XLM=CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC
SOROSWAP=CCJUD55AG6W5HAI5LRVNKAE5WDP5XGZBUDS5WNTIVDU7O264UZZE7BRD  # its router, from soroswap/core
REFLECTOR=CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63 # prices from exchanges

export STELLAR_NETWORK=testnet
# Storing code can take most of the 10,000 XLM that a new account gets, so each one pays for one.
new_account() { stellar keys generate "$1" --fund --overwrite >&2; }
code() { new_account "$1"; stellar contract upload --source "$1" --wasm "target/wasm32v1-none/release/$1.wasm"; }
deploy() {
  local name=$1; shift
  new_account "$name"
  stellar contract deploy --source "$name" --wasm "target/wasm32v1-none/release/$name.wasm" "$@"
}

if [ "${1:-}" = desk ]; then
  # Only a new desk and payment code. The practice price, market and seller stay, with their money.
  known() { jq -er ".$1" deployments/testnet.json; }
  MAIL=$(deploy mail) FEED=$(known feed) SELLER=$(known seller) MARKET=$(known market)
else
  MAIL=$(deploy mail)
  FEED=$(deploy practice_price -- --feed "$REFLECTOR" --asset '{"Other":"XLM"}')
  SELLER=$(deploy seller -- --router "$SOROSWAP" --xlm "$XLM" --dollars "$DOLLARS")
  MARKET=$(deploy practice_market -- --dollars "$DOLLARS" --xlm "$XLM" --feed "$FEED")
fi
PAYMENT_CODE=$(code payment)
new_account guardian
GUARDIAN=$(stellar keys address guardian)
# $1,000 a payment, and practice money without end.
RULES="{\"guardian\": \"$GUARDIAN\", \"paused\": false, \"most_each\": \"10000000000\", \"most_total\": \"100000000000000000\"}"
DESK=$(deploy desk -- --payment "$PAYMENT_CODE" --rules "$RULES" --setup "{
  \"pool\": \"$POOL\", \"dollars\": \"$DOLLARS\", \"xlm\": \"$XLM\",
  \"feed\": \"$FEED\", \"price_of\": \"Payer\", \"mail\": \"$MAIL\",
  \"seller\": \"$SELLER\" }")

jq -n --arg desk "$DESK" --arg mail "$MAIL" --arg feed "$FEED" --arg soroswap "$SOROSWAP" --arg seller "$SELLER" --arg market "$MARKET" --arg paymentCode "$PAYMENT_CODE" --arg guardian "$GUARDIAN" \
  --arg pool "$POOL" --arg dollars "$DOLLARS" --arg xlm "$XLM" --arg reflector "$REFLECTOR" \
  '{$desk, $mail, $feed, $soroswap, $seller, $market, $paymentCode, $guardian, $pool, $dollars, $xlm, $reflector}'
