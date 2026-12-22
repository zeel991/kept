// Everything that this app asks of the contracts, or tells them.

import { BASE_FEE, contract, Keypair, Networks, rpc, SorobanDataBuilder } from "@stellar/stellar-sdk";
import addresses from "../../../deployments/testnet.json";

export { addresses };
export const RPC_URL = "https://soroban-testnet.stellar.org";
export const NETWORK = Networks.TESTNET;
export const server = new (class extends rpc.Server {
  // The public server sometimes has too much to do. Asking again a moment later works.
  override simulateTransaction = patient(super.simulateTransaction.bind(this));
  override getAccount = patient(super.getAccount.bind(this));
  override getLedgerEntries = patient(super.getLedgerEntries.bind(this));
})(RPC_URL);

function patient<Args extends unknown[], T>(ask: (...args: Args) => Promise<T>, tries = 5): (...args: Args) => Promise<T> {
  return async (...args) => {
    for (let left = tries; ; left--) {
      try {
        return await ask(...args);
      } catch (error) {
        const text = error instanceof Error ? error.message : JSON.stringify(error);
        if (left <= 1 || !/queue full|retry later|too many|\b(429|502|503|504)\b|failed to fetch/i.test(text)) throw error;
        await new Promise((done) => setTimeout(done, (tries - left + 1) * 1_000));
      }
    }
  };
}

/** Dollars, XLM and prices all have 7 decimals. A price is dollars for one XLM. */
export const ONE = 10_000_000n;

type Call<T> = Promise<contract.AssembledTransaction<T>>;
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
}
export interface Handle {
  name: Uint8Array;
  x_keys: Uint8Array[];
  mail_keys: Uint8Array[];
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
  config: Record<"c_factor" | "l_factor" | "util" | "r_base" | "r_one" | "r_two" | "r_three", number>;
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
  claim(args: {
    number: number;
    to: string;
    mail: SignedMail;
    notice: readonly [SignedMail, Ending] | undefined;
  }): Call<void>;
  take_back(args: { number: number; helper: string; most: bigint }): Call<void>;
}
interface Feed {
  set(args: { person: string; percent: number }): Call<void>;
  lastprice(args: { asset: Enum<"Stellar", string> }): Call<{ price: bigint } | null>;
}
interface Market {
  buy(args: { person: string; dollars: bigint; least: bigint }): Call<bigint>;
  sell(args: { person: string; xlm: bigint; least: bigint }): Call<bigint>;
  sell_and_pay(args: { person: string; to: string; dollars: bigint; most: bigint }): Call<bigint>;
  give(args: { to: string; dollars: bigint }): Call<void>;
}
interface Oracle {
  last_timestamp(): Call<bigint>;
  price(args: { asset: Enum<"Other", string>; timestamp: bigint }): Call<{ price: bigint } | null>;
}
interface Token {
  balance(args: { id: string }): Call<bigint>;
  transfer(args: { from: string; to: string; amount: bigint }): Call<void>;
}
interface Pool {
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

async function connect<T>(contractId: string, signer?: Keypair, code = contractId): Promise<T> {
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
  const signing = signer && { publicKey: signer.publicKey(), signTransaction: signer };
  return new contract.Client(spec, { ...options, ...signing }) as T;
}

const desk = (signer?: Keypair) => connect<Desk>(addresses.desk, signer);
const feed = (signer?: Keypair) => connect<Feed>(addresses.feed, signer);
const pool = (signer?: Keypair) => connect<Pool>(addresses.pool, signer);
const market = (signer?: Keypair) => connect<Market>(addresses.market, signer);
const token = (id: string, signer?: Keypair) => connect<Token>(id, signer);
/** A payment's id is its contract and its number there, as in `C…-3`. */
async function payment(id: string, signer?: Keypair) {
  const [address, number] = id.split("-");
  return { client: await connect<Payment>(address, signer, addresses.paymentCode), number: Number(number) };
}

export interface Sent {
  hash: string;
}

const smaller = (a: bigint, b: bigint) => (a < b ? a : b);

/** A transaction can't offer more than this for what it stores, about 429 XLM. */
const MOST_FEE = 2n ** 32n - 1n - 10n * BigInt(BASE_FEE);

/** The trial run may read fewer bytes or take fewer steps than the real one, a few seconds later. */
function addRoom({ simulationData }: contract.AssembledTransaction<unknown>) {
  const data = simulationData.transactionData;
  const { instructions, diskReadBytes, writeBytes } = data.resources;
  const more = (used: number) => Math.ceil(used * 1.15) + 1000;
  const roomy = new SorobanDataBuilder(data)
    .setResources(more(instructions), more(diskReadBytes), more(writeBytes))
    .setResourceFee(smaller((BigInt(data.resourceFee) * 6n) / 5n, MOST_FEE));
  Object.assign(data, roomy.build());
}

/** An account's transactions carry a running number, so each has to wait for the one before. */
let lastSent: Promise<unknown> = Promise.resolve();
let sentCount = 0;
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const turn = lastSent.then(work, work);
  lastSent = turn.catch(() => {});
  return turn;
}

