#!/usr/bin/env bash
# Pays for the test network to keep our code for `$1` days, in weekly steps from `$2` days on. `stellar contract build`
# has to run first. A step for one contract can cost thousands of test XLM, so each has its own account.
set -euo pipefail
cd "$(dirname "$0")/.."
export STELLAR_NETWORK=testnet

for days in $(seq "${2:-14}" 7 "$1"); do
  for name in payment mail desk practice_price practice_market seller trading practice_moves crossing; do
    stellar keys generate "$name" --fund --overwrite
    stellar contract extend --source "$name" --wasm "target/wasm32v1-none/release/$name.wasm" \
      --ledgers-to-extend $((days * 24 * 3600 / 5)) --durability persistent
  done
done
