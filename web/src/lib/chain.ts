// Everything that this app asks of the contracts, or tells them.

import {
  contract,
  Keypair,
  Operation,
  rpc,
  scValToNative,
  SorobanDataBuilder,
  Transaction,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { addresses, aquarius, isPractice, NETWORK, practice, RPC_URL, USDC } from "./network";
import { mayCountRewards } from "./rewards";
import type { Wallet } from "./wallet";

/** Who signs: a key that this app made for practice, or the person's own wallet. */
export type Signer = Keypair | Wallet;

/** What a trial run found that storing would cost. */
const storageFees = new WeakMap<object, bigint>();

/** The ledger of the last transaction that this page saw arrive. */
let lastChange = 0;

export const server = new (class extends rpc.Server {
  // The public server sometimes has too much to do. Asking again a moment later works.
  override simulateTransaction = patient(async (...args: Parameters<rpc.Server["simulateTransaction"]>) => {
    const answer = await super.simulateTransaction(...args);
    if ("transactionData" in answer) {
      mayCountRewards(answer.transactionData);
      // The SDK can't build a transaction with a fee over 429 XLM. `finish` puts the fee back.
      storageFees.set(answer, BigInt(answer.transactionData.build().resourceFee));
      answer.transactionData.setResourceFee(0);
    }
    return answer;
  });
  override getAccount = patient(super.getAccount.bind(this));
  override getLedgerEntries = patient(super.getLedgerEntries.bind(this));
  override getTransaction = async (hash: string) => {
    const answer = await super.getTransaction(hash);
    if (answer.status === "SUCCESS") lastChange = Math.max(lastChange, answer.ledger);
    return answer;
  };
})(RPC_URL);

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** Behind the one address are several servers, and some are a few seconds late. */
const LATE_MS = 15_000;
/** One that hasn't seen our last transaction yet gets asked again. */
const isLate = (answer: unknown) =>
  typeof answer === "object" && answer !== null && "latestLedger" in answer && Number(answer.latestLedger) < lastChange;

function patient<Args extends unknown[], T>(ask: (...args: Args) => Promise<T>, tries = 5): (...args: Args) => Promise<T> {
  return async (...args) => {
    const start = Date.now();
    const canWait = () => Date.now() - start < LATE_MS;
    for (let left = tries; ; ) {
      try {
        const answer = await ask(...args);
        if (!isLate(answer) || !canWait()) return answer;
        await pause(700);
      } catch (error) {
        const text = error instanceof Error ? error.message : JSON.stringify(error);
        // The app only asks for accounts that it has just opened.
        if (/account not found/i.test(text) && canWait()) await pause(700);
        else if (--left > 0 && /queue full|retry later|too many|\b(429|502|503|504)\b|failed to fetch/i.test(text)) {
          await pause((tries - left) * 1_000);
        } else throw error;
      }
    }
  };
}

/** Dollars, XLM and prices all have 7 decimals. A price is dollars for one XLM. */
export const ONE = 10_000_000n;

export type Call<T> = Promise<contract.AssembledTransaction<T>>;
type Enum<Tag extends string, Value> = { tag: Tag; values: readonly [Value] };

export interface Limits {
  low: bigint;
  high: bigint;
}
export interface Keep {
  xlm: bigint;
  limits: Limits;
}
export interface Loan {
  owed: bigint;
  xlm: bigint;
  limits: Limits;
}
export interface Inbox {
  owner: Uint8Array;
  keys: Uint8Array[];
  code: Uint8Array;
}
export interface Handle {
  name: Uint8Array;
  x_keys: Uint8Array[];
  mail_keys: Uint8Array[];
  code: Uint8Array;
}
export type Recipient = Enum<"Address", string> | Enum<"Email", Inbox> | Enum<"Handle", Handle>;
export interface Terms {
  payer: string;
  recipient: Recipient;
  amount: bigint;
  expires: bigint;
}
export interface SignedMail {
  headers: Uint8Array;
  signature: Uint8Array;
  modulus: Uint8Array;
}
export interface Ending {
  state: Uint8Array;
  hashed: number;
  text: Uint8Array;
}
interface Reserve {
  config: Record<"index" | "c_factor" | "l_factor" | "util" | "r_base" | "r_one" | "r_two" | "r_three", number>;
  data: Record<"b_rate" | "d_rate" | "b_supply" | "d_supply" | "ir_mod", bigint>;
}

interface Desk {
  pay(args: {
    payer: string;
    recipient: Recipient;
    amount: bigint;
    keep: Keep | undefined;
    expires: bigint;
    salt: Uint8Array;
  }): Call<readonly [string, number]>;
  count_free(): Call<number>;
}
/** Finished contracts are used again, so every call names the payment that it means. */
interface Payment {
  status(args: { number: number }): Call<{ terms: Terms; is_waiting: boolean } | null>;
  loan(args: { number: number }): Call<Loan | null>;
  settle(args: { number: number; helper: string; most: bigint }): Call<void>;
  close(args: { number: number; most: bigint }): Call<void>;
  set_limits(args: { number: number; limits: Limits }): Call<void>;
  sell(args: { number: number; most: bigint }): Call<void>;
  claim(args: {
    number: number;
    to: string;
    mail: SignedMail;
    notice: readonly [SignedMail, Ending] | undefined;
    secret: Uint8Array;
  }): Call<void>;
  take_back(args: { number: number; helper: string; most: bigint }): Call<void>;
  /** Only payments from after Dec 23 have it, and they accept the readable subject. */
  subject?(args: { number: number; to: string }): Call<Buffer>;
}
interface Feed {
  set(args: { person: string; percent: number }): Call<void>;
  lastprice(args: { asset: Enum<"Stellar", string> | Enum<"Other", string> }): Call<{ price: bigint } | null>;
}
/** Our sellers and the practice market can do this. */
interface Seller {
  sell_and_pay(args: { person: string; to: string; dollars: bigint; most: bigint }): Call<bigint>;
}
interface Market extends Seller {
  buy(args: { person: string; dollars: bigint; least: bigint }): Call<bigint>;
  sell(args: { person: string; xlm: bigint; least: bigint }): Call<bigint>;
  give(args: { to: string; dollars: bigint }): Call<void>;
}
/** Soroswap's router, as far as we use it. A path goes from the token that is sold to the one that is bought. */
interface Router {
  router_get_amounts_out(args: { amount_in: bigint; path: string[] }): Call<contract.Result<bigint[]>>;
  router_get_amounts_in(args: { amount_out: bigint; path: string[] }): Call<contract.Result<bigint[]>>;
  swap_exact_tokens_for_tokens(args: {
    amount_in: bigint;
    amount_out_min: bigint;
    path: string[];
    to: string;
    deadline: bigint;
  }): Call<contract.Result<bigint[]>>;
}
/** One of Aquarius's pools. A token is known by its place in `get_tokens`. */
interface TradingPool {
  get_tokens(): Call<string[]>;
  estimate_swap(args: { in_idx: number; out_idx: number; in_amount: bigint }): Call<bigint>;
  estimate_swap_strict_receive(args: { in_idx: number; out_idx: number; out_amount: bigint }): Call<bigint>;
  swap(args: { user: string; in_idx: number; out_idx: number; in_amount: bigint; out_min: bigint }): Call<bigint>;
}
interface Token {
  balance(args: { id: string }): Call<bigint>;
  transfer(args: { from: string; to: string; amount: bigint }): Call<void>;
}
interface Pool {
  get_config(): Call<{ bstop_rate: number }>;
  get_positions(args: { address: string }): Call<{ supply: Map<number, bigint> }>;
  get_reserve(args: { asset: string }): Call<Reserve>;
  submit(args: {
    from: string;
    spender: string;
    to: string;
    requests: { request_type: number; address: string; amount: bigint }[];
  }): Call<unknown>;
}

/** The function descriptions of each contract, which come from the network once. */
const specs = new Map<string, Promise<contract.Spec>>();

export async function connect<T>(contractId: string, signer?: Signer, code = contractId): Promise<T> {
  const options = { contractId, rpcUrl: RPC_URL, networkPassphrase: NETWORK, server };
  const load = async () => {
    const isHash = code !== contractId;
    return (await (isHash ? contract.Client.fromWasmHash(code, options) : contract.Client.from(options))).spec;
  };
  if (!specs.has(code)) specs.set(code, load());
  const spec = await specs.get(code)!.catch((error) => {
    specs.delete(code);
    throw error;
  });
  const signing = signer && { publicKey: signer.publicKey(), signTransaction: asOption(signer) };
  return new contract.Client(spec, { ...options, ...signing }) as T;
}

const desk = (signer?: Signer) => connect<Desk>(addresses.desk, signer);
const feed = (signer?: Signer) => connect<Feed>(isPractice ? practice.feed : addresses.reflector, signer);
const pool = (signer?: Signer) => connect<Pool>(addresses.pool, signer);
const market = (signer?: Signer) => connect<Market>(practice.market, signer);
const router = (signer?: Signer) => connect<Router>(practice.soroswap, signer);
const tradingPool = (signer?: Signer) => connect<TradingPool>(aquarius, signer);
const token = (id: string, signer?: Signer) => connect<Token>(id, signer);
/**
 * A payment's id is its contract and its number there, as in `C…-3`. Each contract is read with its own
 * code's description, because a payment from before an upgrade of the desk runs older code.
 */
async function payment(id: string, signer?: Signer) {
  const [address, number] = id.split("-");
  return { client: await connect<Payment>(address, signer), number: Number(number) };
}

export interface Sent {
  hash: string;
}

/** What a transaction may use, with some room: the real one runs a few seconds after its trial. */
function withResources(data: xdr.SorobanTransactionData, fee: bigint): xdr.SorobanTransactionData {
  const { instructions, diskReadBytes, writeBytes } = data.resources;
  const more = (used: number) => Math.ceil(used * 1.15) + 1000;
  return new SorobanDataBuilder(data)
    .setResources(more(instructions), more(diskReadBytes), more(writeBytes))
    .setResourceFee(fee)
    .build();
}

// Storing anything on the test network has become so dear that one payment can cost hundreds of its
// XLM. So in practice a throwaway account of this page pays all fees, and nobody's XLM shrinks because
// of them. Everywhere else, people pay their own.

let feePayer: Promise<{ key: Keypair; left: bigint }> | undefined;

export const openFeePayer = () =>
  (feePayer = (async () => {
    const key = Keypair.random();
    await server.fundAddress(key.publicKey());
    return { key, left: 9_900n * ONE };
  })());

async function payerOf(fee: bigint): Promise<Keypair> {
  let payer = await feePayer?.catch(() => undefined);
  if (!payer || payer.left < fee) payer = await openFeePayer();
  payer.left -= fee;
  return payer.key;
}

/** An account's transactions carry a running number, so each has to wait for the one before. */
let lastSent: Promise<unknown> = Promise.resolve();
let sentCount = 0;
export function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const turn = lastSent.then(work, work);
  lastSent = turn.catch(() => {});
  return turn;
}

