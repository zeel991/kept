// Everything that this app asks of the contracts, or tells them.

import { contract, Keypair, Networks, rpc, SorobanDataBuilder } from "@stellar/stellar-sdk";
import addresses from "../../../deployments/testnet.json";

export { addresses };
export const RPC_URL = "https://soroban-testnet.stellar.org";
export const NETWORK = Networks.TESTNET;
export const server = new rpc.Server(RPC_URL);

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
  }): Call<string>;
}
interface Payment {
  terms(): Call<Terms>;
  is_waiting(): Call<boolean>;
  loan(): Call<Loan | null>;
  price(): Call<bigint>;
  settle(args: { helper: string; most: bigint }): Call<void>;
  close(args: { most: bigint }): Call<void>;
  set_limits(args: { limits: Limits }): Call<void>;
  claim(args: { to: string; mail: SignedMail; notice: readonly [SignedMail, Ending] | undefined }): Call<void>;
  take_back(args: { helper: string; most: bigint }): Call<void>;
}
interface Feed {
  set(args: { person: string; percent: number }): Call<void>;
  lastprice(args: { asset: Enum<"Stellar", string> }): Call<{ price: bigint } | null>;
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
const token = (id: string, signer?: Keypair) => connect<Token>(id, signer);
const payment = (id: string, signer?: Keypair) => connect<Payment>(id, signer, addresses.paymentCode);

export interface Sent {
  hash: string;
}

/** The trial run may read fewer bytes or take fewer steps than the real one, a few seconds later. */
function addRoom({ simulationData }: contract.AssembledTransaction<unknown>) {
  const data = simulationData.transactionData;
  const { instructions, diskReadBytes, writeBytes } = data.resources;
  const more = (used: number) => Math.ceil(used * 1.15) + 1000;
  const roomy = new SorobanDataBuilder(data)
    .setResources(more(instructions), more(diskReadBytes), more(writeBytes))
    .setResourceFee((BigInt(data.resourceFee) * 6n) / 5n);
  Object.assign(data, roomy.build());
}

async function send(call: Call<unknown>): Promise<Sent> {
  const ready = await call;
  addRoom(ready);
  const sent = await ready.signAndSend();
  const hash = sent.sendTransactionResponse!.hash;
  const done = sent.getTransactionResponse;
  if (done?.status !== "SUCCESS") {
    const reason = done?.status === "FAILED" ? JSON.stringify(done.resultXdr.result) : "it didn't arrive in time";
    throw new Error(`Transaction ${hash} failed on the network: ${reason}`);
  }
  return { hash };
}
const read = async <T>(call: Call<T>): Promise<T> => (await call).result;

// Paying.

export interface Order {
  recipient: Recipient;
  amount: bigint;
  keep?: Keep;
  expires: bigint;
}

/** Opens a payment, and returns its address with the transaction. */
export async function pay(payer: Keypair, order: Order): Promise<Sent & { id: string }> {
  const salt = crypto.getRandomValues(new Uint8Array(32));
  const call = await (await desk(payer)).pay({ payer: payer.publicKey(), keep: undefined, ...order, salt });
  return { id: call.result, ...(await send(Promise.resolve(call))) };
}

/** Dollars to an address need no payment contract. */
export async function transferDollars(from: Keypair, to: string, amount: bigint): Promise<Sent> {
  return send((await token(addresses.dollars, from)).transfer({ from: from.publicKey(), to, amount }));
}

export interface PaymentView {
  id: string;
  terms: Terms;
  isWaiting: boolean;
  loan: Loan | null;
}

export async function readPayment(id: string): Promise<PaymentView> {
  const client = await payment(id);
  const [terms, isWaiting, loan] = await Promise.all([read(client.terms()), read(client.is_waiting()), read(client.loan())]);
  return { id, terms, isWaiting, loan };
}

/** Interest grows between signing and arriving. This leaves room for it, and what's left comes back. */
export const withRoom = (owed: bigint) => owed + owed / 1000n + ONE / 100n;

export const settle = async (id: string, helper: Keypair, owed: bigint) =>
  send((await payment(id, helper)).settle({ helper: helper.publicKey(), most: withRoom(owed) }));
export const close = async (id: string, payer: Keypair, owed: bigint) =>
  send((await payment(id, payer)).close({ most: withRoom(owed) }));
export const setLimits = async (id: string, payer: Keypair, limits: Limits) =>
  send((await payment(id, payer)).set_limits({ limits }));
export const takeBack = async (id: string, helper: Keypair, missing: bigint) =>
  send((await payment(id, helper)).take_back({ helper: helper.publicKey(), most: withRoom(missing) }));
export const claim = async (id: string, sender: Keypair, to: string, mail: SignedMail, notice?: [SignedMail, Ending]) =>
  send((await payment(id, sender)).claim({ to, mail, notice }));

// Prices and balances.

export async function readPrice(person: string): Promise<bigint> {
  const last = await read((await feed()).lastprice({ asset: { tag: "Stellar", values: [person] } }));
  if (!last) throw new Error("There is no price for XLM right now.");
  return last.price / 10n ** 7n; // Reflector's prices have 14 decimals.
}

/** Moves the price that this person's payments go by, as a percentage of the real one. */
export const setPrice = async (person: Keypair, percent: number) =>
  send((await feed(person)).set({ person: person.publicKey(), percent }));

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

/** Sets aside XLM at Blend and sends the dollars that it lends to `to`. */
export async function borrowFor(to: string, amount: bigint, xlm: bigint, borrower: Keypair): Promise<Sent> {
  const [from, spender] = [borrower.publicKey(), borrower.publicKey()];
  const requests = [
    { request_type: 2, address: addresses.xlm, amount: xlm },
    { request_type: 4, address: addresses.dollars, amount },
  ];
  return send((await pool(borrower)).submit({ from, spender, to, requests }));
}