/** The network took the transaction and undid all of it, except for the fee. */
class FailedOnNetwork extends Error {}

async function finish<T>(ready: contract.AssembledTransaction<T>): Promise<Sent & { result: T }> {
  sentCount++;
  const sent = await ready.signAndSend();
  const hash = sent.sendTransactionResponse!.hash;
  const done = sent.getTransactionResponse;
  if (done?.status !== "SUCCESS") {
    if (done?.status === "FAILED") {
      throw new FailedOnNetwork(`Transaction ${hash} failed on the network: ${JSON.stringify(done.resultXdr.result)}`);
    }
    throw new Error(`Transaction ${hash} didn't arrive on the network in time.`);
  }
  return { hash, result: sent.result };
}

const send = <T>(start: () => Call<T>): Promise<Sent & { result: T }> =>
  inTurn(async () => {
    const ready = await start();
    addRoom(ready);
    return finish(ready);
  });
const read = async <T>(call: Call<T>): Promise<T> => (await call).result;

// Paying.

export interface Order {
  recipient: Recipient;
  amount: bigint;
  keep?: Keep;
  expires: bigint;
}

/** A payment that has passed its trial run, and only has to be sent. */
export interface Prepared {
  /** The most that the network can charge for it, in XLM. */
  fee: bigint;
  /** Money that goes straight to an address has no id. */
  send: () => Promise<Sent & { id: string | null }>;
}

async function prepare<T>(start: () => Call<T>, idOf: (result: T) => string | null): Promise<Prepared> {
  const tryOut = async () => {
    const ready = await start();
    addRoom(ready);
    return ready;
  };
  const [first, count] = await inTurn(async () => [await tryOut(), sentCount] as const);
  const fee = BigInt(first.simulationData.transactionData.resourceFee) + BigInt(BASE_FEE);
  const send = () =>
    inTurn(async () => {
      // If the account has sent something since then, the number of this transaction is taken.
      let ready = count === sentCount ? first : await tryOut();
      for (let triesLeft = 2; ; triesLeft--) {
        try {
          const { hash, result } = await finish(ready);
          return { hash, id: idOf(result) };
        } catch (error) {
          // Someone else may have taken the same free contract a moment before. Nothing was paid then.
          if (!(error instanceof FailedOnNetwork) || !triesLeft) throw error;
          ready = await tryOut();
        }
      }
    });
  return { fee, send };
}

/** Opens a payment in a contract to itself, which holds the loan and any dollars that wait. */
export async function preparePayment(payer: Keypair, order: Order): Promise<Prepared> {
  const salt = crypto.getRandomValues(new Uint8Array(32));
  const client = await desk(payer);
  return prepare(
    () => client.pay({ payer: payer.publicKey(), keep: undefined, ...order, salt }),
    ([address, number]) => `${address}-${number}`,
  );
}

/** How many contracts of finished payments wait to be used again. */
export const countFree = async () => read((await desk()).count_free());