const toHex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

/** The network took the transaction and undid all of it, except for the fee. */
export class FailedOnNetwork extends Error {}
/** The network took nothing, because the server that was asked hasn't seen this account's last transaction yet. */
class TooSoon extends FailedOnNetwork {}

// Every transaction of an account carries the next number. The network's servers aren't all equally fast, so one of them
// may still give out a number that is used already, also by another tab of this browser.
const LAST = "pata.last";
const storage = "localStorage" in globalThis ? localStorage : new Map<string, string>();
const readLast = (): [account: string, number: string][] =>
  JSON.parse((storage instanceof Map ? storage.get(LAST) : storage.getItem(LAST)) ?? "[]");
const lastNumber = (account: string) => BigInt(readLast().find(([one]) => one === account)?.[1] ?? 0);
function keepLast({ source, sequence }: Transaction) {
  const all = JSON.stringify([[source, sequence], ...readLast().filter(([one]) => one !== source)].slice(0, 8));
  storage instanceof Map ? storage.set(LAST, all) : storage.setItem(LAST, all);
}
const isNew = ({ source, sequence }: Transaction) => BigInt(sequence) > lastNumber(source);

/** Builds a transaction with a number that isn't used yet. */
async function build<T>(start: () => Call<T>): Promise<contract.AssembledTransaction<T>> {
  for (let triesLeft = 8; ; triesLeft--) {
    const ready = await start();
    if (!ready.built || isNew(ready.built) || !triesLeft) return ready;
    await pause(1_000);
  }
}

