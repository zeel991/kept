// Pays a real inbox, and collects with the email that its owner sent.
//   STEP=open OWNER=<sha-256 of the address> DOMAIN=<its domain> npx vitest run --config vitest.inbox.ts
//   STEP=collect PAYMENT=<id> npx vitest run --config vitest.inbox.ts

import { expect, test } from "vitest";
import * as chain from "../src/lib/chain";
import { destinationIn, signedMail, subjectFor } from "../src/lib/claim";
import { claimAddress, findClaim } from "../src/lib/inbox";
import { giveDollars, newAccount } from "../src/lib/practice";
import { findKey } from "../src/mail/keys";
import { readMessage } from "../src/mail/message";

const { STEP, OWNER = "", DOMAIN = "", PAYMENT = "" } = process.env;
const AMOUNT = 10n * chain.ONE;

test.runIf(STEP === "open")("opens a payment to a real inbox", async () => {
  expect(OWNER).toMatch(/^[0-9a-f]{64}$/);
  const found = [];
  for (const selector of ["20251104", "20230601"]) {
    const key = await findKey(DOMAIN, selector).catch(() => null);
    console.log(`key ${selector}: ${key ? "found" : "none"}`);
    if (key) found.push(key.id);
  }
  expect(found.length).toBeGreaterThan(0);
  const [payer, to] = await Promise.all([newAccount(), newAccount()]);
  await giveDollars(payer.publicKey(), 20n * chain.ONE);
  const owner = Uint8Array.from(Buffer.from(OWNER, "hex"));
  const expires = BigInt(Math.floor(Date.now() / 1000) + 5 * 24 * 3600);
  const recipient = { tag: "Email", values: [{ owner, keys: found }] } as const;
  const { id, send } = await chain.preparePayment(payer, { recipient, amount: AMOUNT, expires } as chain.Order);
  await send();
  const view = await chain.readPayment(id!);
  expect(view.isWaiting).toBe(true);
  expect(await findClaim(id!)).toBeNull(); // The test inbox answers, and holds nothing yet.
  console.log(`TO ${claimAddress(id!)}\nSUBJECT ${subjectFor(id!, to.publicKey())}`);
  console.log(`EXPIRES ${new Date(Number(expires) * 1000).toISOString()}`);
});

test.runIf(STEP === "collect")("collects with the owner's email", async () => {
  const raw = await findClaim(PAYMENT);
  if (!raw) throw new Error("No email with that subject in the test inbox.");
  const message = readMessage(raw);
  // Never the address itself.
  console.log(`signed by ${message.signatures.map((one) => `${one.domain} ${one.selector}`).join(", ") || "nobody"}`);
  const to = destinationIn(message, PAYMENT)!;
  const mail = await signedMail(message);
  const before = (await chain.readBalances(to)).dollars;
  const helper = await newAccount();
  const { hash } = await chain.claim(PAYMENT, helper, to, mail);
  console.log(`COLLECTED https://stellar.expert/explorer/testnet/tx/${hash}`);
  expect((await chain.readBalances(to)).dollars - before).toBe(AMOUNT);
  expect((await chain.readPayment(PAYMENT)).isWaiting).toBe(false);
});
