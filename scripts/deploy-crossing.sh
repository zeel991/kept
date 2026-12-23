#!/usr/bin/env bash
# Deploys the contract that pays an address on another chain through Circle's CCTP, and prints its
# address as JSON. It pays from the trading contract and the seller in deployments/testnet.json.
set -euo pipefail
cd "$(dirname "$0")/.."

USDC=CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA       # Circle's test USDC
MESSENGER=CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP  # Circle's TokenMessengerMinter, domain 27

export STELLAR_NETWORK=testnet
known() { jq -er ".$1" deployments/testnet.json; }
stellar keys generate crossing --fund --overwrite >&2
# At most $100 a payment.
SETUP=$(jq -cn --arg dollars "$(known dollars)" --arg usdc "$USDC" --arg messenger "$MESSENGER" \
  --arg trading "$(known trading)" --arg seller "$(known seller)" \
  '{$dollars, $usdc, $messenger, $trading, $seller, most: "1000000000"}')
CROSSING=$(stellar contract deploy --source crossing --wasm target/wasm32v1-none/release/crossing.wasm -- --setup "$SETUP")
jq -n --arg crossing "$CROSSING" --arg usdc "$USDC" --arg messenger "$MESSENGER" '{$crossing, $usdc, $messenger}'
