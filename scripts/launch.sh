#!/usr/bin/env bash
# Puts Pata's contracts on Stellar's real network, or rehearses that on the test network.
#
#   scripts/launch.sh rehearsal          the same steps on the test network, with throwaway keys
#   scripts/launch.sh mainnet --dry-run  what storing the code would cost. Signs and sends nothing
#   ACCOUNT=<name> GUARDIAN=<address> scripts/launch.sh mainnet
#
# ACCOUNT is a key that you have added to the Stellar CLI yourself (`stellar keys add`, or a Ledger).
# It only pays, and nothing needs it afterwards. GUARDIAN can stop new payments and set how large
# they may be, and nothing else: it can't touch open payments or money. Keep its key apart from
# ACCOUNT, on a Ledger or behind several signers. At launch a payment may carry $500, and all of
# them together $5,000.
set -euo pipefail
cd "$(dirname "$0")/.."

WHERE=${1:?rehearsal or mainnet}
FILE=deployments/$WHERE.json
known() { jq -er ".$1" "$FILE"; }
wasm() { echo "target/wasm32v1-none/release/$1.wasm"; }

case $WHERE in
  mainnet)
    export STELLAR_RPC_URL=${RPC:-https://mainnet.sorobanrpc.com}
    export STELLAR_NETWORK_PASSPHRASE='Public Global Stellar Network ; September 2015'
    ;;
  rehearsal) export STELLAR_NETWORK=testnet ;;
  *) echo "Unknown network: $WHERE" >&2; exit 1 ;;
esac

if [ "${2:-}" = --dry-run ]; then
  # Any account will do for a trial run, and nobody signs. This one issues the dollars.
  PAYER=GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN
  for name in mail pool_seller payment desk; do
    fee=$(stellar contract upload --source-account "$PAYER" --wasm "$(wasm $name)" --build-only |
      stellar tx simulate --source-account "$PAYER" | stellar tx decode | jq '.tx.tx.fee')
    echo "$name: $(jq -n "$fee / 10000000") XLM"
  done
  exit
fi

if [ "$WHERE" = mainnet ]; then
  : "${ACCOUNT:?The name of the key in your Stellar CLI that pays}"
  echo "This spends real XLM of $(stellar keys address "$ACCOUNT"). The contracts can't be changed afterwards."
  read -rp 'Type LAUNCH to go on: ' answer
  [ "$answer" = LAUNCH ] || exit 1
fi
# On the test network, storing code can take most of what a new account gets, so each one pays for one.
payer() {
  [ "$WHERE" = mainnet ] && { echo "$ACCOUNT"; return; }
  stellar keys generate "$1" --fund --overwrite >&2
  echo "$1"
}
deploy() {
  local name=$1; shift
  stellar contract deploy --source-account "$(payer "$name")" --wasm "$(wasm "$name")" "$@"
}

MAIL=$(deploy mail)
SELLER=$(deploy pool_seller -- --pool "$(known exchange)" --xlm "$(known xlm)" --dollars "$(known dollars)")
PAYMENT_CODE=$(stellar contract upload --source-account "$(payer payment)" --wasm "$(wasm payment)")
if [ "$WHERE" = mainnet ]; then
  : "${GUARDIAN:?The address that can stop new payments}"
else
  GUARDIAN=$(stellar keys generate guardian --fund --overwrite >&2; stellar keys address guardian)
fi
RULES=$(jq -nc --arg guardian "$GUARDIAN" '{$guardian, paused: false, most_each: "5000000000", most_total: "50000000000"}')
DESK=$(deploy desk -- --payment "$PAYMENT_CODE" --rules "$RULES" --setup "$(jq -c --arg mail "$MAIL" --arg seller "$SELLER" \
  '{pool, dollars, xlm, feed: .reflector, price_of: {Asset: {Other: "XLM"}}, $mail, $seller}' "$FILE")")

jq --arg desk "$DESK" --arg mail "$MAIL" --arg seller "$SELLER" --arg paymentCode "$PAYMENT_CODE" --arg guardian "$GUARDIAN" \
  '. + {$desk, $mail, $seller, $paymentCode, $guardian}' "$FILE" | tee "$FILE.new"
mv "$FILE.new" "$FILE"
if [ "$WHERE" = rehearsal ]; then
  # The guardian stops new payments and lets them start again, as it would on the real network.
  stellar contract invoke --id "$DESK" --source-account guardian -- pause --paused true >&2
  jq -e '.paused == true' <<<"$(stellar contract invoke --id "$DESK" --source-account guardian --send=no -- rules)" >/dev/null
  stellar contract invoke --id "$DESK" --source-account guardian -- pause --paused false >&2
  echo "The guardian stopped new payments, and let them start again." >&2
fi
echo "Written to $FILE. Build the app with VITE_NETWORK=$([ "$WHERE" = mainnet ] && echo real || echo rehearsal)." >&2
