# Pata

Pay any address, and keep your XLM. *Pata* (पता) is Hindi for address.

You hold XLM and owe someone $40. Selling means giving up the XLM. With Pata you set some of it
aside, and [Blend](https://blend.capital) lends the dollars against it and pays them straight away.
You choose two prices. If XLM falls to the low one or rises to the high one, just enough of it is
sold to pay off the loan, and the rest comes back to you.

You can pay three kinds of people:

- **A Stellar address**, such as a shop. It gets the dollars in the same transaction.
- **An email address.** The owner collects by sending one email. They need no app and no account.
- **A handle on X.** The owner collects with one email of their own and one that X sent them.

No server, company or signer decides who may collect. The contract checks the signature that Gmail,
Outlook, iCloud or X already puts on every email (DKIM), and pays the address in the email's subject.

It runs on Stellar's test network.

## How to run

You need Node 22.12 or newer.

```sh
npm start
```

The app opens in your browser and makes a practice account with 10,000 test XLM. There is nothing to
sign up for, and no key or wallet to add. Then:

1. Press **Pay**, pick **A practice shop**, type 40 and slide to pay. The shop has its dollars, and
   your XLM is set aside.
2. Drag **Try another price** down past the price that sells. It stands beside the app, or under
   **Account** on a phone, and moves XLM for your payments only. Just enough XLM is sold to pay off
   the loan, and the rest comes back.
3. Pay your own Gmail address, open the link that you get, and send the email that it shows. The
   dollars arrive once it reaches the test inbox, which takes from one to ten minutes.

To run the tests, you also need Rust and the
[Stellar CLI](https://developers.stellar.org/docs/tools/cli/install-cli) 30:

```sh
npm test                                # contracts and email reading, on your computer
npm --prefix web run test:network       # every kind of payment, on the test network
npm --prefix web run test:app           # the app itself, in Chrome
```

## How it works

```
            pay                        a contract for this payment
  payer ───────────▶ desk ───────────▶ payment ──── XLM set aside ────▶ Blend pool
                                          │  ◀───── dollars lent ────────┘
                                          │
              address: paid at once ◀─────┤
        email or X: waits here until ◀────┘──── reads the email ────▶ mail
```

| Contract | What it does |
| --- | --- |
| [`desk`](contracts/desk) | Opens payments, and gives finished contracts to new ones. Holds no money, has no owner, can't be changed. |
| [`payment`](contracts/payment) | One for each open payment. Holds the loan, the two prices and any dollars that wait. |
| [`mail`](contracts/mail) | Reads a signed email: who sent it, what its subject says. Any contract can use it. |
| [`practice-price`](contracts/practice-price) | Only for trying the app: Reflector's XLM price, times a percentage you set for yourself. |
| [`practice-dollars`](contracts/practice-dollars) | Only for trying the app: gives away test dollars. |

**The recipient never depends on the price of XLM.** Dollars are borrowed when the payment opens. If
XLM crashes before the owner of an inbox collects, the loan is paid off from the XLM and the dollars
stay where they are.

**Anyone can do the work, nobody can redirect it.** Once a price is reached, anyone may bring the
dollars that are owed. They get XLM worth 0.5% more, and the payer gets the rest. Anyone may deliver
an email too, because it can only do what its subject says: `Claim <payment> to <address>`.

**Finished contracts are used again.** Blend keeps one loan per address, so payments can't share a
contract while they are open. But storing a new borrower at Blend is most of what a payment costs. So
a contract whose payment is over goes back to the desk, and the next payer gets it. Payments are
numbered, and every call and every claim email names the number, so nothing that was signed for one
payment works for the next.

**If nobody collects in time**, the waiting dollars pay off the loan they came from, and the payer gets
the XLM back less the interest.

### Reading email in a contract

Stellar has no built-in check for RSA signatures, so [`crates/dkim`](crates/dkim) does it in Rust. One
check takes about 31 million instructions, 8% of what a transaction may use.

The payer looks up the provider's public keys in DNS and fixes them in the payment. So a key that
changes hands later, or a false DNS answer in the future, can't redirect the money.

For a handle on X, the proof is an email such as "New login to X", which X sends from
`verify@x.com` and which ends with "We sent this email to @handle". It has to be newer than the
payment, since handles change hands. That email also holds private links. So the app hashes the
private part on your device and sends only the hash's state and the last lines
([`sha256.rs`](crates/dkim/src/sha256.rs)).

## On the test network

The addresses are in [`deployments/testnet.json`](deployments/testnet.json).

These are from a run of `test:network`:

| Payment | Paid | What came after |
| --- | --- | --- |
| $40 to a shop, XLM kept | [paid](https://stellar.expert/explorer/testnet/tx/cf6edc261d96d0534db14377ac8bb2d48bbb9f2e699033a87106095f59749359) | [settled at the low price](https://stellar.expert/explorer/testnet/tx/ac87e4358e123e6b76dd96feb21d9900f4e9eefb382b6e602cf09a7e22a9325c) |
| $40 to an email address, XLM kept | [paid](https://stellar.expert/explorer/testnet/tx/75e7ada42ef57210b1abb11e275edca4822c5286f6f42ba84ff541d0373a0e8b) | [collected with one email](https://stellar.expert/explorer/testnet/tx/1d0b03d6a3beae9243d306aa68c31be8691bce7e80c9c44715d101a8769d7cab), then [the loan paid off](https://stellar.expert/explorer/testnet/tx/f7cecfd2a3d723337343341bf782d5e4e7205cc6ad1c746b21b7857c80e15bc7) |
| $10 to a handle on X | [paid](https://stellar.expert/explorer/testnet/tx/62f9f4245c24d8e710e5f120a89fdd976360ce2f246874cace87f2334cc2d8e5) | [collected with two emails](https://stellar.expert/explorer/testnet/tx/853dabec34e89ce09d95d7b3708612e0634719c2ff02e240667d43df3bb2004a) |
| $40 to an inbox that never answers | | [taken back](https://stellar.expert/explorer/testnet/tx/54048a37c28adb05226762ae5bb130b1ef494d70b27b9b5ae7660d3a9b25e3f3) |

The emails in that run are signed with keys that the test makes itself. We also collected a payment
with a real email from Gmail. It isn't linked here, because it shows its sender's address. A handle on
X hasn't been tried with a real email from X yet, only with emails that the test signs in the same form.

## What to know before trusting it

- It has had no audit and has never held real money.
- **Email addresses become public.** The signed headers of a claim go on chain: sender, recipient,
  subject and date. Before a claim, the chain holds only a hash, which anyone can test guesses against.
- **An email provider could collect its users' payments**, because it can sign as them. So could
  someone who breaks into the inbox.
- **Providers change their keys.** If one does before the owner collects, that email no longer
  matches, and the payer takes the money back after the time is up.
- **A fast crash can cost more than the low price suggests.** The contract asks for 5% more XLM than
  Blend needs at the low price. If XLM falls through that before anyone acts, Blend can sell it.
- **Dollars count as $1.** The contract doesn't watch the price of USDC.
- The test inbox (maildrop.cc) is public. A real deployment would run its own. It can't take money,
  only delay an email, and you can also hand over a saved email yourself.
- The practice price, the practice accounts and the person who pays off your loan are there for the
  test network. The rest of the code is what would run for real.

## License

MIT. `vendor/blend` holds Blend's compiled contracts, also MIT, for the tests.
