# From the test network to the real one

Nothing of Pata is on Stellar's real network, and it has never held real money. This page says what is
ready for that, how we know, and what is left. Read on December 23, 2026. [readiness.md](readiness.md)
has the same as a list, with the evidence for each line, and [security.md](security.md) every attack that
we tried.

## What is there to build on

| What Pata needs | On the real network |
| --- | --- |
| A lender | [Blend's v2.1 pool](https://stellar.expert/explorer/public/contract/CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO) lends USDC against XLM. It has the same functions as the pool that we use on the test network. About 90% of its USDC was lent out, so there was room for some $33,000 of new loans. Its older pool is "On Ice" and takes none. |
| An exchange | [Aquarius](https://aqua.network). Its largest pool for XLM and USDC had $1.1 million, and selling XLM for $5,000 moves the price by about 0.4%. Soroswap's pool is too small there: $500 of XLM moves it by 40%. |
| Prices | [Reflector](https://reflector.network), with XLM and the ten coins in one feed, and currencies and gold in another. |
| Dollars | Circle's USDC. |

## What is ready

**The payment contracts run on it as they are.** `crates/real-network` copies the real network into
memory, as far as a test needs it, and puts our compiled contracts there. Nothing is signed or spent.
On that copy, the real Blend lends the dollars, a shop gets them, and the loan is paid off in each way:
with dollars, by selling on the real Aquarius for $40, $1,000 and $5,000, and by a stranger once the
price reaches a limit.

```sh
stellar contract build && cargo test -p real-network -- --ignored --nocapture --test-threads 1
```

**XLM is sold on Aquarius** by [`pool-seller`](../contracts/pool-seller), which has the same functions as
the `seller` for Soroswap.

**People use their own wallet.** The app asks Freighter or Albedo to sign, and never sees a key. The
same build shows no practice prices, no free dollars and no practice shop, and people pay their own fees.
`npm --prefix web run test:wallet` goes through it on the test network.

**The launch is one script, and it has been rehearsed.** `scripts/launch.sh rehearsal` did every step on
the test network, and the wallet test uses what it made. `scripts/launch.sh mainnet --dry-run` asks the
real network what storing the code would cost: 86 XLM. No contract can be upgraded, and the key that pays
for it can do nothing afterwards.

**A guardian can stop new payments, and nothing else.** The desk has one: it can stop new payments and set
how large they may be. At launch that is $500 for one payment and $5,000 for all of them together. It
can't touch a payment that is open, or any money, so every payment can still be collected, taken back,
settled and closed while new ones are stopped. Its key should be a Ledger, or an account with several
signers, and not the key that pays for the launch. The rehearsal stops new payments and starts them
again.

**A keeper sells at the limits.** The contract lets anyone do it, but on the real network someone has to.
`npm --prefix web run keeper` finds every open payment and does it, and
`npm --prefix web run test:keeper` lets it do so on the test network. Its key only pays fees. More than one
should run, in different hands.

**An inbox receives the claim emails.** On the test network that is a public test inbox.
[`services/inbox`](../services/inbox) is one of our own, for a domain at Cloudflare. It can delay a claim,
but not redirect one. Without it, the app only pays Stellar addresses.

**Trades at prices that nobody can know yet.** The market in today's app trades at the feed's last price,
which is some minutes old. [`trading-next`](../contracts/trading-next) uses the first price from after the
person asked, so there is nothing to win by watching an exchange. A shop is still paid at once: what is
left in the trade has to cover what the price can still do. The app doesn't have screens for it yet.

## What it costs to use

Opening a loan at Blend cost 0.16 XLM on the real network, in a trial run. A payment also stores its own
contract, unless a finished one is free. The app shows the most that a payment can cost before anyone
signs, and we only know the whole of it for sure after a launch.

## What is left

These need a person, not code. None of them should be skipped.

1. **An audit.** `payment`, `desk`, `mail`, `pool-seller` and the RSA code in `crates/dkim` hold or move
   other people's money. Nobody outside has read them. They can't be changed after a launch, so a mistake
   stays until people move to a new version.
2. **A lawyer's answer, before anything else for the trades.** Following a price with dollars, against a
   pool, is a derivative in most countries, and offering it needs a licence there. The real build leaves
   it out. Payments that open a loan at Blend and sales on an exchange need an answer too, for each country
   where the app is offered.
3. **Someone to run it:** a paid RPC provider in place of the public server (`VITE_RPC`), a domain and an
   inbox for claims (`VITE_INBOX`), and at least two keepers with alarms.
4. **A small start.** The desk allows $500 for one payment and $5,000 for all of them, and the app $500 for
   one sale. We would start with a few people we know, and look at every payment. The app says that nobody
   outside has checked the contracts yet.
5. **Money for the launch:** about 100 XLM for the code, and some for the keepers' fees.
6. **A whole claim with a real email from X.** A real account email from X passes the mail contract, on
   our own machine. A payment to a real handle, collected on the test network, would put that person's
   handle and address on chain, so it waits for someone who agrees to that.
7. **Albedo.** It is built in, and hasn't been tried. Freighter has been tried with a stand-in that
   answers as it does, not with the extension itself.

## What stays a risk

- **Blend can be full.** When all of its USDC is lent out, nobody can open a new loan. Paying one off, or
  selling at a limit, still works.
- **Aquarius can pause a pool.** A sale at a limit then has to wait. Anyone can still pay off the loan with
  dollars and take the XLM for it.
- **USDC counts as $1**, whatever it trades at.
- **An inbox is only as safe as its provider.** Whoever controls Gmail, or someone's Gmail account, can
  collect what was sent to it.
