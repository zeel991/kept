// Our own trading contract: following a price up or down with dollars. This also reads what Reflector
// knows about each price, in one question for all of them.

import { Address, nativeToScVal, scValToNative, xdr } from "@stellar/stellar-sdk";
import list from "../../../deployments/markets.json";
import { connect, ONE, prepare, read, send, server, type Call, type Signer } from "./chain";
import { addresses, isPractice, practice } from "./network";

export interface Market {
  symbol: string;
  name: string;
  group: string;
  /** The most dollars that one trade can put in. */
  most: number;
  /** What it costs to get in, and to get out again, as a percentage. */
  fee: number;
}
/** Our own markets. They are only there in practice, until someone has checked their contract. */
export const MARKETS: Market[] = isPractice ? list : [];
export const marketOf = (symbol: string) => MARKETS.find((market) => market.symbol === symbol.toUpperCase());

/** Prices have 14 decimals here, as Reflector gives them. */
export const PRICE_ONE = 10n ** 14n;

export interface Quote {
  /** What this person sees, and the real price. They differ in practice. */
  price: bigint;
  real: bigint;
  /** The real price through the past day, oldest first. */
  past: bigint[];
}
/** By symbol. A market without a recent price isn't here. */
export type Board = Record<string, Quote>;

export interface OpenTrade {
  number: number;
  market: string;
  is_up: boolean;
  /** What was put in. */
  dollars: bigint;
  /** The price it started from, with the fee in it. */
  price: bigint;
  opened: bigint;
}

interface Trading {
  open(args: { person: string; market: string; is_up: boolean; dollars: bigint; limit: bigint }): Call<OpenTrade>;
  close(args: { person: string; number: number; least: bigint }): Call<bigint>;
  pay(args: { person: string; number: number; to: string; dollars: bigint; most: bigint }): Call<bigint>;
}
interface Moves {
  set(args: { person: string; market: string; percent: number }): Call<void>;
}
interface Reflector {
  assets(): Call<{ values: readonly [string] }[]>;
}

const trading = (signer?: Signer) => connect<Trading>(practice.trading, signer);

// Prices.

const { temporary, persistent } = xdr.ContractDataDurability;
const FEEDS = isPractice ? [practice.reflector, practice.currencies] : [addresses.reflector];
/** Reflector posts every five minutes, and what it posts can take that long to arrive. */
const POST_MS = 300_000;
const OLDEST_MS = 900_000;
const DAY_MS = 86_400_000;
const POINTS = 48;

const keyOf = (contract: string, key: xdr.ScVal, durability = temporary) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({ contract: Address.fromString(contract).toScAddress(), key, durability }),
  );
const enumKey = (tag: string, ...values: xdr.ScVal[]) =>
  xdr.ScVal.scvVec([nativeToScVal(tag, { type: "symbol" }), ...values]);
const addressOf = (person: string) => nativeToScVal(person, { type: "address" });

/** What a contract has stored under these keys. Those with nothing are left out. */
async function readStored(keys: xdr.LedgerKey[]): Promise<Map<string, unknown>> {
  const { entries } = await server.getLedgerEntries(...keys);
  return new Map(entries.map(({ key, val }) => [key.toXdr("base64"), scValToNative(contractDataOf(val))]));
}
function contractDataOf(entry: xdr.LedgerEntryData): xdr.ScVal {
  if (entry.type !== "contractData") throw new Error("Not a contract's data");
  return entry.value.val;
}

/** What one post holds: a price for each asset whose bit is set in the mask, in order. */
export interface Post {
  prices: bigint[];
  mask: Uint8Array;
}
export function priceIn({ prices, mask }: Post, index: number): bigint | undefined {
  const isSet = (at: number) => Boolean((mask[at >> 3] ?? 0) & (1 << (at % 8)));
  if (!isSet(index)) return undefined;
  let before = 0;
  for (let at = 0; at < index; at++) if (isSet(at)) before++;
  return prices[before] || undefined;
}

/** Where each symbol stands in the posts of its feed. */
let places: Promise<Map<string, { feed: string; index: number }>> | undefined;
const loadPlaces = async () => {
  const lists = await Promise.all(FEEDS.map(async (feed) => read((await connect<Reflector>(feed)).assets())));
  return new Map(
    lists.flatMap((assets, at) => assets.map(({ values }, index) => [values[0], { feed: FEEDS[at], index }] as const)),
  );
};

const postKey = (feed: string, time: number) => keyOf(feed, nativeToScVal(BigInt(time), { type: "u64" }));
const slot = (time: number) => Math.floor(time / POST_MS) * POST_MS;

/** The posts of the past day, one every half hour. They are read again once they are five minutes old. */
let past: { read: number; posts: Promise<Map<string, Post[]>> } | undefined;
function readPast(): Promise<Map<string, Post[]>> {
  if (!past || Date.now() - past.read > POST_MS) {
    const last = slot(Date.now() - OLDEST_MS);
    const times = Array.from({ length: POINTS }, (_, i) => slot(last - ((POINTS - 1 - i) * (DAY_MS - OLDEST_MS)) / POINTS));
    const posts = readStored(FEEDS.flatMap((feed) => times.map((time) => postKey(feed, time)))).then(
      (found) => new Map(FEEDS.map((feed) => [feed, times.flatMap((time) => find<Post>(found, postKey(feed, time)) ?? [])])),
    );
    past = { read: Date.now(), posts };
    posts.catch(() => (past = undefined));
  }
  return past.posts;
}
const find = <T>(found: Map<string, unknown>, key: xdr.LedgerKey) => found.get(key.toXdr("base64")) as T | undefined;