/** The most that a transaction offers to be taken before others when the network is busy: a thousandth of an XLM. */
const TO_GET_IN = 10_000n;
/** The same in practice, for each step. The test network gets crowded too, and its XLM is free. */
const TO_GET_IN_FREE = 2_000_000n;

/** What the network can take for a transaction that has passed its trial run. */
const feeOf = (ready: contract.AssembledTransaction<unknown>) => (storageFees.get(ready.simulation!)! * 6n) / 5n;

/** How the SDK wants whoever signs. */
const asOption = (signer: Signer) =>
  signer instanceof Keypair ? signer : async (xdr: string) => ({ signedTxXdr: await signer.sign(xdr) });

async function signWith(signer: unknown, transaction: Transaction): Promise<Transaction> {
  if (signer instanceof Keypair) {
    transaction.sign(signer);
    return transaction;
  }
  const { signedTxXdr } = await (signer as (xdr: string) => Promise<{ signedTxXdr: string }>)(transaction.toXDR());
  const signed = new Transaction(signedTxXdr, NETWORK);
  if (toHex(signed.hash()) !== toHex(transaction.hash())) throw new Error("The wallet signed something else.");
  return signed;
}

/** `onSend` gets the hash just before the transaction leaves. */
async function finish<T>(
  ready: contract.AssembledTransaction<T>,
  onSend?: (hash: string) => void,
): Promise<Sent & { result: T }> {
  sentCount++;
  const { transactionData } = ready.simulationData; // Throws if the trial run failed.
  const fee = feeOf(ready);
  const envelope = ready.built!.toEnvelope();
  if (envelope.type !== "envelopeTypeTx") throw new Error("Unknown kind of transaction");
  const ext = xdr.TransactionExt.sorobanData(withResources(transactionData, fee));
  Object.assign(envelope.value.tx, { ext, ...(!isPractice && { fee: Number(fee + TO_GET_IN) }) });
  const signed = await signWith(ready.options.signTransaction, new Transaction(envelope, NETWORK));
  const done = await deliver(isPractice ? await payFeeFor(signed, fee) : signed, onSend);
  return { hash: done.hash, result: ready.options.parseResultXdr(done.returnValue!) };
}

