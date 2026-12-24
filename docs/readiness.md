# Ready for the real network?

Not yet. Pata has had no outside audit and no legal advice, and both come before real money. This page
lists what a launch needs, where each part stands, and what shows it. Read on December 23, 2026.

We think the code is ready to hand to an outside auditor: every attack that we and a second reader could
find has a test, the tests pass, the known checking tools have run, and the launch has been rehearsed. An
auditor would decide whether that is so.

| What a launch needs | Where it stands | What shows it |
| --- | --- | --- |
| An outside audit | **Not done.** | Who would do it, and when, is open. |
| Legal advice, for each country | **Not done.** The trades come out of the real build until there is an answer. | [mainnet.md](mainnet.md) |
| A list of attacks, each tried | Done. One serious hole and eight smaller ones were found and fixed. | [security.md](security.md) |
| Contract tests | 94 pass, 9 of them added for the attacks above. | `cargo test --workspace`, run on every push |
| The contracts on a copy of the real network | Blend's real pool lends, Reflector's real price, and sales on the real Aquarius for up to $5,000. | `cargo test -p real-network -- --ignored` |
| The app's own tests | Unit, network and browser tests, against the contracts on the test network. | `npm test`, `npm run test:network`, `npm run test:app` |
| Known checking tools | Clippy on every push. Cargo audit, cargo deny and CoinFabrik's Scout for Soroban run from `tools.yml`. | See [What the tools found](#what-the-tools-found) |
| Keys | The key that pays for the launch can do nothing afterwards. The guardian's key can only stop new payments and set their size, and should be a Ledger or several signers. Keepers' keys only pay fees. No contract can be upgraded, so there is no key for that. | `scripts/launch.sh`, [desk](../contracts/desk/src/lib.rs) |
| Limits at the start | $500 for one payment, $5,000 for all of them together, enforced by the desk. | `the_guardian_can_stop_new_payments_but_not_the_ones_that_are_open` |
| A pause that never locks money | The guardian stops new payments. Open ones can still be collected, taken back, settled and closed. | The same test, and the rehearsal, which stops and starts payments on the test network |
| A launch rehearsal | `scripts/launch.sh rehearsal` runs every step of the launch on the test network, the guardian's pause included. | [rehearsal.json](../deployments/rehearsal.json) |
| Someone to sell at the limits | The keeper finds every open payment and sells at a limit. Anyone can, so more than one should run, in different hands. | `npm run test:keeper` |
| Watching it | **Partly.** The keeper logs every payment that it looks at. Alarms aren't built: for Blend's free dollars, Reflector's last price, the keepers' fees and loans near a limit. | |
| When a server fails | The RPC server: the app can't send, and nothing is lost. A keeper: loans wait at a limit, anyone can settle them, and the 8% of room above Blend's own line is the last guard. The claim inbox: a claim waits, and a saved email can be handed over in the app. | [security.md](security.md) |
| Costs | Storing the code: 86 XLM, from a dry run against the real network on December 22. A Blend loan: 0.16 XLM in a trial run. Fees for keepers on top. | `scripts/launch.sh mainnet --dry-run` |
| Paying a handle on X | A real account email from X passes the mail contract, on our own machine. No whole claim to a real handle yet. | [security.md](security.md#x-claims) |
| Privacy | A claim makes the sender's address public. The app says so before anyone collects. Hiding it can't be done soundly by December 28. | [security.md](security.md#privacy) |

## What the tools found

**Cargo audit** (December 23, and again on December 24 with the same result) flags five crates. None of
them is in the contracts that would run on the network: `cargo tree --target wasm32v1-none` finds none of
them there. They come with the tools that run the tests on our own machines. The checking run names the
three security notices below so that it fails only on a new one.

| Crate | What it says | Where it comes from |
| --- | --- | --- |
| `rsa` 0.9 | Timing can leak a private key (RUSTSEC-2023-0071) | `testkit`, which signs test emails with keys made for the test. The contracts only check signatures, with our own code. |
| `crypto-bigint` 0.5 | Some operations aren't constant-time (RUSTSEC-2026-0387) | The Soroban simulator that runs the tests |
| `curve25519-dalek` 4.1 | A bug in one AVX-512 path (RUSTSEC-2026-0620) | The Soroban simulator |
| `chrono`, `paste` | No longer maintained | The Soroban simulator |

**Cargo deny** found nothing more about where the crates come from or which are banned.

**Scout** (CoinFabrik's checks for Soroban, December 23, and December 24 for the last three) reads each contract's code for known kinds of
mistake. What it marks, and what we make of it:

| Contract | Critical | Medium | What they are |
| --- | --- | --- | --- |
| `payment` | 25 | 24 | Arithmetic that could overflow, `unwrap` on stored values, Blend's imported interface |
| `desk` | 1 | 7 | The running total, `unwrap` on stored values |
| `mail` | 0 | 2 | Two `expect`s in reading X's line |
| `seller` | 2 | 1 | Arithmetic, one `unwrap` |
| `pool-seller` | 1 | 2 | Arithmetic, two `unwrap`s |
| `trading` | 19 | 5 | Arithmetic on prices and amounts, reading the list of markets, one `unwrap` on the setup, the list of markets kept as one stored value |
| `trading-next` | 27 | 7 | The same as `trading`, and turning a price's sign around |
| `crossing` | 3 | 1 | Rounding the amount down to what Circle burns, the check that exactly that amount arrived, one `unwrap` on the setup |

- **Arithmetic.** Every contract is built with `overflow-checks = true`, so an overflow stops the call
  and changes nothing; it can't wrap around to a wrong amount. With payments capped at $500, the largest
  products stay far below the limit of an `i128`. Where Scout says that a division comes before a
  multiplication, the rounding is less than a stroop, and the tests check those amounts.
- **`unwrap` and `expect` on stored values.** They read values that the constructor or `open` always
  writes, so they can only fail if the storage has expired. Every use now renews it.
- **Imported contracts.** Blend's pool is imported from its own compiled code, as Blend publishes it.
- **Recursion over storage** in `claim.rs` is the writing of a payment's number, ten digits at most.
- **Reading the list of markets.** `trading` and `trading-next` look a market up with `get`, which gives
  nothing for a market that isn't on the list, and the call then stops. The list has 19 markets, set when
  the contract is made, so keeping it as one stored value stays small.
- **Turning a price's sign around** in `trading-next` would only overflow at the smallest `i128`, which
  no price or amount comes near.

None of these changed a test's result. An auditor should look again at the arithmetic in `loan.rs`,
where most of them are.
