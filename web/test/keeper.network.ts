// Opens a payment that sells after a tiny move of the live price, and lets the keeper find it and sell.
// `npm run test:keeper`

import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  connect,
  ONE,
  swapOnExchange,
  type Call,
  preparePayment,
  readBalances,
  readLendingTerms,
  readPayment,
  readPrice,
} from "../src/lib/chain";
import { addresses, aquarius } from "../src/lib/network";
import { giveDollars, newAccount } from "../src/lib/practice";
import { xlmToKeep } from "../src/lib/terms";

/** Aquarius's pool on the test network is so small that tests move its price, and nobody moves it back. */
async function setPoolPrice(price: bigint) {
  const pool = await connect<{ get_tokens(): Call<string[]>; get_reserves(): Call<bigint[]> }>(aquarius);
  const [tokens, reserves] = [(await pool.get_tokens()).result, (await pool.get_reserves()).result];
  const [xlm, dollars] = [addresses.xlm, addresses.dollars].map((token) => Number(reserves[tokens.indexOf(token)]));
  const target = Math.sqrt((xlm * dollars * Number(price)) / Number(ONE)); // The dollars that belong in it at that price.
  const trader = await newAccount();
  const isBuy = target > dollars;
  const given = BigInt(Math.round(isBuy ? target - dollars : (xlm * dollars) / target - xlm));
  console.log(`the pool was at $${dollars / xlm}`);
  if (given < ONE) return;
  if (isBuy) await giveDollars(trader.publicKey(), given);
  await swapOnExchange(trader, isBuy, given, 0n);
}

test("the keeper sells at a limit, and the rest comes back", async () => {
  const [payer, shop] = await Promise.all([newAccount(), newAccount()]);
  const [price, { lends }] = await Promise.all([readPrice(""), readLendingTerms()]);
  await setPoolPrice(price);
  // The test network's pool on Aquarius is so small that selling $20 there moves it more than the 2% that
  // the contract allows anyone but the payer. On the real network, $5,000 moves it by about 0.4%.
  const amount = 2n * ONE;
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
  // The contract refuses a price that is over 2% worse than the live one. This leaves 1% for a move since.
  expect(xlm - back).toBeLessThan((amount * ONE * 103n) / (price * 100n));
});
