// Gets the test network ready for people who try the app. `npm run ready`
//
// The network keeps contracts for a week unless someone pays for longer, and a new borrower at Blend
// costs more to store than all the rest of a payment. So this fills the practice market, opens and
// pays off some payments, which leaves their contracts free to be used again, and then pays for
// everything to be kept until `UNTIL`. The code itself costs more: see `scripts/keep-code.sh`.

import { BASE_FEE, Keypair, Operation, SorobanDataBuilder, TransactionBuilder, type xdr } from "@stellar/stellar-sdk";
import { expect, test } from "vitest";
import * as chain from "../src/lib/chain";
import { signedMail, subjectFor } from "../src/lib/claim";
import { giveDollars, newAccount } from "../src/lib/practice";
import { xlmToKeep } from "../src/lib/terms";
import { readMessage } from "../src/mail/message";
import { sha256 } from "../src/mail/sha256";
import { Provider } from "./provider";

const { ONE, server } = chain;
const UNTIL = new Date(process.env.UNTIL ?? "2027-02-10");
const CONTRACTS = Number(process.env.CONTRACTS ?? 10);
/** What the practice market should have at least. */
const FILL = { dollars: BigInt(process.env.DOLLARS ?? 6_000) * ONE, xlm: BigInt(process.env.XLM ?? 60_000) * ONE };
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

test("fills the practice market", async () => {
  const { market } = chain.addresses;
  for (;;) {
    const { xlm, dollars } = await chain.readBalances(market);
    console.log(`the practice market has ${Number(xlm) / 1e7} XLM and ${Number(dollars) / 1e7} dollars`);
    if (xlm >= FILL.xlm && dollars >= FILL.dollars) break;
    const giver = Keypair.random();
    await server.fundAddress(giver.publicKey());
    if (dollars < FILL.dollars) await chain.borrowFor(market, 600n * ONE, 9_400n * ONE, giver);
    else await chain.giveXlm(market, 9_900n * ONE, giver);
  }
  // One trade, so that everything it touches is among what gets kept.
  const trader = await newAccount();
  await giveDollars(trader.publicKey(), ONE);
  await chain.buyXlm(trader, ONE, 0n);
});

test("leaves contracts that can be used again", async () => {
  const payer = await newAccount();
  await giveDollars(payer.publicKey(), 20n * ONE);
  const { lends } = await chain.readLendingTerms();
  const price = await chain.readPrice(payer.publicKey());
  const limits = { low: (price * 75n) / 100n, high: (price * 130n) / 100n };
  const keep = { xlm: xlmToKeep(ONE, limits.low, lends), limits };
  const provider = new Provider("example.com");
  const recipient: chain.Recipient = {
    tag: "Email",
    values: [{ owner: await sha256("ana@example.com"), keys: [(await provider.key()).id] }],
  };
  const expires = BigInt(Math.floor(Date.now() / 1000) + 86_400);
  const before = await chain.countFree();
  const ids: string[] = [];
  try {
    for (let i = 0; i < CONTRACTS + before; i++) {
      const { fee, send } = await chain.preparePayment(payer, { recipient, amount: ONE, keep, expires });
      ids.push((await send()).id!);
      console.log(`opened ${ids.at(-1)}, for up to ${xlm(fee)}`);
    }
  } finally {
    for (const id of ids) {
      const email = provider.send("ana@example.com", "claims@example.org", subjectFor(id, payer.publicKey()), "");
      await chain.claim(id, payer, payer.publicKey(), await signedMail(readMessage(email), () => provider.key()));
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
    networkPassphrase: chain.NETWORK,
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
  const transaction = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: chain.NETWORK })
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
