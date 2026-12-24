// Runs every kind of payment on Stellar's test network, with throwaway accounts.
// `npm run test:network`

import { Keypair } from "@stellar/stellar-sdk";
import { beforeAll, expect, test } from "vitest";
import * as chain from "../src/lib/chain";
import { newSecret, readNotice, signedMail, subjectFor } from "../src/lib/claim";
import { paySelling, percentOf, readQuote, swap, type Quote, type Venue } from "../src/lib/market";
import { network, practice } from "../src/lib/network";
import { giveDollars, newAccount, newHelper } from "../src/lib/practice";
import { xlmToKeep } from "../src/lib/terms";
import {
  closeTrade,
  marketOf,
  movePrice as moveMarket,
  openTrade,
  payFromTrade,
  readTrading,
  worthOf,
} from "../src/lib/trading";
import { readMessage } from "../src/mail/message";
import { sha256 } from "../src/mail/sha256";
import { Provider } from "./provider";

const { ONE } = chain;
const [mailer, x] = [new Provider("example.com"), new Provider("x.com")];
const note = async (step: string, { hash }: { hash: string }) => {
  const done = await chain.server.getTransaction(hash);
  const fee = "resultXdr" in done ? Number(done.resultXdr.feeCharged) / 1e7 : NaN;
  console.log(`${step}: https://stellar.expert/explorer/testnet/tx/${hash} (fee ${fee.toFixed(1)} XLM)`);
};
const near = (a: bigint, b: bigint) => (a > b ? a - b : b - a) < ONE / 10n;
const later = (seconds: number) => BigInt(Math.floor(Date.now() / 1000) + seconds);

let payer: Keypair, shop: Keypair, helper: Keypair, price: bigint, keep: chain.Keep;

beforeAll(async () => {
  [payer, shop, helper] = await Promise.all([newAccount(), newAccount(), newHelper(200n * ONE)]);
  price = await chain.readPrice(payer.publicKey());
  const { lends, interest } = await chain.readLendingTerms();
  console.log(`XLM is at $${Number(price) / 1e7}. Blend lends ${lends} and asks ${(interest * 100).toFixed(2)}% a year.`);
  const limits = { low: (price * 75n) / 100n, high: (price * 140n) / 100n };
  keep = { xlm: xlmToKeep(40n * ONE, limits.low, lends), limits };
});

async function pay(order: chain.Order) {
  const { send } = await chain.preparePayment(payer, order);
  const sent = await send();
  return { ...sent, id: sent.id! };
}

test("pays a shop, keeps the XLM, and settles at the low limit", async () => {
  const before = await chain.readBalances(payer.publicKey());
  const recipient = { tag: "Address", values: [shop.publicKey()] } as const;
  const paid = await pay({ recipient, amount: 40n * ONE, keep, expires: 0n });
  await note("paid the shop", paid);
  const { id } = paid;
  const after = await chain.readBalances(payer.publicKey());
  console.log(`fee: ${Number(before.xlm - after.xlm - keep.xlm) / 1e7} XLM`);
  expect((await chain.readBalances(shop.publicKey())).dollars).toBe(40n * ONE);
  expect(near((await chain.readPayment(id))!.loan!.owed, 40n * ONE)).toBe(true);
  await expect(chain.settle(id, helper, 40n * ONE)).rejects.toThrow();

  await note("moved the price", await chain.setPrice(payer, 70));
  await note("settled", await chain.settle(id, helper, 40n * ONE));
  const view = (await chain.readPayment(id))!;
  expect([view.loan, view.isWaiting]).toEqual([null, false]);
  const returned = (await chain.readBalances(payer.publicKey())).xlm - after.xlm;
  console.log(`kept ${Number(keep.xlm) / 1e7} XLM, got back ${Number(returned) / 1e7}`);
  expect(returned > 0n).toBe(true);
  await chain.setPrice(payer, 100);
});

