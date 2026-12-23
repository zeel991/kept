# How Pata could be attacked, and what stops it

Nobody outside has audited Pata. This page lists every attack that we could think of, and a second
reader found, against the money, the email claims and the X claims. Each line says what stops it and
which test tries it against the contracts. Where nothing stops it yet, the line says so. Read on
December 23, 2026.

Run the tests with `stellar contract build && cargo test --workspace` and `npm --prefix web test`.

## Who is trusted

- **Stellar** runs the contracts as written.
- **Blend** lends the dollars and keeps the XLM. A fault there reaches every open loan.
- **Reflector** says the price. A wrong price can settle a loan at the wrong time, but never moves the
  dollars that wait for a recipient.
- **The email provider.** Whoever can sign as gmail.com, or controls someone's Gmail account, can collect
  what was sent to that address. That is the promise: the inbox's owner collects.
- **X**, for payments to a handle. Its account emails say which handle an inbox has.
- **Nobody at Pata.** No contract can be upgraded. The desk's guardian can stop new payments and set how
  large they may be, and nothing else.

## What we changed after the review

A second reader went through the code without our notes, as an attacker. They found one serious hole
and eight smaller ones. All are fixed or answered below, each with a test.

| Found | How bad | Now |
| --- | --- | --- |
| A payer can list a key of their own for gmail.com, write the claim themselves, and take the dollars back before the recipient collects | Serious | The collect page checks every listed key against what the provider publishes, and warns the recipient before they rely on the payment. Contracts can't read DNS, so this stays a check for the recipient. |
| Someone who pays a moment earlier takes the free contract that another payer's signature named, and that payment fails | Medium | The payer's money goes to the desk first, so the signature names the desk. |
| Whoever sells at a limit can move the exchange first and keep up to 5% of the sale | Medium | At most 2% now. Below that, a helper who brings dollars settles at the feed's price. |
| An automatic answer that repeats the subject could collect for a business inbox | Medium | Collecting needs a secret that only the payment's link carries. |
| Anyone can fill a payment's claim mailbox with junk, because its name comes from the public payment id | Small | The mailbox's name comes from the link's secret. |
| A few stroops that Blend gives back after a sale stay for the next payment in that contract | Small | They go to the payer. |
| Prices up to 30 minutes old were accepted | Small | 15 minutes. |
| A contract stays in use forever if Blend sells all of the XLM by itself | Small | Anyone can call `release`. |
| Nothing renewed the contracts' storage | Small | Every use renews it for about 30 days. |

## Email claims

| Attack | What stops it | Test |
| --- | --- | --- |
| A key that isn't the provider's | The payment only takes keys that were listed when it opened | `an_email_does_only_what_it_says` |
| The payer lists their own key | The recipient's app warns before they rely on it | `warns when a payment accepts keys that the provider doesn't publish` |
| Changed headers, signature or key | RSA check over the exact signed bytes | `refuses_what_was_not_signed_that_way`, `refuses_any_change` |
| A From address on another domain than the signature | `d=` must be the sender's own domain | `refuses_what_was_not_signed_that_way` |
| A repeated From or Subject, or a second signature header | Headers that matter must appear once | `refuses_a_repeated_header` |
| `l=`, simple or relaxed mixes, SHA-1, Ed25519, `v=2` | Only one exact form is accepted | `refuses_other_forms` |
| Lines folded or split to read two ways | Only joined lines in one shape | `refuses_lines_that_were_not_joined` |
| Two addresses in From, or one that reads two ways | Refused | `refuses_anything_that_could_be_read_two_ways` |
| Look-alike spellings of one Gmail inbox | Dots, `+tags` and case are joined for gmail.com only | `joins_the_spellings_of_one_gmail_inbox` |
| Weak or odd RSA numbers | 2048 bits, e = 65537, s < n, exact padding | `refuses_degenerate_numbers`, `accepts_signatures_from_another_implementation` |
| One email for another payment, or for the next payment in the same contract | The subject names the contract, the number and the address | `an_email_does_only_what_it_says`, `nothing_from_an_earlier_payment_works_on_the_next` |
| Someone copies a claim from the mempool and sends the dollars elsewhere | The address is in the signed subject | `an_email_does_only_what_it_says` |
| One email collects twice | The dollars are marked gone before anything else | `one_email_collects_the_dollars_once` |
| "Re:" or a changed subject | The subject must match exactly | `an_email_does_only_what_it_says` |
| An email tricked out of the inbox, like an automatic answer | The link's secret is needed too | `an_email_without_the_secret_in_the_link_collects_nothing` |
| A forward, or a mailing list | The list signs with its own domain, so the sender doesn't match | `refuses_what_was_not_signed_that_way` |
| The provider changes its key | The email is refused and the payer gets the dollars back after the expiry. The app says so. | `says so when a provider signs with a key that the payer didn't know of` |
| The provider's key leaks, or the provider signs falsely | Not stopped. Anyone with the key can collect what waits for that provider's inboxes. | None |

## X claims