async function payFeeFor(transaction: Transaction, fee: bigint) {
  const payer = await payerOf(fee + 2n * TO_GET_IN_FREE);
  const outer = TransactionBuilder.buildFeeBumpTransaction(payer, `${TO_GET_IN_FREE}`, transaction, NETWORK);
  outer.sign(payer);
  return outer;
}

/** Sends a signed transaction and waits until it is on the network. */
async function deliver(transaction: Parameters<rpc.Server["sendTransaction"]>[0], onSend?: (hash: string) => void) {
  onSend?.(toHex(transaction.hash()));
  const { hash, status, errorResult } = await server.sendTransaction(transaction);
  if (status !== "PENDING") {
    const reason = JSON.stringify(errorResult);
    const NotTaken = status === "TRY_AGAIN_LATER" || reason?.includes("tx_bad_seq") ? TooSoon : Error;
    throw new NotTaken(`The network didn't take ${hash}: ${status} ${reason}`);
  }
  const done = await server.pollTransaction(hash, { attempts: 60 });
  if (done.status !== "NOT_FOUND") keepLast("innerTransaction" in transaction ? transaction.innerTransaction : transaction);
  if (done.status === "FAILED") {
    throw new FailedOnNetwork(`Transaction ${hash} failed on the network: ${JSON.stringify(done.resultXdr.result)}`);
  }
  if (done.status !== "SUCCESS") throw new Error(`Transaction ${hash} didn't arrive on the network in time.`);
  return { hash, returnValue: done.returnValue };
}

