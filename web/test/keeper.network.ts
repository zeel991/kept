// Opens a payment that sells after a tiny move of the live price, and lets the keeper find it and sell.
// `npm run test:keeper`

import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { ONE, preparePayment, readBalances, readLendingTerms, readPayment, readPrice } from "../src/lib/chain";
import { newAccount } from "../src/lib/practice";
import { xlmToKeep } from "../src/lib/terms";

test("the keeper sells at a limit, and the rest comes back", async () => {
  const [payer, shop] = await Promise.all([newAccount(), newAccount()]);
  const [price, { lends }] = await Promise.all([readPrice(""), readLendingTerms()]);
  const amount = 20n * ONE;
  const limits = { low: price - price / 5_000n, high: price + price / 5_000n };
  const xlm = xlmToKeep(amount, limits.low, lends);
  const order = {
    recipient: { tag: "Address", values: [shop.publicKey()] },
    amount,
    keep: { xlm, limits },
    expires: 0n,
  } as const;
  const { id } = await (await preparePayment(payer, order)).send();
  expect((await readBalances(shop.publicKey())).dollars).toBe(amount);
  const before = (await readBalances(payer.publicKey())).xlm;
  console.log(id, "opened with XLM at", Number(price) / 1e7);

  const KEEPER_STATE = join(mkdtempSync(join(tmpdir(), "keeper-")), "state.json");
  const look = () => {
    const env = { ...process.env, KEEPER_ONCE: "1", KEEPER_STATE };
    const text = execFileSync("node", ["dist-keeper/keeper.js"], { encoding: "utf8", env }).trim();
    console.log(text);
    return text;
  };
  for (let tries = 0; tries < 20; tries++) {
    expect(look()).toMatch(/[1-9]\d* loans were open/); // It has to find ours, even among older ones.
    if (!(await readPayment(id!))?.loan) break;
    await new Promise((done) => setTimeout(done, 60_000));
  }
  expect((await readPayment(id!))?.loan ?? null).toBeNull();
  const back = (await readBalances(payer.publicKey())).xlm - before;
  console.log(`${Number(xlm - back) / 1e7} of ${Number(xlm) / 1e7} XLM sold`);
  expect(back).toBeGreaterThan(xlm / 4n);
});