test("borrows for an inbox, which collects with one signed email", async () => {
  const secret = newSecret();
  const inbox = { owner: await sha256("ana@example.com"), keys: [(await mailer.key()).id], code: await sha256(secret) };
  const paid = await pay({ recipient: { tag: "Email", values: [inbox] }, amount: 40n * ONE, keep, expires: later(3600) });
  await note("paid the inbox", paid);
  const { id } = paid;
  expect((await chain.readPayment(id))!.isWaiting).toBe(true);
  const [to, stranger] = await Promise.all([newAccount(), newAccount()]);
  const mail = await signedMail(
    readMessage(mailer.send("Ana <ana@example.com>", "claims@example.org", subjectFor(id, to.publicKey()), "")),
    () => mailer.key(),
  );
  await expect(chain.claim(id, secret, stranger, stranger.publicKey(), mail)).rejects.toThrow();
  // The right email, without the link's secret.
  await expect(chain.claim(id, newSecret(), stranger, to.publicKey(), mail)).rejects.toThrow("#18");
  await note("collected", await chain.claim(id, secret, stranger, to.publicKey(), mail));
  expect((await chain.readBalances(to.publicKey())).dollars).toBe(40n * ONE);

  await giveDollars(payer.publicKey(), 41n * ONE);
  await note("paid off the loan", await chain.close(id, payer, 40n * ONE));
  expect((await chain.readPayment(id))!.loan).toBeNull();
});

test("pays a handle on X, whose owner collects with two signed emails", async () => {
  await giveDollars(payer.publicKey(), 10n * ONE);
  const secret = newSecret();
  const handle = {
    name: await sha256("ana_01"),
    x_keys: [(await x.key()).id],
    mail_keys: [(await mailer.key()).id],
    code: await sha256(secret),
  };
  const paid = await pay({ recipient: { tag: "Handle", values: [handle] }, amount: 10n * ONE, expires: later(3600) });
  await note("paid the handle", paid);
  const to = await newAccount();
  const body = `${"<p>private</p>".repeat(1500)}\r\n<span> We sent this email to @Ana_01 </span>\r\n</html>\r\n--b--\r\n`;
  const notice = await readNotice(x.send("X <verify@x.com>", "ana@example.com", "New login to X", body), () => x.key());
  const mail = await signedMail(
    readMessage(mailer.send("ana@example.com", "claims@example.org", subjectFor(paid.id, to.publicKey()), "")),
    () => mailer.key(),
  );
  await note("collected", await chain.claim(paid.id, secret, to, to.publicKey(), mail, notice));
  expect((await chain.readBalances(to.publicKey())).dollars).toBe(10n * ONE);
});

test("trades on Soroswap, and pays a shop from it", async () => {
  await trade("Soroswap");
});

test("trades in the practice market once the price has moved", async () => {
  await movePrice(120);
  await trade("Practice market");
  // Nobody gets a worse price than the one they saw.
  const quote = await readQuote(false, 10n * ONE, await chain.readPrice(payer.publicKey()), price);
  await movePrice(90);
  await expect(swap(payer, quote)).rejects.toThrow("#2");
  await expect(paySelling(payer, shop.publicKey(), quote)).rejects.toThrow("#2");
  await chain.setPrice(payer, 100);
});

/** The next question may go to a server that is a moment behind. */
async function movePrice(percent: number) {
  await chain.setPrice(payer, percent);
  const real = await chain.readPrice(practice.desk);
  while (percentOf(await chain.readPrice(payer.publicKey()), real) !== percent)
    await new Promise((done) => setTimeout(done, 1_000));
}

