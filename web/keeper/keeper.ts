// Watches every open payment, and sells when the price reaches one of its limits. Anyone may run this: the
// contract lets anyone sell at a limit, and gives them nothing but the network's fee to pay. The more
// people run it, the less a payer depends on any of them.
//
//   VITE_NETWORK=real KEEPER_SECRET=S… npm run keeper
//
// The key only pays fees, so use one with a few XLM and nothing else. `KEEPER_ONCE=1` looks once and ends,
// for a scheduler. What it has found is kept in the file `KEEPER_STATE`.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { Address, Keypair, nativeToScVal, scValToNative, xdr, type rpc } from "@stellar/stellar-sdk";
import { ONE, readLendingTerms, readPayment, readPrice, sellToClose, server, type Limits } from "../src/lib/chain";
import { addresses, isFree } from "../src/lib/network";
import { newCaller } from "../src/lib/practice";

const EVERY = 60_000;
/** RPC servers keep events for a week. A little less, so that the first ones are still there when we ask. */
const WEEK = 118_000;
/** The contract sets its own limit once a price is reached. */
const ANY_AMOUNT = 1_000_000_000n * ONE;
const STATE = process.env.KEEPER_STATE ?? "keeper.json";

interface State {
  /** The next ledger to read events from. */
  from: number;
  /** Every contract that has ever held a payment. */
  contracts: string[];
}
interface Open {
  id: string;
  limits: Limits;
}

const log = (...what: unknown[]) => console.log(new Date().toISOString(), ...what);

/** Adds the payments that opened since the last look. */
async function findNew(state: State): Promise<State> {
  const { latestLedger, oldestLedger } = await server.getHealth();
  if (state.from && state.from < oldestLedger) log("WARNING: this was off for over a week, so some payments may be missing");
  const contracts = new Set(state.contracts);
  const opened = nativeToScVal("opened", { type: "symbol" }).toXdr("base64");
  const filters: rpc.Api.EventFilter[] = [{ type: "contract", contractIds: [addresses.desk], topics: [[opened, "**"]] }];
  const limit = 1000;
  const startLedger = Math.max(state.from || latestLedger - WEEK, oldestLedger);
  let page = await server.getEvents({ startLedger, filters, limit });
  for (;;) {
    for (const { value } of page.events) contracts.add(scValToNative(value).payment);
    // One answer covers only so many ledgers, even if it is empty. Its cursor says how far it got.
    if (ledgerOf(page.cursor) >= page.latestLedger) return { from: page.latestLedger, contracts: [...contracts] };
    page = await server.getEvents({ cursor: page.cursor, filters, limit });
  }
}

/** A cursor starts with a number that has the ledger in its upper half. */
const ledgerOf = (cursor: string) => Number(BigInt(cursor.split("-")[0]) >> 32n);

const instanceOf = (contract: string) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: Address.fromString(contract).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );

/** The payments that have a loan now. One look at the ledger covers 200 contracts. */
async function readOpen(contracts: string[]): Promise<Open[]> {
  const found: Open[] = [];
  for (let at = 0; at < contracts.length; at += 200) {
    const { entries } = await server.getLedgerEntries(...contracts.slice(at, at + 200).map(instanceOf));
    for (const { val: data } of entries) {
      if (data.type !== "contractData" || data.value.val.type !== "scvContractInstance") continue;
      const fields = data.value.val.value.storage ?? [];
      const storage = new Map(fields.map(({ key, val }) => [scValToNative(key)[0], scValToNative(val)]));
      if (!storage.has("Limits")) continue;
      const contract = Address.fromScAddress(data.value.contract).toString();
      found.push({ id: `${contract}-${storage.get("Number")}`, limits: storage.get("Limits") });
    }
  }
  return found;
}

/** Whether to try. The contract decides, also about a loan whose interest has grown too much to wait. */
async function isTime({ id, limits }: Open, price: bigint): Promise<boolean> {
  if (price <= limits.low || price >= limits.high) return true;
  if (price > (limits.low * 115n) / 100n) return false;
  const [view, { lends }] = await Promise.all([readPayment(id), readLendingTerms()]);
  return Boolean(view?.loan) && Number(view!.loan!.xlm * price) * lends < Number(view!.loan!.owed * ONE) * 1.02;
}

async function look(state: State, key: Keypair): Promise<State> {
  const next = await findNew(state);
  const [open, price] = await Promise.all([readOpen(next.contracts), readPrice(addresses.desk)]);
  let sold = 0;
  for (const one of open) {
    if (!(await isTime(one, price))) continue;
    try {
      const { hash } = await sellToClose(one.id, key, ANY_AMOUNT);
      sold++;
      log("sold for", one.id, hash);
    } catch (error) {
      // Another keeper was faster, or the exchange is too far from the live price. The next look tries again.
      log("couldn't sell for", one.id, String(error).slice(0, 300));
    }
  }
  const { length } = next.contracts;
  log(`XLM is at $${Number(price) / Number(ONE)}. ${length} contracts, ${open.length} loans were open, ${sold} sold`);
  return next;
}

const secret = process.env.KEEPER_SECRET;
if (!secret && !isFree) throw new Error("KEEPER_SECRET is missing: a key with a few XLM for fees, and nothing else.");
const key = secret ? Keypair.fromSecret(secret) : await newCaller();
let state: State = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : { from: 0, contracts: [] };
for (let failed = 0; ; await new Promise((done) => setTimeout(done, EVERY))) {
  try {
    state = await look(state, key);
    writeFileSync(STATE, JSON.stringify(state));
    failed = 0;
  } catch (error) {
    log("the network didn't answer", String(error).slice(0, 300));
    if (++failed === 10 || process.env.KEEPER_ONCE) process.exit(1); // Whatever started this should tell someone.
  }
  if (process.env.KEEPER_ONCE) break;
}