/** On Stellar, an account has to accept a token before anyone can send it. */
export async function acceptDollars(signer: Signer) {
  const source = await server.getAccount(signer.publicKey());
  if (BigInt(source.sequenceNumber()) < lastNumber(signer.publicKey())) throw new TooSoon("tx_bad_seq");
  const transaction = new TransactionBuilder(source, { fee: `${TO_GET_IN}`, networkPassphrase: NETWORK })
    .addOperation(Operation.changeTrust({ asset: USDC }))
    .setTimeout(300)
    .build();
  await deliver(await signWith(asOption(signer), transaction));
}

/** Whether an account is on the network, and whether it can receive dollars. */
export async function readReadiness(address: string): Promise<"missing" | "no dollars" | "ready"> {
  const isThere = await server.getAccountEntry(address).then(
    () => true,
    (error) => {
      if (/not found/i.test(String(error))) return false;
      throw error;
    },
  );
  if (!isThere) return "missing";
  return server.getTrustline(address, USDC).then(
    () => "ready" as const,
    (error) => {
      if (/not found/i.test(String(error))) return "no dollars" as const;
      throw error;
    },
  );
}

export const send = <T>(start: () => Call<T>): Promise<Sent & { result: T }> =>
  inTurn(async () => {
    for (let triesLeft = 4; ; triesLeft--) {
      try {
        return await finish(await build(start));
      } catch (error) {
        if (!(error instanceof TooSoon) || !triesLeft) throw error;
        await pause(2_000);
      }
    }
  });
export const read = async <T>(call: Call<T>): Promise<T> => (await call).result;

// Paying.

export interface Order {
  recipient: Recipient;
  amount: bigint;
  keep?: Keep;
  expires: bigint;
}

/** A payment that has passed its trial run, and only has to be sent. */
export interface Prepared {
  /** The most that the network takes for it, in XLM. In practice, the app pays that. */
  fee: bigint;
  send: (onSend?: (hash: string) => void) => Promise<Sent & Outcome>;
}
export interface Outcome {
  /** Money that goes straight to an address has none. */
  id: string | null;
  /** The XLM that a payment took, or the part of a trade. */
  sold?: bigint;
}

const idOf = (address: string, number: number) => `${address}-${number}`;

/** What became of a payment that was sent. `null` while the network doesn't know it. */
export async function readOutcome(hash: string): Promise<Outcome | "failed" | null> {
  const found = await server.getTransaction(hash);
  if (found.status !== "SUCCESS") return found.status === "FAILED" ? "failed" : null;
  const result = found.returnValue && scValToNative(found.returnValue);
  if (Array.isArray(result)) return { id: idOf(result[0], result[1]) };
  return { id: null, ...(typeof result === "bigint" && { sold: result }) };
}

export async function prepare<T>(start: () => Call<T>, read: (result: T) => Outcome): Promise<Prepared> {
  const tryOut = async () => {
    const ready = await build(start);
    ready.simulationData; // Throws if the trial run failed.
    return ready;
  };
  const [first, count] = await inTurn(async () => [await tryOut(), sentCount] as const);
  const send = (onSend?: (hash: string) => void) =>
    inTurn(async () => {
      // If the account has sent something since then, the number of this transaction is taken.
      let ready = count === sentCount ? first : await tryOut();
      // A wallet asks its owner every time, so it gets one try.
      for (let triesLeft = isPractice ? 5 : 0; ; triesLeft--) {
        try {
          const { hash, result } = await finish(ready, onSend);
          return { hash, ...read(result) };
        } catch (error) {
          // Someone else may have taken the same free contract a moment before. Nothing was paid then.
          // If two people collide, a pause of a different length for each keeps them apart.
          if (!(error instanceof FailedOnNetwork) || !triesLeft) throw error;
          console.warn(`Trying again: ${error.message}`);
          await new Promise((done) => setTimeout(done, Math.random() * 6_000));
          ready = await tryOut();
        }
      }
    });
  return { send, fee: feeOf(first) + TO_GET_IN };
}