/** Every price as this person sees it, and their open trades. */
export async function readTrading(person: string): Promise<{ board: Board; openTrades: OpenTrade[] }> {
  places ??= loadPlaces();
  places.catch(() => (places = undefined));
  const newest = slot(Date.now());
  const times = [0, 1, 2, 3].map((back) => newest - back * POST_MS);
  const percentKey = (symbol: string) =>
    keyOf(practice.moves, enumKey("Percent", addressOf(person), nativeToScVal(symbol, { type: "symbol" })));
  const tradesKey = keyOf(practice.trading, enumKey("Trades", addressOf(person)), persistent);
  const [where, history, found] = await Promise.all([
    places,
    readPast(),
    readStored([
      tradesKey,
      ...FEEDS.flatMap((feed) => times.map((time) => postKey(feed, time))),
      ...MARKETS.map(({ symbol }) => percentKey(symbol)),
    ]),
  ]);
  const quotes = ["XLM", ...MARKETS.map(({ symbol }) => symbol)].flatMap((symbol) => {
    const place = where.get(symbol);
    if (!place) return [];
    const priceOf = (post: Post) => priceIn(post, place.index) ?? [];
    const [real] = times.flatMap((time) => find<Post>(found, postKey(place.feed, time)) ?? []).flatMap(priceOf);
    if (!real) return [];
    const percent = symbol === "XLM" ? 100 : (find<number>(found, percentKey(symbol)) ?? 100);
    const quote = { price: (real * BigInt(percent)) / 100n, real, past: (history.get(place.feed) ?? []).flatMap(priceOf) };
    return [[symbol, quote] as const];
  });
  return { board: Object.fromEntries(quotes), openTrades: find<OpenTrade[]>(found, tradesKey) ?? [] };
}

/** Moves a price for this person alone, to a percentage of the real one. */
export async function movePrice(person: Signer, market: string, percent: number) {
  const client = await connect<Moves>(practice.moves, person);
  return send(() => client.set({ person: person.publicKey(), market, percent }));
}

// What a trade is worth. This follows `contracts/trading/src/price.rs`.

export function withFee(price: bigint, { fee }: Market, isBuying: boolean): bigint {
  const part = (price * BigInt(Math.round(fee * 1000))) / 100_000n + 1n;
  return isBuying ? price + part : price - part;
}

export function worthOf({ market, is_up, dollars, price: start }: OpenTrade, price: bigint): bigint {
  const end = withFee(price, marketOf(market)!, !is_up);
  const change = dollars * (is_up ? end - start : start - end);
  const rounded = change / start - (change % start < 0n ? 1n : 0n);
  const worth = dollars + rounded;
  return worth < 0n ? 0n : worth > 2n * dollars ? 2n * dollars : worth;
}

/** How much of what was put in it takes to pay `amount`. */
export const partFor = ({ dollars }: OpenTrade, worth: bigint, amount: bigint) => (dollars * amount + worth - 1n) / worth;

// Trading. Between the look and the trade, the price may get this much worse, in thousandths.

const SLIP = 5n;

export async function openTrade(person: Signer, market: Market, isUp: boolean, dollars: bigint, price: bigint) {
  const client = await trading(person);
  const start = withFee(price, market, isUp);
  const limit = (start * (isUp ? 1000n + SLIP : 1000n - SLIP)) / 1000n;
  const { symbol } = market;
  return send(() => client.open({ person: person.publicKey(), market: symbol, is_up: isUp, dollars, limit }));
}

/** Ends a trade, for about `worth`. */
export async function closeTrade(person: Signer, { number, dollars }: OpenTrade, worth: bigint) {
  const client = await trading(person);
  const least = worth - (dollars * SLIP) / 1000n;
  return send(() => client.close({ person: person.publicKey(), number, least: least > 0n ? least : 0n }));
}

/** Pays `to` out of a trade. What it takes of what was put in comes back as `sold`. */
/** The most of a trade that paying `amount` may close, with room for the price to move a little. */
export const mostPartFor = (trade: OpenTrade, worth: bigint, amount: bigint) => {
  const part = partFor(trade, worth, amount);
  return part + (part * SLIP) / 1000n + 1n;
};

export async function payFromTrade(person: Signer, trade: OpenTrade, worth: bigint, to: string, amount: bigint) {
  const client = await trading(person);
  const most = mostPartFor(trade, worth, amount);
  return prepare(
    () => client.pay({ person: person.publicKey(), number: trade.number, to, dollars: amount, most }),
    (sold) => ({ id: null, sold }),
  );
}

export const mostIn = (market: Market) => BigInt(market.most) * ONE;