async function trade(venue: Venue) {
  const { readBalances } = chain;
  const id = payer.publicKey();
  const [own, real] = await Promise.all([chain.readPrice(id), chain.readPrice(practice.desk)]);
  await giveDollars(id, 20n * ONE);
  const before = await readBalances(id);
  // Soroswap's pool on the test network is small and drifts. Past 12% from the live price the app sends
  // XLM to the practice market and says why. Then this checks that reason, and still trades on Soroswap
  // itself, at Soroswap's own price, so that the way there is tried either way.
  const quoteFor = async (isBuy: boolean, dollars: bigint): Promise<Quote> => {
    const quote = await readQuote(isBuy, dollars, own, real);
    if (venue !== "Soroswap" || quote.venue === venue) return quote;
    expect(quote.reason).toBe("Soroswap's price is too far from the live one right now.");
    const xlm = await chain.askExchange(isBuy, dollars);
    const rate = (dollars * ONE) / xlm;
    console.log(`Soroswap is ${Math.round((Number(rate) / Number(own) - 1) * 1000) / 10}% from the live price`);
    return { ...quote, venue, reason: "", xlm, rate, gap: Number(rate) / Number(own) - 1 };
  };
  const buying = await quoteFor(true, 20n * ONE);
  expect(buying.venue).toBe(venue);
  const bought = await swap(payer, buying);
  await note(`bought on: ${venue}`, bought);
  const between = await readBalances(id);
  expect([between.dollars, between.xlm]).toEqual([before.dollars - 20n * ONE, before.xlm + bought.xlm]);

  const sold = await swap(payer, await quoteFor(false, 10n * ONE));
  await note(`sold on: ${venue}`, sold);
  expect(near(sold.dollars, 10n * ONE)).toBe(true);

  const had = (await readBalances(shop.publicKey())).dollars;
  const sale = await paySelling(payer, shop.publicKey(), await quoteFor(false, 10n * ONE));
  await note(`paid the shop by selling on: ${venue}`, await sale.send());
  expect((await readBalances(shop.publicKey())).dollars - had).toBe(10n * ONE);
  console.log(`${venue}: live ${Number(own) / 1e7}, buys at ${Number(buying.rate) / 1e7}`);
}

test("follows gold up, pays a shop out of the trade, and closes the rest", async () => {
  const id = payer.publicKey();
  const { readBalances } = chain;
  await giveDollars(id, 50n * ONE);
  const gold = marketOf("XAU")!;
  const before = (await readBalances(id)).dollars;
  const { board } = await readTrading(id);
  const opened = await openTrade(payer, gold, true, 50n * ONE, board.XAU.price);
  await note("opened a trade", opened);
  expect((await readBalances(id)).dollars).toBe(before - 50n * ONE);
  // The next question may go to a server that is a moment behind.
  const see = async (isRight: (now: Awaited<ReturnType<typeof readTrading>>) => boolean) => {
    for (;;) {
      const now = await readTrading(id);
      if (isRight(now)) return now;
      await new Promise((done) => setTimeout(done, 1_000));
    }
  };
  expect((await see((now) => now.openTrades.length === 1)).openTrades[0]).toEqual(opened.result);

  await note("moved the price", await moveMarket(payer, "XAU", 110));
  const moved = await see((now) => now.board.XAU.price !== now.board.XAU.real);
  const worth = worthOf(opened.result, moved.board.XAU.price);
  expect(worth > 54n * ONE && worth < 55n * ONE).toBe(true);
  const had = (await readBalances(shop.publicKey())).dollars;
  await note(
    "paid the shop from it",
    await (await payFromTrade(payer, opened.result, worth, shop.publicKey(), 20n * ONE)).send(),
  );
  expect((await readBalances(shop.publicKey())).dollars - had).toBe(20n * ONE);

  const { openTrades } = await see((now) => now.openTrades[0].dollars < 50n * ONE);
  const rest = worthOf(openTrades[0], moved.board.XAU.price);
  expect(near(rest, worth - 20n * ONE)).toBe(true);
  // Nobody gets less than they agreed to.
  await expect(closeTrade(payer, openTrades[0], rest * 2n)).rejects.toThrow("#3");
  const closed = await closeTrade(payer, openTrades[0], rest);
  await note("closed the rest", closed);
  expect(near(closed.result, rest)).toBe(true);
  expect((await see((now) => now.openTrades.length === 0)).openTrades).toEqual([]);
});