| Attack | What stops it | Test |
| --- | --- | --- |
| An email from X for another handle, or sent to another inbox | Both must match | `a_handle_needs_the_right_email_from_x` |
| A key that isn't X's | Only the keys listed when the payment opened | `a_handle_needs_the_right_email_from_x` |
| A handle that changed hands | X's email must be from after the payment opened | `a_handle_needs_the_right_email_from_x` |
| Text that a person wrote, sent through X's mail servers | Only verify@x.com, and only X's own escaped line | `refuses_a_line_that_a_person_could_have_written` |
| A cut or extended end of the email | The body hash is finished on chain | `reads_a_notice_from_x_without_its_private_part` |
| Look-alike handles | The exact handle, in lower case | `reads_the_handle` |
| The link's secret is missing | Refused | `a_handle_needs_the_secret_in_the_link_too` |

**A real email from X passes.** On December 23 we ran an account email that X sent to a real inbox in
November 2026 through the app's own reading code and the mail contract, on our own machine. X's signature
(key `dkim-202308`, relaxed, 2048 bits) checked out, and the contract read the right handle. The email
itself stays private and isn't in the repository.

**Not yet stopped:** the contract trusts that X escapes `<` in the HTML part, and that nothing after the
line starts a new part. If X ever sent a plain text account email with text that a person chose, after
the line, that could pass. X's emails today aren't like that.

## Money

| Attack | What stops it | Test |
| --- | --- | --- |
| Someone takes the free contract that a payer's signature named | The money goes through the desk | `what_the_payer_signs_works_whichever_free_contract_they_get` |
| A sale at a limit after moving the exchange | At most 2% from the feed's price | `whoever_sells_at_a_limit_cant_move_the_exchange_more_than_two_percent_first`, `at_a_limit_anyone_can_make_it_sell_but_only_near_the_live_price` |
| An old price | 15 minutes at most | `a_price_older_than_fifteen_minutes_sells_nothing`, `an_old_price_settles_nothing` |
| A helper takes more than they brought | They get the XLM for what they brought, plus 0.5% | `nobody_brings_more_dollars_than_they_signed_for`, `after_a_crash_the_helper_gets_no_more_than_there_is` |
| Rounding leaves money behind | It goes to the payer | `the_payer_can_pay_off_the_loan_by_selling_on_the_exchange` |
| The payer takes the dollars back before the expiry | Refused | `unclaimed_dollars_go_back_after_the_expiry` |
| A loan that Blend would sell first | The low limit must leave 8% above Blend's own line | `limits_need_room_on_both_sides`, `a_payment_needs_enough_xlm` |
| A loan that grew too large between the limits | Anyone can settle it | `a_loan_that_grew_too_large_can_be_settled_between_the_limits` |
| Blend sold all of the XLM by itself | `release` frees the contract | `release_only_frees_a_contract_whose_loan_blend_ended` tries the refusals. The case itself needs Blend's own auction, which no test runs yet. |
| Someone else opens a payment, or uses a contract that the desk didn't make | Only the desk opens, and only its own contracts come back | `only_the_desk_opens_payments`, `only_contracts_that_the_desk_made_can_be_used_again` |
| Storage runs out | Renewed on every use | `a_payment_renews_its_storage_when_it_is_used` |
| A call comes back into the contract halfway | Stellar doesn't allow a contract to be called again while it runs | None needed |
| The guardian takes money | It can't: it can only stop new payments and set their size | `the_guardian_can_stop_new_payments_but_not_the_ones_that_are_open`, `only_the_guardian_can_stop_payments` |
| Payments grow past what was tried | $500 each and $5,000 in all at launch | `the_guardian_can_stop_new_payments_but_not_the_ones_that_are_open` |
| A person moves the practice price to settle someone else's loan | On the test network each person's practice price is their own. On the real network it is Reflector's. | `launch.sh` sets `price_of` to Reflector's XLM |
| Blend is full, or Aquarius pauses | New loans wait. Paying off with dollars still works. | `pays_off_by_selling_on_aquarius` on a copy of the real network |
| USDC loses its peg | Not stopped. Pata counts USDC as $1. | None |

`trading-next`, which the app doesn't use yet, still pays a shop at the last price, and falls back to
the last price after a day. That is left for when it gets screens.

## Privacy

A claim puts the sender's name, address and the date on chain, for anyone to read. The app says so in
bold before anyone sends the claim, and says that the payer gets the dollars back if they don't. A
payment also stores the SHA-256 of the address, which anyone can check against a guess.

Hiding the address soundly would take a zero-knowledge proof of the whole DKIM check, made on the
recipient's phone and checked on chain. Stellar can check such proofs, but the circuit for RSA-2048 and
the header rules is large, slow to prove on a phone, and would need its own audit. That can't be done
well by December 28, so it isn't promised.

## Tools

- `cargo clippy -D warnings` and `cargo fmt --check` on every push.
- `cargo audit`, `cargo deny` and CoinFabrik's Scout for Soroban run from `.github/workflows/tools.yml`.
  What they found is in [readiness.md](readiness.md).
