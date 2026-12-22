# For coding agents

Run the app with `npm start`. It needs Node 22.12+ and nothing else: no keys, no `.env`, no wallet.
It uses contracts that are already on Stellar's test network (`deployments/testnet.json`).

Check your work with `npm test`, which also needs Rust and the Stellar CLI 30. The build has to run
before the Rust tests, because `contracts/desk/tests` loads the compiled payment contract.

- `contracts/` has the Soroban contracts, `crates/` what they share, and `examples/` how another app can use
  the email check. Start at
  `contracts/payment/src/lib.rs`.
- `web/src/lib/chain.ts` talks to the network, and `web/src/lib/trading.ts` does so for
  the market of our own. What a trade is worth there has to follow `contracts/trading/src/price.rs`. `web/src/lib/market.ts` decides whether
  Soroswap or the practice market takes a trade. `web/src/mail/` rebuilds the bytes
  that an email provider signed.
- `web/src/mail/address.ts` and `crates/dkim/src/address.rs` have to follow the same rules.
- `scripts/deploy.sh` deploys the payments with throwaway keys, and `scripts/deploy-trading.sh` the trades. After that, `npm --prefix web run ready` and
  `scripts/keep-code.sh 49` pay the test network to keep it for seven weeks, in place of one.
