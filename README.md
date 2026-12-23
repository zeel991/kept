# Pata

Pay straight from a trade, and keep the rest of it open. *Pata* (पता) is Hindi for address.

**Try it: [pata-mu.vercel.app](https://pata-mu.vercel.app)**, on Stellar's test network, with nothing to sign up for.

Say you follow gold up with $60, and it does go up. When you have to pay a shop $20, you pay it out of
that trade: just enough of it closes, the shop gets its dollars in the same transaction, and the rest
stays open.

Or you hold XLM and owe someone $40. Selling means closing your position. With Pata you set some of the
XLM aside, and [Blend](https://blend.capital) lends the dollars against it and pays them straight away.
You choose two prices. If XLM falls to the low one or rises to the high one, just enough of it is
sold to pay off the loan, and the rest comes back to you. Until then the profit or loss is still yours.

Around that, four more things work:

- **Trade** follows the price of ten coins, eight currencies and gold, up or down, on a market of our
  own. You put dollars in and can't lose more than that.
- **XLM** you buy and sell for real, on [Soroswap](https://soroswap.finance). The app shows what you
  paid, what it's worth, and what stands behind your payments.
- **Pay off a loan by selling.** Just enough of the XLM behind it goes to Soroswap. This also happens
  by itself at your two prices, without anyone else's dollars.
- **Earn** lends your spare dollars at Blend, and a payment to a shop can come straight from there.

You can pay four kinds of people:

- **A Stellar address**, such as a shop. It gets the dollars in the same transaction.
- **An email address.** The owner collects by sending one email. They need no app and no account.
- **A handle on X.** The owner collects with one email of their own and one that X sent them.
- **An address on another chain**, on Arc, Base, Ethereum or Arbitrum. It gets USDC through Circle's
  [CCTP](https://developers.circle.com/cctp), out of anything a shop can be paid from.

No server, company or signer decides who may collect. The contract checks the signature that Gmail,
Outlook, iCloud or X already puts on every email (DKIM), and pays the address in the email's subject.

## How to run

You need Node 22.12 or newer.

```sh
npm start
```

The app opens in your browser and makes a practice account with 10,000 test XLM. There is nothing to
sign up for, and no key or wallet to add. You can connect your own under **Account**. **Try it in a
minute**, on the first screen, takes you through the first two of these steps:

1. Open **Trade**, pick **Gold**, press **Up** and put $50 in. The test dollars are free, and come by
   themselves. Press **Watch it**, then open **Demo tool: try another price of Gold** and drag it up.
   It stands beside the app, or further down on a phone, and moves gold for your account only. Every
   other price stays the real one. Your profit follows it.
2. Press **Pay from it**, pick **A practice shop**, type 20 and slide to pay. The shop has its dollars,
   and the rest of your trade is still open. **Close it** brings that back.
3. Pay the shop another $40. Tap the line above the keys to pick **Keep my XLM**: the shop has its
   dollars, and your XLM is set aside, not sold. Now open **Trade**, then **XLM**, and drag the price
   down past the one that sells. Just enough XLM is sold to pay off the loan, and the rest comes back.
4. Open **Earn on your dollars**, under XLM, and lend out your test dollars. The next time you
   pay the shop, tap the line above the keys and pick **Dollars in Earn**.
5. Pay your own Gmail address, open the link that you get, and send the email that it shows. The
   dollars arrive once it reaches the test inbox, which takes from one to ten minutes.

To run the tests, you also need Rust and the
[Stellar CLI](https://developers.stellar.org/docs/tools/cli/install-cli) 30:

```sh
npm test                                # contracts and email reading, on your computer
npm --prefix web run test:network       # every kind of payment and trade, on the test network
npm --prefix web run test:app           # the app itself, in Chrome, and what people do wrong in it
npm --prefix web run test:wallet        # the app with a wallet, as it would be on the real network
```

## How it works

![The payer signs a payment. The desk opens a contract for it, which sets XLM aside at Blend and borrows dollars. A shop gets them at once. For an inbox they wait, until the mail contract has checked the owner's signed email. At a price limit, XLM is sold on Soroswap.](docs/how-it-works.svg)

| Contract | What it does |
| --- | --- |
| [`desk`](contracts/desk) | Opens payments, and gives finished contracts to new ones. Holds no money, has no owner, can't be changed. |
| [`payment`](contracts/payment) | One for each open payment. Holds the loan, the two prices and any dollars that wait. |
| [`mail`](contracts/mail) | Reads a signed email: who sent it, what its subject says. Any contract can use it. |
| [`seller`](contracts/seller) | Sells XLM on Soroswap to pay a shop or a loan. Holds nothing. |
| [`crossing`](contracts/crossing) | Pays an address on another chain: takes the dollars, from a trade or by selling XLM if need be, and burns as much USDC through Circle's CCTP, in one transaction. Has no owner. |
| [`trading`](contracts/trading) | Follows 19 prices up or down with dollars, against one pool. Has no owner, can't be changed. |
| [`pool-seller`](contracts/pool-seller) | For the real network: sells XLM on Aquarius, as `seller` does on Soroswap. |
| [`trading-next`](contracts/trading-next) | For the real network: the same trades, at prices that nobody can know when they ask. |
| [`practice-price`](contracts/practice-price) | Only for trying the app: Reflector's XLM price, times a percentage you set for yourself. |
| [`practice-market`](contracts/practice-market) | Only for trying the app: swaps XLM and test dollars at that price, for 0.3%, and gives away test dollars. |
| [`practice-moves`](contracts/practice-moves) | Only for trying the app: how far you moved each of the other prices for yourself. |

**A trade can always be paid out.** It's worth what you put in, plus or minus the percentage that the
price has moved since. It ends at nothing or at twice what you put in, whatever happens. Each trade sets
aside enough of the pool for the best case, and once the pool can't do that it takes no new ones. So
nobody has to be sold off in a hurry. Nothing is
borrowed, so a 10% move is a 10% profit or loss.

**You follow a price, you don't own the coin.** This market is ours alone, on the test network. We
filled its pool with $5,000 of test dollars. It earns what traders lose and pays what they win. If it
can't cover a new trade, the app adds some dollars that a throwaway account borrows at Blend. The prices
come from [Reflector](https://reflector.network), and the contract asks for them itself. It refuses one
that is over 15 minutes old. The list of markets is [a file](deployments/markets.json), and these are
all that Reflector's test feeds had a fresh price for on December 22. We found no free feed there for
stocks.

**Paying from a trade closes just enough of it.** The app says how much of what you put in that takes.
The contract works it out again at its own price, and refuses if it would take over 0.5% more. This works for a Stellar
address. For an email address or a handle, close the trade first and pay with the dollars.

**Another chain gets USDC through Circle.** The [`crossing`](contracts/crossing) contract takes the
dollars, from the payer's own, a trade that partly closes or XLM that is sold, and in the same
transaction burns that much USDC with Circle's CCTP, naming the address on the other chain. Circle signs
the burn, ours in under a minute, and anyone can then mint it there: the person paid, Pata's page with a
wallet, or anyone else. Nobody has to trust Pata with that step. One payment may send at most $100.

On the test network Pata's dollars are Blend's test dollars, not Circle's test USDC, and no market there
swaps one for the other. So the contract keeps a float of Circle's test USDC, filled from
[Circle's faucet](https://faucet.circle.com), and swaps one for one. The app says so on the review
screen, and checks the float before it lets anyone pay. On the real network Blend lends Circle's USDC
itself, so there is nothing to swap and no float.

**XLM goes to Soroswap.** The app asks its router for a quote, shows how
far that is from the live price, and signs for at most 1% worse. When you pay by selling, our
[`seller`](contracts/seller) contract buys exactly the dollars that are owed and passes them on, in a
single transaction, because Soroswap's router only pays out to whoever signs.

Its pool on the test network is small and moves with every trade, so its price is often a few percent
off the live one. The app keeps the two apart: it values your XLM at Reflector's live price, and shows
which part of your profit came from the price you got and which from XLM moving since.

A price that you move in the demo tool can't move Soroswap. So after you try another price, or if Soroswap's price is
over 12% off, trades go to a practice market of our own, and the app says so before you slide.

**The recipient never depends on the price of XLM.** Dollars are borrowed when the payment opens. If
XLM crashes before the owner of an inbox collects, the loan is paid off from the XLM and the dollars
stay where they are.

**Anyone can do the work, nobody can redirect it.** Once a price is reached, anyone may have the
contract sell. It takes XLM out of Blend, sells it on Soroswap and repays, a few rounds in one
transaction, and refuses any price more than 5% under the feed's. Or someone brings the dollars that
are owed and takes XLM worth 0.5% more. Either way the payer gets the rest. Anyone may deliver an email too, because it can only do what its subject says: `Collecting my Pata payment: Claim <payment> to <address>`. The words before `Claim` are the only ones allowed there, so a reply (`Re: …`) collects nothing.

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

### Use the email check in your own contract

`mail` keeps no state and isn't tied to Pata. This is most of [a contract](examples/email-link) that
links a Stellar address to an inbox, as a vote, an airdrop or an account recovery might need:

```rust
// Fails if the signature is wrong, or if the sender's own domain didn't make it.
let letter = MailClient::new(&env, &mail_contract).read(&mail);
// Which provider keys are real is for your app to decide.
if !trusted_keys.contains(&letter.key) { panic_with_error!(&env, Error::Provider); }
// The subject has to say all that the email may do.
if letter.subject != subject { panic_with_error!(&env, Error::Subject); }
env.storage().persistent().set(&Key::Link(letter.from), &address); // `from` is a hash
```

## How it differs from what exists

From each project's own pages, read on December 22, 2026:

| | A claim link from a wallet | [Sendzz](https://sendzz.io) | [Zarf](https://zarf.to) | Pata |
| --- | --- | --- | --- | --- |
| Who can collect | Whoever has the link | Whoever signs in to Sendzz | Whoever gets a code by email | Whoever owns the inbox, or the handle on X |
| How that's checked | It isn't | A sign-in | A 6-digit code | A contract checks the email's own signature |
| Where the money comes from | Your balance | Your USDC | Your USDC, XLM or other tokens | An open trade, a loan against XLM you keep, a sale of it, or your dollars |
| Better there than here | Instant | Open for real money, with cash-out to a bank | Paying many people, on a schedule | |

Collecting from Pata takes more effort than typing a code: you send an email and wait a few minutes.
That is the price of having nobody in the middle.

## On the test network

The addresses are in [`deployments/testnet.json`](deployments/testnet.json).

Storing anything there has become dear: a payment that keeps XLM can cost 30 test XLM in a contract that
is used again, and over 400 in a new one, which is more than a plain transaction can even offer. So the
app opens a throwaway account that pays all the fees, in fee-bump transactions, and your XLM stays whole.

These are from runs of `test:network` and, for Arc, `test:crossing`:

| What | Transaction | What came after |
| --- | --- | --- |
| $40 to a shop, XLM kept | [paid](https://stellar.expert/explorer/testnet/tx/0c27033bfce5ca682be946f0d9dd11044363da808382f6424af293f817d53b34) | [settled at the low price](https://stellar.expert/explorer/testnet/tx/f159fbc0f97ebf582b9643db83329f5702dfe6b8a37f4985fb4a72190b25540d) |
| $40 to an email address, XLM kept | [paid](https://stellar.expert/explorer/testnet/tx/a0de63a08827b093271a18577c0a6c7fc34edadee992071d56419f972173f0d2) | [collected with one email](https://stellar.expert/explorer/testnet/tx/e88c81e12319b4d81fc98c7794cb018d20585f17ad4f0f3328cff78621bcfdfe), then [the loan paid off](https://stellar.expert/explorer/testnet/tx/66e756d2208e09b6219e02620eb92734e404c29e241da1dcacdc37c316fdf8b1) |
| $10 to a handle on X | [paid](https://stellar.expert/explorer/testnet/tx/a86f9864226bc523ab758c7e66422e82a95faa7987ae41e9c4bbc325804a3f07) | [collected with two emails](https://stellar.expert/explorer/testnet/tx/26abbf8c4fc068dec89cf9293fe4e49b219c5c19a10088f1aa659e2d9d785c17) |
| $40 to an inbox that never answers | [paid](https://stellar.expert/explorer/testnet/tx/737cdd5fac057ede973715ba58acbc091d8a6e722b8c4674f76165ceb8bdfcc4) | [taken back](https://stellar.expert/explorer/testnet/tx/bce4c27c3d5c836852c6908397b1399ad69117c58b73803352b8fe8d6442d328) |
| Trading on Soroswap | [bought](https://stellar.expert/explorer/testnet/tx/be03a4777fec2c08d70dd7996497d9c32b21535714014e1c8e3126752979eee8) | [sold](https://stellar.expert/explorer/testnet/tx/c461ca8a76e649673971bfbf0e516c896961b7841eacc2f98bd1f78c0063c918), and [paid a shop by selling](https://stellar.expert/explorer/testnet/tx/c19d2a71bd4dcec1c223e9fa5a2591b935488c998d8c848d30feda9c15924178) |
| A loan that ends early | | [paid off by selling on Soroswap](https://stellar.expert/explorer/testnet/tx/57a37b1fdc169f279d87ed4c8e4d1a04d34153b14141d797f30106ae7953e22d) |
| $50 on gold going up | [opened](https://stellar.expert/explorer/testnet/tx/882af4c03ad1f83f7f158e8f1ed89a9436b0385e1db8675c3808d0c361ad4c31) | [paid a shop $20 out of it](https://stellar.expert/explorer/testnet/tx/6616d5c20f7b5013132883f3285a1567df0766466fb4047fa1c5df97e611d297), then [closed the rest](https://stellar.expert/explorer/testnet/tx/92be4499c34501513d9a3b3d1a5957b6d22178c1e6d43664b8cffb035b5a4440) |
| $1 to a new address on Arc | [burnt on Stellar](https://stellar.expert/explorer/testnet/tx/326cd796f92070504303de8786f5389a2903c94e23df5a2c2fbb8cbb9fd446b5) | [minted on Arc](https://explorer.testnet.arc.io/tx/0xf53c6fe078b9c46f07e83c76a90e2f761ae2d9c5f27eaa99e33c284a693b22ad) once Circle had signed |
| Dollars that earn | [put to work at Blend](https://stellar.expert/explorer/testnet/tx/d85067af2326a3e80e6ef591a0a842d062525a94d9ec4172d7b5d2a9a4a45198) | [paid a shop from there](https://stellar.expert/explorer/testnet/tx/aee29253faae7f0c010433e83141d561064288b18886cb1a35bb1f763ce3ade7) |

The emails in those runs are signed with keys that the test makes itself. We also collected a payment
with a real email from Gmail. It isn't linked here, because it shows its sender's address. A handle on
X has been checked with a real account email from X on our own machine, which the mail contract read
correctly. A whole claim to a real handle hasn't been made, because it would put that person's handle and
address on chain.

## What could go wrong

It has had no audit and has never held real money. [docs/security.md](docs/security.md) lists every attack
that we and a second reader tried, and the test for each.

| What | Who could do it | What stops it, or doesn't |
| --- | --- | --- |
| Sending someone's money to another address | Whoever delivers the email | The address is in the signed subject. Changing it breaks the signature. |
| Using a claim twice, or for another payment | Anyone who sees it on chain | Every claim names the number of its payment, and a payment is collected once. |
| Signing an email as someone else | The email provider, or whoever breaks into the inbox | **Nothing does.** Trusting an inbox means trusting its provider. |
| Using a provider's old or stolen key | Whoever has it | The payer fixes the keys when paying, so later ones don't count. One that had already leaked would. |
| Taking a payment back early with a key of the payer's own | The payer | The contract can't read DNS, so it can't stop a payer from listing a key of their own. The collect page checks every listed key against what the provider publishes, and warns before the recipient relies on the payment. |
| Collecting with an email tricked out of the inbox, like an automatic answer | Anyone who saw the payment on chain | Collecting also needs a secret that only the payment's link carries. |
| Spoiling someone's payment by paying a moment earlier | Anyone | The payer signs for the desk, which passes the money on, so it doesn't matter which free contract they get. |
| Losing a payment because the provider changed its key | Nobody, it just happens | The payer takes the money back after the time is up. |
| Finding out who was paid | Anyone | Before a claim the chain has a hash, and guesses can be tested against it. **A claim makes the signed headers public:** sender, recipient, subject and date. |
| Selling the XLM too cheaply | Whoever moves Soroswap's price first | At a price limit, the contract refuses more than 2% under Reflector's price, and prices older than 15 minutes. |
| Selling before a limit is reached | Whoever controls the price feed | Nothing but Reflector's own design. |
| A crash too fast for the low price | The market | The contract asks for 8% more XLM than Blend needs at that price. Past that, Blend may sell all of it. |
| Trading on a move that the feed hasn't posted yet | Anyone who watches an exchange | **Fees and the pool's size limit it. Nothing stops it.** The contract trades at Reflector's last price, which is five to ten minutes old. Someone who sees Bitcoin jump 1% gains 0.4% after both fees. All open trades together can't be larger than the pool, so one such jump costs it $4 in every $1,000. That adds up. For real money there is [`trading-next`](contracts/trading-next), where trades fill at the first price from after the order. |
| Winning with the demo price tool | Anyone, on the test network | Nothing. It's there for that, and the pool holds only test dollars. A pool with real money has no slider: the contract takes one only if it's set when it is made. |
| Winning more than the pool has | Traders who are all right at once | The pool can pay every open trade twice what was put in. It can still lose all it has, and then nobody new can trade. |
| Leaving a trade open for good | Its owner | After a week anyone may end it. Its worth goes to the owner. If the feed has died by then, what was put in goes back. |
| Taking what waits in a contract | Its owner | It has none, and nobody can change its code. A mistake in it can't be fixed either. |
| Sending to the wrong chain or address | The payer | The app only takes a 0x address of the right length, and the contract refuses an empty one. A wrong but valid address gets the USDC, and nobody can take it back. |
| Emptying the float of test USDC | Anyone, on the test network | The contract refuses a payment that the float can't cover, before anything moves, and the app checks first. Only the test network has a float. |
| Holding up the mint on the other chain | Anyone | Nobody can stop it. Circle's signature is public, and anyone may mint with it to the address that was named. |
| Stopping payments | The desk's guardian | It can stop new payments and set how large they may be, and nothing else. Open payments still end as agreed. On the real network it starts at $500 a payment and $5,000 in all. |
| Holding up an email | Whoever knows the claim mailbox (maildrop.cc is public) | Its name comes from the link's secret, so only someone with the link can fill it. They can delay a claim, not redirect it. You can also hand over a saved email yourself. |

And some limits:

- **It isn't on the real network.** Our payment contracts run on a copy of it, with the real Blend, the real
  prices and a real exchange. What is ready and what is left is in
  [From the test network to the real one](docs/mainnet.md).
- **Dollars that earn can be stuck for a while** if all of them are lent out, and lenders carry a loss
  that Blend's insurance fund can't cover.
- **Dollars count as $1.** The contract doesn't watch the price of USDC.
- **The other chain needs a wallet to finish.** Circle's service that finishes a transfer by itself
  doesn't take ones from Stellar yet, so someone has to send the last transaction there and pay its gas.
  On Arc that gas is USDC.
- **Your average price lives in your browser.** The chain has every trade, but the app doesn't read
  old ones back. Another browser starts a new practice account.
- **The market for trades is an experiment.** For real money, whoever fills its pool takes the other side
  of every trade and can lose it, and most countries have rules for that. We'd settle both first.
- The practice prices, the practice market, the practice accounts and the person who pays off your loan
  after you move a price in the demo tool are there for the test network. Prices are the real ones until
  you open that tool. The rest is what would run for real.

We left two things out because they would mislead. Aquarius also trades XLM on the test network, but at a
price about 25% too high, so comparing it with Soroswap shows nothing. XOXNO lends there too, but in test
dollars that Soroswap and Blend don't take.

## License

MIT. `vendor/blend` holds Blend's compiled contracts, also MIT, for the tests.

Much of the code and text was written with the help of an AI coding assistant. The tests, and the
transactions above, are there to judge the result by.