/** Opens a payment in a contract to itself, which holds the loan and any dollars that wait. */
export async function preparePayment(payer: Signer, order: Order): Promise<Prepared> {
  const salt = crypto.getRandomValues(new Uint8Array(32));
  const client = await desk(payer);
  return prepare(
    () => client.pay({ payer: payer.publicKey(), keep: undefined, ...order, salt }),
    ([address, number]) => ({ id: idOf(address, number) }),
  );
}

/** How many contracts of finished payments wait to be used again. */
export const countFree = async () => read((await desk()).count_free());

/** Dollars to an address need no payment contract. */
export async function prepareTransfer(from: Signer, to: string, amount: bigint): Promise<Prepared> {
  const client = await token(addresses.dollars, from);
  return prepare(
    () => client.transfer({ from: from.publicKey(), to, amount }),
    () => ({ id: null }),
  );
}

export interface PaymentView {
  id: string;
  terms: Terms;
  isWaiting: boolean;
  loan: Loan | null;
}

/** `null` once the payment is over and its contract has moved on to another one. */
export async function readPayment(id: string): Promise<PaymentView | null> {
  if (!/^C[A-Z2-7]{55}-\d+$/.test(id)) return null;
  const { client, number } = await payment(id);
  const [status, loan] = await Promise.all([read(client.status({ number })), read(client.loan({ number }))]);
  return status && { id, terms: status.terms, isWaiting: status.is_waiting, loan };
}

/** Whether a payment accepts the readable subject: only its code knows, and newer code says so. */
export async function takesReadableSubject(id: string): Promise<boolean> {
  const { client } = await payment(id);
  return typeof client.subject === "function";
}

/** Interest grows between signing and arriving. This leaves room for it, and what's left comes back. */
export const withRoom = (owed: bigint) => owed + owed / 1000n + ONE / 100n;

export const settle = async (id: string, helper: Signer, owed: bigint) => {
  const { client, number } = await payment(id, helper);
  return send(() => client.settle({ number, helper: helper.publicKey(), most: withRoom(owed) }));
};
export const close = async (id: string, payer: Signer, owed: bigint) => {
  const { client, number } = await payment(id, payer);
  return send(() => client.close({ number, most: withRoom(owed) }));
};
/** Pays the loan off by selling XLM on the exchange. At a limit, anyone may call it, as `caller`. */
export const sellToClose = async (id: string, caller: Signer, expected: bigint) => {
  const { client, number } = await payment(id, caller);
  return send(() => client.sell({ number, most: atMost(expected) }));
};
export const setLimits = async (id: string, payer: Signer, limits: Limits) => {
  const { client, number } = await payment(id, payer);
  return send(() => client.set_limits({ number, limits }));
};
export const takeBack = async (id: string, helper: Signer, missing: bigint) => {
  const { client, number } = await payment(id, helper);
  return send(() => client.take_back({ number, helper: helper.publicKey(), most: withRoom(missing) }));
};
export const claim = async (
  id: string,
  secret: Uint8Array,
  sender: Signer,
  to: string,
  mail: SignedMail,
  notice?: [SignedMail, Ending],
) => {
  const { client, number } = await payment(id, sender);
  return send(() => client.claim({ number, to, mail, notice, secret }));
};

// Prices and balances.

/** The price of XLM. In practice, each person can have their own. */
export async function readPrice(person: string): Promise<bigint> {
  const asset = isPractice
    ? { tag: "Stellar" as const, values: [person] as const }
    : { tag: "Other" as const, values: ["XLM"] as const };
  const last = await read((await feed()).lastprice({ asset }));
  if (!last) throw new Error("There is no price for XLM right now.");
  return last.price / 10n ** 7n; // Reflector's prices have 14 decimals.
}

/** Moves the price that this person's payments go by, as a percentage of the real one. */
export const setPrice = async (person: Signer, percent: number) => {
  const client = await feed(person);
  return send(() => client.set({ person: person.publicKey(), percent }));
};