/** Dollars to an address need no payment contract. */
export async function prepareTransfer(from: Keypair, to: string, amount: bigint): Promise<Prepared> {
  const client = await token(addresses.dollars, from);
  return prepare(
    () => client.transfer({ from: from.publicKey(), to, amount }),
    () => null,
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
  const { client, number } = await payment(id);
  const [status, loan] = await Promise.all([read(client.status({ number })), read(client.loan({ number }))]);
  return status && { id, terms: status.terms, isWaiting: status.is_waiting, loan };
}

/** Interest grows between signing and arriving. This leaves room for it, and what's left comes back. */
export const withRoom = (owed: bigint) => owed + owed / 1000n + ONE / 100n;

export const settle = async (id: string, helper: Keypair, owed: bigint) => {
  const { client, number } = await payment(id, helper);
  return send(() => client.settle({ number, helper: helper.publicKey(), most: withRoom(owed) }));
};
export const close = async (id: string, payer: Keypair, owed: bigint) => {
  const { client, number } = await payment(id, payer);
  return send(() => client.close({ number, most: withRoom(owed) }));
};
export const setLimits = async (id: string, payer: Keypair, limits: Limits) => {
  const { client, number } = await payment(id, payer);
  return send(() => client.set_limits({ number, limits }));
};
export const takeBack = async (id: string, helper: Keypair, missing: bigint) => {
  const { client, number } = await payment(id, helper);
  return send(() => client.take_back({ number, helper: helper.publicKey(), most: withRoom(missing) }));
};
export const claim = async (id: string, sender: Keypair, to: string, mail: SignedMail, notice?: [SignedMail, Ending]) => {
  const { client, number } = await payment(id, sender);
  return send(() => client.claim({ number, to, mail, notice }));
};

// Prices and balances.

export async function readPrice(person: string): Promise<bigint> {
  const last = await read((await feed()).lastprice({ asset: { tag: "Stellar", values: [person] } }));
  if (!last) throw new Error("There is no price for XLM right now.");
  return last.price / 10n ** 7n; // Reflector's prices have 14 decimals.
}

/** The real price of XLM through the past day, oldest first, straight from Reflector's contract. */
export async function readPastDay(points: number): Promise<bigint[]> {
  const client = await connect<Oracle>(addresses.reflector);
  const latest = await read(client.last_timestamp());
  const step = (23 * 3600) / (points - 1);
  const times = Array.from({ length: points }, (_, i) => latest - BigInt(Math.round(((points - 1 - i) * step) / 300) * 300));
  const prices = await Promise.all(
    times.map((timestamp) => read(client.price({ asset: { tag: "Other", values: ["XLM"] }, timestamp }))),
  );
  return prices.flatMap((found) => (found ? [found.price / 10n ** 7n] : []));
}

/** Moves the price that this person's payments go by, as a percentage of the real one. */
export const setPrice = async (person: Keypair, percent: number) => {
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
}

export async function readLendingTerms(): Promise<LendingTerms> {
  const client = await pool();
  const [xlm, dollars] = await Promise.all(
    [addresses.xlm, addresses.dollars].map((asset) => read(client.get_reserve({ asset }))),
  );
  return { lends: (xlm.config.c_factor * dollars.config.l_factor) / 1e14, interest: borrowRate(dollars) };
}

/** Blend's interest rate: three slopes, by the share of the pool that is lent out. */
function borrowRate({ config, data }: Reserve): number {
  const used = Number(data.d_supply * data.d_rate) / Number(data.b_supply * data.b_rate);
  const [target, base, one, two, three] = [config.util, config.r_base, config.r_one, config.r_two, config.r_three].map(
    (value) => value / 1e7,
  );
  const share = (from: number, to: number) => Math.min(Math.max((used - from) / (to - from), 0), 1);
  const modifier = Number(data.ir_mod) / 1e7;
  return (base + one * share(0, target) + two * share(target, 0.95)) * modifier + three * share(0.95, 1);
}

export const giveXlm = async (to: string, amount: bigint, from: Keypair) => {
  const client = await token(addresses.xlm, from);
  return send(() => client.transfer({ from: from.publicKey(), to, amount }));
};

/** Test dollars from the practice market. Anyone may ask for them. */
export const takePracticeDollars = async (to: string, dollars: bigint, signer: Keypair) => {
  const client = await market(signer);
  return send(() => client.give({ to, dollars }));
};

// Trading. The practice market swaps at this account's price, less `SWAP_FEE` thousandths.

export const SWAP_FEE = 3n;
/** The most that one swap moves. */
export const MOST_SWAP = 1_000n * ONE;
/** A swap may end up this much worse than what the person saw, in thousandths. */
const SLIP = 10n;

/** Buys XLM with `dollars`. `expected` is what the person was shown, here and below. */
export const buyXlm = async (person: Keypair, dollars: bigint, expected: bigint) => {
  const client = await market(person);
  return send(() => client.buy({ person: person.publicKey(), dollars, least: (expected * (1000n - SLIP)) / 1000n }));
};
export const sellXlm = async (person: Keypair, xlm: bigint, expected: bigint) => {
  const client = await market(person);
  return send(() => client.sell({ person: person.publicKey(), xlm, least: (expected * (1000n - SLIP)) / 1000n }));
};
/** Sells just enough XLM for `to` to get `dollars`, in one transaction. */
export async function prepareSale(person: Keypair, to: string, dollars: bigint, expected: bigint): Promise<Prepared> {
  const client = await market(person);
  const most = (expected * (1000n + SLIP)) / 1000n;
  return prepare(
    () => client.sell_and_pay({ person: person.publicKey(), to, dollars, most }),
    () => null,
  );
}

/** Sets aside XLM at Blend and sends the dollars that it lends to `to`. */
export async function borrowFor(to: string, amount: bigint, xlm: bigint, borrower: Keypair): Promise<Sent> {
  const [from, spender] = [borrower.publicKey(), borrower.publicKey()];
  const requests = [
    { request_type: 2, address: addresses.xlm, amount: xlm },
    { request_type: 4, address: addresses.dollars, amount },
  ];
  const client = await pool(borrower);
  return send(() => client.submit({ from, spender, to, requests }));
}
