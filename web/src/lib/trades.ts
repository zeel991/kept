// What this browser knows about the XLM it holds: what it cost, and every trade.

import { useSyncExternalStore } from "react";
import { ONE } from "./chain";

export interface Trade {
  isBuy: boolean;
  /** In units of a ten-millionth, as text. */
  xlm: string;
  dollars: string;
  /** What a sale brought over what that XLM had cost. */
  profit: string | null;
  hash: string;
  time: number;
}
interface Book {
  /** What one XLM cost on average, with the fees. */
  cost: string | null;
  trades: Trade[];
}

const KEY = "pata.trades";
const EMPTY: Book = { cost: null, trades: [] };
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
  if (book.cost === null) save({ ...book, cost: price.toString() });
}

export const profitOn = (xlm: bigint, dollars: bigint, cost: bigint) => dollars - (xlm * cost) / ONE;

const now = () => Math.floor(Date.now() / 1000);
const text = (value: bigint) => value.toString();

/** `held` is all the XLM from before the trade, with what stands behind payments. */
export function rememberBuy(held: bigint, xlm: bigint, dollars: bigint, hash: string) {
  const cost = (BigInt(book.cost ?? 0) * held + dollars * ONE) / (held + xlm);
  const trade = { isBuy: true, xlm: text(xlm), dollars: text(dollars), profit: null, hash, time: now() };
  save({ cost: text(cost), trades: [trade, ...book.trades] });
}

/** Selling doesn't change what the rest had cost. Returns the profit. */
export function rememberSale(xlm: bigint, dollars: bigint, hash: string): bigint {
  const profit = profitOn(xlm, dollars, BigInt(book.cost ?? 0));
  const trade = { isBuy: false, xlm: text(xlm), dollars: text(dollars), profit: text(profit), hash, time: now() };
  save({ ...book, trades: [trade, ...book.trades] });
  return profit;
}