export interface Balances {
  xlm: bigint;
  dollars: bigint;
}

export async function readBalances(id: string): Promise<Balances> {
  const balance = async (asset: string) => read((await token(asset)).balance({ id })).catch(() => 0n);
  const [xlm, dollars] = await Promise.all([balance(addresses.xlm), balance(addresses.dollars)]);
  return { xlm, dollars };
}

export interface LendingTerms {
  /** Dollars that Blend lends for each dollar of XLM. */
  lends: number;
  /** Interest in a year, as a share of the loan. */
  interest: number;
  /** What dollars earn there in a year. */
  earns: number;
}

export async function readLendingTerms(): Promise<LendingTerms> {
  const client = await pool();
  const [xlm, dollars] = await Promise.all(
    [addresses.xlm, addresses.dollars].map((asset) => read(client.get_reserve({ asset }))),
  );
  const { bstop_rate } = await read(client.get_config());
  const interest = borrowRate(dollars);
  return {
    lends: (xlm.config.c_factor * dollars.config.l_factor) / 1e14,
    interest,
    // Borrowers pay for the part that is lent out, and Blend's insurance fund takes its share.
    earns: interest * shareLent(dollars) * (1 - bstop_rate / 1e7),
  };
}

/** How much of the dollars at Blend is lent out. */
export const readShareLent = async () => shareLent(await read((await pool()).get_reserve({ asset: addresses.dollars })));

const shareLent = ({ data }: Reserve) => Number(data.d_supply * data.d_rate) / Number(data.b_supply * data.b_rate);

/** Dollars that this person has lent to Blend, with what they have earned. */
export async function readEarning(address: string): Promise<bigint> {
  const client = await pool();
  const [positions, { config, data }] = await Promise.all([
    read(client.get_positions({ address })),
    read(client.get_reserve({ asset: addresses.dollars })),
  ]);
  return ((new Map(positions.supply).get(config.index) ?? 0n) * data.b_rate) / 10n ** 12n;
}

// Blend's numbers for what someone wants from the pool.
const [LEND, TAKE_OUT, PLEDGE, BORROW] = [0, 1, 2, 4];

/** Lends dollars to Blend, which can be taken out again at any time. */
export const lendDollars = async (person: Signer, amount: bigint) => {
  const client = await pool(person);
  const id = person.publicKey();
  const requests = [{ request_type: LEND, address: addresses.dollars, amount }];
  return send(() => client.submit({ from: id, spender: id, to: id, requests }));
};
/** Takes dollars out of Blend, straight to `to`. An amount over the balance takes all of it. */
export async function prepareTakingOut(person: Signer, to: string, amount: bigint): Promise<Prepared> {
  const client = await pool(person);
  const id = person.publicKey();
  const requests = [{ request_type: TAKE_OUT, address: addresses.dollars, amount }];
  return prepare(
    () => client.submit({ from: id, spender: id, to, requests }),
    () => ({ id: null }),
  );
}

/** Blend's interest rate: three slopes, by the share of the pool that is lent out. */
function borrowRate({ config, data }: Reserve): number {
  const used = shareLent({ config, data });
  const [target, base, one, two, three] = [config.util, config.r_base, config.r_one, config.r_two, config.r_three].map(
    (value) => value / 1e7,
  );
  const share = (from: number, to: number) => Math.min(Math.max((used - from) / (to - from), 0), 1);
  const modifier = Number(data.ir_mod) / 1e7;
  return (base + one * share(0, target) + two * share(target, 0.95)) * modifier + three * share(0.95, 1);
}

export const giveXlm = async (to: string, amount: bigint, from: Signer) => {
  const client = await token(addresses.xlm, from);
  return send(() => client.transfer({ from: from.publicKey(), to, amount }));
};

/** Test dollars from the practice market. Anyone may ask for them. */
export const takePracticeDollars = async (to: string, dollars: bigint, signer: Signer) => {
  const client = await market(signer);
  return send(() => client.give({ to, dollars }));
};

