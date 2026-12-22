// Runs every kind of payment on Stellar's test network, with throwaway accounts.
// `npm run test:network`

import { Keypair } from "@stellar/stellar-sdk";
import { beforeAll, expect, test } from "vitest";
import * as chain from "../src/lib/chain";
import { readNotice, signedMail, subjectFor } from "../src/lib/claim";
import { giveDollars, newAccount, newHelper } from "../src/lib/practice";
import { xlmToKeep } from "../src/lib/terms";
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
  const inbox = { owner: await sha256("ana@example.com"), keys: [(await mailer.key()).id] };
  const paid = await pay({ recipient: { tag: "Email", values: [inbox] }, amount: 40n * ONE, keep, expires: later(3600) });
  await note("paid the inbox", paid);
  const { id } = paid;
  expect((await chain.readPayment(id))!.isWaiting).toBe(true);
  const [to, stranger] = await Promise.all([newAccount(), newAccount()]);
  const mail = await signedMail(
    readMessage(mailer.send("Ana <ana@example.com>", "claims@example.org", subjectFor(id, to.publicKey()), "")),
    () => mailer.key(),
  );
  await expect(chain.claim(id, stranger, stranger.publicKey(), mail)).rejects.toThrow();
  await note("collected", await chain.claim(id, stranger, to.publicKey(), mail));
  expect((await chain.readBalances(to.publicKey())).dollars).toBe(40n * ONE);

  await giveDollars(payer.publicKey(), 41n * ONE);
  await note("paid off the loan", await chain.close(id, payer, 40n * ONE));
  expect((await chain.readPayment(id))!.loan).toBeNull();
});

test("pays a handle on X, whose owner collects with two signed emails", async () => {
  await giveDollars(payer.publicKey(), 10n * ONE);
  const handle = { name: await sha256("ana_01"), x_keys: [(await x.key()).id], mail_keys: [(await mailer.key()).id] };
  const paid = await pay({ recipient: { tag: "Handle", values: [handle] }, amount: 10n * ONE, expires: later(3600) });
  await note("paid the handle", paid);
  const to = await newAccount();
  const body = `${"<p>private</p>".repeat(1500)}\r\n<span> We sent this email to @Ana_01 </span>\r\n</html>\r\n--b--\r\n`;
  const notice = await readNotice(x.send("X <verify@x.com>", "ana@example.com", "New login to X", body), () => x.key());
  const mail = await signedMail(
    readMessage(mailer.send("ana@example.com", "claims@example.org", subjectFor(paid.id, to.publicKey()), "")),
    () => mailer.key(),
  );
  await note("collected", await chain.claim(paid.id, to, to.publicKey(), mail, notice));
  expect((await chain.readBalances(to.publicKey())).dollars).toBe(10n * ONE);
});

test("takes back what nobody collected", async () => {
  const inbox = { owner: await sha256("nobody@example.com"), keys: [(await mailer.key()).id] };
  const paid = await pay({ recipient: { tag: "Email", values: [inbox] }, amount: 40n * ONE, keep, expires: later(25) });
  await note("paid an inbox that never answers", paid);
  await expect(chain.takeBack(paid.id, helper, 0n)).rejects.toThrow();
  await new Promise((resolve) => setTimeout(resolve, 30_000));
  await note("taken back", await chain.takeBack(paid.id, helper, 0n));
  const view = (await chain.readPayment(paid.id))!;
  expect([view.loan, view.isWaiting]).toEqual([null, false]);
});
