// What this browser knows about the XLM it holds: what it cost, and every trade.

import { useSyncExternalStore } from "react";
import { ONE } from "./chain";
import type { Venue } from "./market";

export interface Trade {
  isBuy: boolean;
  /** In units of a ten-millionth, as text. */
  xlm: string;
  dollars: string;
  /** What a sale brought over what that XLM had cost. */
  profit: string | null;
  hash: string;
  time: number;
  /** Where it was: an exchange, or a price that the person had set. */
  place: Venue | "Set price";
}
interface Book {
  /** What one XLM cost on average, with the fees. */
  cost: string | null;
  /** What the live price was then, on average. The rest is what the exchange made of it. */
  fair: string | null;
  trades: Trade[];
}

const now = () => Math.floor(Date.now() / 1000);
const text = (value: bigint) => value.toString();

const KEY = "pata.trades";
const EMPTY: Book = { cost: null, fair: null, trades: [] };
const listeners = new Set<() => void>();
const stored = localStorage.getItem(KEY);
let book: Book = stored ? JSON.parse(stored) : EMPTY;

function save(next: Book) {
  book = next;
  localStorage.setItem(KEY, JSON.stringify(book));
  listeners.forEach((listener) => listener());
}

export const useTrades = () =>
  useSyncExternalStore(
    (listener) => (listeners.add(listener), () => listeners.delete(listener)),
    () => book,
  );

/** The first XLM is free, so it counts as bought at the price of that moment. */
export function startBook(price: bigint) {
  if (book.cost === null) save({ ...book, cost: text(price), fair: text(price) });
}

export const profitOn = (xlm: bigint, dollars: bigint, cost: bigint) => dollars - (xlm * cost) / ONE;

interface Done {
  xlm: bigint;
  dollars: bigint;
  hash: string;
  place: Trade["place"];
}

/** `held` is all the XLM from before the trade, with what stands behind payments. */
export function rememberBuy(held: bigint, price: bigint, { xlm, dollars, hash, place }: Done) {
  const average = (old: string | null, spent: bigint) => text((BigInt(old ?? 0) * held + spent) / (held + xlm));
  const trade = { isBuy: true, xlm: text(xlm), dollars: text(dollars), profit: null, hash, time: now(), place };
  save({ cost: average(book.cost, dollars * ONE), fair: average(book.fair, price * xlm), trades: [trade, ...book.trades] });
}

/** Selling doesn't change what the rest had cost. Returns the profit. */
export function rememberSale({ xlm, dollars, hash, place }: Done): bigint {
  const profit = profitOn(xlm, dollars, BigInt(book.cost ?? 0));
  const trade = { isBuy: false, xlm: text(xlm), dollars: text(dollars), profit: text(profit), hash, time: now(), place };
  save({ ...book, trades: [trade, ...book.trades] });
  return profit;
}
