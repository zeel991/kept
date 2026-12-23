// Gets the test network ready for people who try the app. `npm run ready`
//
// The network keeps contracts for a week unless someone pays for longer, and a new borrower at Blend
// costs more to store than all the rest of a payment. So this fills the practice market and the pool for
// trades with test dollars from Blend, opens and
// pays off some payments, which leaves their contracts free to be used again, and then pays for
// everything to be kept until `UNTIL`. The code itself costs more: see `scripts/keep-code.sh`.

import {
  BASE_FEE,
  Keypair,
  Operation,
  SorobanDataBuilder,
  Transaction,
  TransactionBuilder,
  type xdr,
} from "@stellar/stellar-sdk";
import { expect, test } from "vitest";
import * as chain from "../src/lib/chain";
import { newSecret, signedMail, subjectFor } from "../src/lib/claim";
import { NETWORK, practice } from "../src/lib/network";
import { giveDollars, newAccount } from "../src/lib/practice";
import { xlmToKeep } from "../src/lib/terms";
import { closeTrade, marketOf, openTrade, readTrading, worthOf } from "../src/lib/trading";
import { readMessage } from "../src/mail/message";
import { sha256 } from "../src/mail/sha256";
import { Provider } from "./provider";

const { ONE, server } = chain;
const UNTIL = new Date(process.env.UNTIL ?? "2027-02-10");
const CONTRACTS = Number(process.env.CONTRACTS ?? 10);
/** What the practice market should have at least. */
const FILL = { dollars: BigInt(process.env.DOLLARS ?? 12_000) * ONE, xlm: BigInt(process.env.XLM ?? 60_000) * ONE };
/** What the pool for trades should have at least. */
const POOL = BigInt(process.env.POOL ?? 5_000) * ONE;
/** The most of Blend's test dollars that should be lent out. Over 95%, nobody can open a loan. */
const MOST_LENT = 0.88;
/** Gives each new account 1,000 of the dollars that Blend lends on the test network. */
const FAUCET = "https://ewqw4hx7oa.execute-api.us-east-1.amazonaws.com/getAssets?userId=";
/** What one transaction may spend here, a little under what the network allows. */
const MOST = 400n * ONE;
const LEDGER_SECONDS = 5;