// Trading. Where a trade goes is decided in market.ts.

export const SWAP_FEE = 3n;
/** The most that one trade moves. More than this would shift Soroswap's price too far, and it is enough for a start. */
export const MOST_SWAP = 500n * ONE;
/** A trade may end up this much worse than its quote, in thousandths. */
const SLIP = 10n;
export const atLeast = (expected: bigint) => (expected * (1000n - SLIP)) / 1000n;
export const atMost = (expected: bigint) => (expected * (1000n + SLIP)) / 1000n;

/** How much XLM the exchange gives for `dollars`, or takes for them. */
export async function askExchange(isBuy: boolean, dollars: bigint): Promise<bigint> {
  if (!isPractice) {
    const { client, xlm, cash } = await openPool();
    return isBuy
      ? read(client.estimate_swap({ in_idx: cash, out_idx: xlm, in_amount: dollars }))
      : read(client.estimate_swap_strict_receive({ in_idx: xlm, out_idx: cash, out_amount: dollars }));
  }
  const client = await router();
  const [cash, coin] = [addresses.dollars, addresses.xlm];
  return isBuy
    ? (await read(client.router_get_amounts_out({ amount_in: dollars, path: [cash, coin] }))).unwrap()[1]
    : (await read(client.router_get_amounts_in({ amount_out: dollars, path: [coin, cash] }))).unwrap()[0];
}

/** Aquarius's pool, and where it lists the two tokens. */
async function openPool(signer?: Signer) {
  const client = await tradingPool(signer);
  const tokens = await read(client.get_tokens());
  return { client, xlm: tokens.indexOf(addresses.xlm), cash: tokens.indexOf(addresses.dollars) };
}

/** Gives exactly `given`, and returns what came back, which is about `expected`. */
export async function swapOnExchange(person: Signer, isBuy: boolean, given: bigint, expected: bigint) {
  if (!isPractice) {
    const { client, xlm, cash } = await openPool(person);
    const [in_idx, out_idx] = isBuy ? [cash, xlm] : [xlm, cash];
    const { hash, result } = await send(() =>
      client.swap({ user: person.publicKey(), in_idx, out_idx, in_amount: given, out_min: atLeast(expected) }),
    );
    return { hash, got: result };
  }
  const client = await router(person);
  const path = isBuy ? [addresses.dollars, addresses.xlm] : [addresses.xlm, addresses.dollars];
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 300);
  const { hash, result } = await send(() =>
    client.swap_exact_tokens_for_tokens({
      amount_in: given,
      amount_out_min: atLeast(expected),
      path,
      to: person.publicKey(),
      deadline,
    }),
  );
  return { hash, got: result.unwrap()[1] };
}

export async function swapInPractice(person: Signer, isBuy: boolean, given: bigint, expected: bigint) {
  const client = await market(person);
  const [id, least] = [person.publicKey(), atLeast(expected)];
  const { hash, result } = await send(() =>
    isBuy ? client.buy({ person: id, dollars: given, least }) : client.sell({ person: id, xlm: given, least }),
  );
  return { hash, got: result };
}

/** Sells just enough XLM for `to` to get `dollars`, in one transaction. */
export async function prepareSale(contractId: string, person: Signer, to: string, dollars: bigint, expected: bigint) {
  const client = await connect<Seller>(contractId, person);
  return prepare(
    () => client.sell_and_pay({ person: person.publicKey(), to, dollars, most: atMost(expected) }),
    (sold) => ({ id: null, sold }),
  );
}

/** Sets aside XLM at Blend and sends the dollars that it lends to `to`. */
export async function borrowFor(to: string, amount: bigint, xlm: bigint, borrower: Signer): Promise<Sent> {
  const [from, spender] = [borrower.publicKey(), borrower.publicKey()];
  const requests = [
    { request_type: PLEDGE, address: addresses.xlm, amount: xlm },
    { request_type: BORROW, address: addresses.dollars, amount },
  ];
  const client = await pool(borrower);
  return send(() => client.submit({ from, spender, to, requests }));
}
