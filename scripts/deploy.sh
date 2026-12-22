#!/usr/bin/env bash
# Deploys the contracts to Stellar's test network with a new throwaway key, and prints their
# addresses as JSON. No contract has an owner, so nothing needs the key afterwards.
set -euo pipefail
cd "$(dirname "$0")/.."

POOL=CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF      # Blend, TestnetV2
DOLLARS=CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU   # Blend's test USDC
XLM=CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC
REFLECTOR=CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63 # prices from exchanges

export STELLAR_NETWORK=testnet STELLAR_ACCOUNT=kept-deployer
stellar keys generate "$STELLAR_ACCOUNT" --fund --overwrite >&2
code() { stellar contract upload --wasm "target/wasm32v1-none/release/$1.wasm"; }
deploy() { local name=$1; shift; stellar contract deploy --wasm "target/wasm32v1-none/release/$name.wasm" "$@"; }

MAIL=$(deploy mail)
FEED=$(deploy practice_price -- --feed "$REFLECTOR" --asset '{"Other":"XLM"}')
BANK=$(deploy practice_dollars -- --dollars "$DOLLARS")
PAYMENT_CODE=$(code payment)
DESK=$(deploy desk -- --payment "$PAYMENT_CODE" --setup "{
  \"pool\": \"$POOL\", \"dollars\": \"$DOLLARS\", \"xlm\": \"$XLM\",
  \"feed\": \"$FEED\", \"price_of\": \"Payer\", \"mail\": \"$MAIL\" }")

jq -n --arg desk "$DESK" --arg mail "$MAIL" --arg feed "$FEED" --arg bank "$BANK" --arg paymentCode "$PAYMENT_CODE" \
  --arg pool "$POOL" --arg dollars "$DOLLARS" --arg xlm "$XLM" --arg reflector "$REFLECTOR" \
  '{$desk, $mail, $feed, $bank, $paymentCode, $pool, $dollars, $xlm, $reflector}'