/** Everything that the calls below read or write, by its name on the network. */
const used = new Map<string, xdr.LedgerKey>();
const simulate = server.simulateTransaction;
server.simulateTransaction = async (...args) => {
  const answer = await simulate(...args);
  if ("transactionData" in answer) {
    const data = answer.transactionData.build();
    for (const key of [...data.resources.footprint.readOnly, ...data.resources.footprint.readWrite]) {
      if (/^\{"contract_(code|data)"/.test(JSON.stringify(key)) && !/"temporary"/.test(JSON.stringify(key))) {
        used.set(JSON.stringify(key), key);
      }
    }
  }
  return answer;
};
const xlm = (amount: bigint) => `${(Number(amount) / 1e7).toFixed(1)} XLM`;

/** A throwaway account with 1,000 test dollars from Blend. */
async function newGiver(tries = 4): Promise<Keypair> {
  const giver = Keypair.random(); // The gift itself accepts the dollars. An account that did so before gets none.
  await server.fundAddress(giver.publicKey());
  const answer = await fetch(FAUCET + giver.publicKey());
  if (!answer.ok) throw new Error(`Blend's faucet says ${answer.status}`);
  const gift = new Transaction((await answer.text()).replaceAll('"', ""), NETWORK);
  gift.sign(giver);
  const { hash } = await server.sendTransaction(gift);
  const { status } = await server.pollTransaction(hash, { attempts: 30 });
  if (status === "SUCCESS") return giver;
  if (!tries) throw new Error(`Blend's gift ended as ${status}`);
  return newGiver(tries - 1); // Sometimes two gifts get in each other's way.
}
const fill = async (contract: string) => (await chain.prepareTransfer(await newGiver(), contract, 1_000n * ONE)).send();

test("fills the practice market", async () => {
  const { market } = practice;
  for (;;) {
    const { xlm, dollars } = await chain.readBalances(market);
    console.log(`the practice market has ${Number(xlm) / 1e7} XLM and ${Number(dollars) / 1e7} dollars`);
    if (xlm >= FILL.xlm && dollars >= FILL.dollars) break;
    if (dollars < FILL.dollars) await fill(market);
    if (xlm < FILL.xlm) {
      const giver = Keypair.random();
      await server.fundAddress(giver.publicKey());
      await chain.giveXlm(market, 9_900n * ONE, giver);
    }
  }
  // One trade, so that everything it touches is among what gets kept.
  const trader = await newAccount();
  await giveDollars(trader.publicKey(), ONE);
  await chain.swapInPractice(trader, true, ONE, 0n);
});

test("lends to Blend, so that others can borrow", async () => {
  for (;;) {
    const lent = await chain.readShareLent();
    console.log(`${(lent * 100).toFixed(1)}% of Blend's test dollars are lent out`);
    if (lent <= MOST_LENT) break;
    await chain.lendDollars(await newGiver(), 1_000n * ONE);
  }
});

test("fills the pool for trades", async () => {
  const { trading } = practice;
  for (;;) {
    const { dollars } = await chain.readBalances(trading);
    console.log(`the pool has ${Number(dollars) / 1e7} dollars`);
    if (dollars >= POOL) break;
    await fill(trading);
  }
  const trader = await newAccount();
  await giveDollars(trader.publicKey(), 20n * ONE);
  const { board } = await readTrading(trader.publicKey());
  console.log(`${Object.keys(board).length} prices are live: ${Object.keys(board).join(" ")}`);
  const { result } = await openTrade(trader, marketOf("BTC")!, true, 20n * ONE, board.BTC.price);
  await closeTrade(trader, result, worthOf(result, board.BTC.price));
});

test("leaves contracts that can be used again", async () => {
  const payer = await newAccount();
  await giveDollars(payer.publicKey(), 20n * ONE);
  const { lends } = await chain.readLendingTerms();
  const price = await chain.readPrice(payer.publicKey());
  const limits = { low: (price * 75n) / 100n, high: (price * 130n) / 100n };
  const keep = { xlm: xlmToKeep(ONE, limits.low, lends), limits };
  const provider = new Provider("example.com");
  const secret = newSecret();
  const recipient: chain.Recipient = {
    tag: "Email",
    values: [{ owner: await sha256("ana@example.com"), keys: [(await provider.key()).id], code: await sha256(secret) }],
  };
  const expires = BigInt(Math.floor(Date.now() / 1000) + 86_400);
  const before = await chain.countFree();
  const ids: string[] = [];
  try {
    for (let i = 0; i < CONTRACTS + before; i++) {
      const { send } = await chain.preparePayment(payer, { recipient, amount: ONE, keep, expires });
      ids.push((await send()).id!);
      console.log(`opened ${ids.at(-1)}`);
    }
  } finally {
    for (const id of ids) {
      const email = provider.send("ana@example.com", "claims@example.org", subjectFor(id, payer.publicKey()), "");
      await chain.claim(id, secret, payer, payer.publicKey(), await signedMail(readMessage(email), () => provider.key()));
      await chain.close(id, payer, ONE);
    }
  }
  const after = await chain.countFree();
  console.log(`free contracts: ${before} before, ${after} now`);
  expect(after).toBeGreaterThanOrEqual(before);
});

test("pays for everything to be kept", async () => {
  const keys = [...used.values()];
  for (let at = 0; at < keys.length; at += 12) await extend(keys.slice(at, at + 12));
});

async function extend(keys: xdr.LedgerKey[]): Promise<void> {
  const { entries, latestLedger } = await server.getLedgerEntries(...keys);
  const target = Math.floor((UNTIL.getTime() - Date.now()) / 1000 / LEDGER_SECONDS);
  const left = Math.min(...entries.map((entry) => (entry.liveUntilLedgerSeq ?? latestLedger) - latestLedger));
  if (left >= target * 0.95) return;
  const fee = await tryToExtend(keys, target);
  if (fee <= MOST) return pay(keys, target, fee);
  if (keys.length > 1) {
    const middle = Math.ceil(keys.length / 2);
    await extend(keys.slice(0, middle));
    return extend(keys.slice(middle));
  }
  if (/^\{"contract_code"/.test(JSON.stringify(keys[0]))) {
    // Code costs thousands, which takes the Stellar CLI. See scripts/keep-code.sh.
    console.log(`left out ${JSON.stringify(keys[0])}, kept for ${Math.round((left * LEDGER_SECONDS) / 86_400)} more days`);
    return;
  }
  // Too much for one transaction, so it goes in steps.
  const step = left + Math.floor((target - left) * (Number((MOST * 9n) / 10n) / Number(fee)));
  const stepFee = await tryToExtend(keys, step);
  if (stepFee > MOST) {
    console.log(`left out ${JSON.stringify(keys[0])}: ${step - left} ledgers more cost ${xlm(stepFee)}`);
    return;
  }
  await pay(keys, step, stepFee);
  return extend(keys);
}

const data = (keys: xdr.LedgerKey[]) => new SorobanDataBuilder().setReadOnly(keys);
let payer: { key: Keypair; left: bigint } | undefined;

async function build(keys: xdr.LedgerKey[], extendTo: number, fee: bigint) {
  if (!payer || payer.left < MOST * 2n) {
    payer = { key: Keypair.random(), left: 9_900n * ONE };
    await server.fundAddress(payer.key.publicKey());
  }
  return new TransactionBuilder(await server.getAccount(payer.key.publicKey()), {
    fee: BASE_FEE,
    networkPassphrase: NETWORK,
  })
    .addOperation(Operation.extendFootprintTtl({ extendTo }))
    .setSorobanData(data(keys).setResourceFee(fee).build())
    .setTimeout(60)
    .build();
}

async function tryToExtend(keys: xdr.LedgerKey[], extendTo: number): Promise<bigint> {
  const answer = await simulate(await build(keys, extendTo, 0n));
  if (!("minResourceFee" in answer)) throw new Error(`Can't extend: ${JSON.stringify(answer)}`);
  return (BigInt(answer.minResourceFee) * 11n) / 10n;
}

async function pay(keys: xdr.LedgerKey[], extendTo: number, fee: bigint) {
  // The trial run knows how much there is to read.
  const trial = await simulate(await build(keys, extendTo, 0n));
  if (!("transactionData" in trial)) throw new Error("Can't extend");
  const source = await server.getAccount(payer!.key.publicKey());
  const transaction = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: NETWORK })
    .addOperation(Operation.extendFootprintTtl({ extendTo }))
    .setSorobanData(trial.transactionData.setResourceFee(fee).build())
    .setTimeout(60)
    .build();
  transaction.sign(payer!.key);
  const { hash } = await server.sendTransaction(transaction);
  const done = await server.pollTransaction(hash, { attempts: 30 });
  expect(done.status).toBe("SUCCESS");
  payer!.left -= fee;
  console.log(`kept ${keys.length} for ${Math.round((extendTo * LEDGER_SECONDS) / 86_400)} days, for ${xlm(fee)}`);
}