test("pays off a loan by selling on Soroswap, with nobody's dollars", async () => {
  const recipient = { tag: "Address", values: [shop.publicKey()] } as const;
  const { id } = await pay({ recipient, amount: 40n * ONE, keep, expires: 0n });
  const { owed, xlm } = (await chain.readPayment(id))!.loan!;
  const before = await chain.readBalances(payer.publicKey());
  const quote = await chain.askExchange(false, owed);
  const price = await chain.readPrice(payer.publicKey());
  if (Number((owed * ONE) / quote) < Number(price) * (1 - network.widestGap)) {
    // Soroswap's small test pool has drifted too far. The contract refuses to sell that much XLM, and
    // the app offers only dollars then. The rest of this needs a fair pool.
    console.log(`Soroswap is ${Math.round((Number((owed * ONE) / quote) / Number(price) - 1) * 100)}% from the live price`);
    await expect(chain.sellToClose(id, payer, quote)).rejects.toThrow("#17");
    return;
  }
  // Between the two prices, only the payer can do this.
  await expect(chain.sellToClose(id, helper, quote)).rejects.toThrow();
  await note("sold on Soroswap to pay it off", await chain.sellToClose(id, payer, quote));
  expect((await chain.readPayment(id))!.loan).toBeNull();
  const after = await chain.readBalances(payer.publicKey());
  // Nobody's dollars: the payer only gets back the few stroops that the sale brought over the loan.
  expect(after.dollars - before.dollars >= 0n && after.dollars - before.dollars <= 100n).toBe(true);
  const sold = xlm - (after.xlm - before.xlm);
  console.log(`kept ${Number(xlm) / 1e7} XLM, sold ${Number(sold) / 1e7} for $${Number(owed) / 1e7}`);
  expect(sold > (quote * 98n) / 100n && sold < (quote * 102n) / 100n).toBe(true);
});

test("earns at Blend, and pays a shop straight from there", async () => {
  const id = payer.publicKey();
  await giveDollars(id, 50n * ONE);
  await note("put to work", await chain.lendDollars(payer, 50n * ONE));
  const { earns } = await chain.readLendingTerms();
  console.log(`dollars earn ${(earns * 100).toFixed(2)}% a year`);
  expect(near(await chain.readEarning(id), 50n * ONE)).toBe(true);
  const before = (await chain.readBalances(shop.publicKey())).dollars;
  const payment = await chain.prepareTakingOut(payer, shop.publicKey(), 20n * ONE);
  await note("paid the shop from there", await payment.send());
  expect(near((await chain.readBalances(shop.publicKey())).dollars - before, 20n * ONE)).toBe(true);
  // Someone who hasn't accepted USDC yet can't be paid, and nothing leaves.
  const stranger = Keypair.random();
  await chain.server.fundAddress(stranger.publicKey());
  await expect(chain.prepareTakingOut(payer, stranger.publicKey(), ONE)).rejects.toThrow("#13");
  const own = await chain.readBalances(id);
  await (await chain.prepareTakingOut(payer, id, 2n ** 63n - 1n)).send();
  expect(await chain.readEarning(id)).toBe(0n);
  expect(near((await chain.readBalances(id)).dollars - own.dollars, 30n * ONE)).toBe(true);
});

test("takes back what nobody collected", async () => {
  const inbox = { owner: await sha256("nobody@example.com"), keys: [(await mailer.key()).id], code: new Uint8Array(32) };
  const paid = await pay({ recipient: { tag: "Email", values: [inbox] }, amount: 40n * ONE, keep, expires: later(25) });
  await note("paid an inbox that never answers", paid);
  await expect(chain.takeBack(paid.id, helper, 0n)).rejects.toThrow();
  await new Promise((resolve) => setTimeout(resolve, 30_000));
  await note("taken back", await chain.takeBack(paid.id, helper, 0n));
  const view = (await chain.readPayment(paid.id))!;
  expect([view.loan, view.isWaiting]).toEqual([null, false]);
});
