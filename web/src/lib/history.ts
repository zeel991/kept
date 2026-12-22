// What this browser knows about payments and the network doesn't: names, notes and past transactions.

import { useSyncExternalStore } from "react";
import type { PaymentView } from "./chain";

export type What = "paid" | "received" | "collected" | "cleared" | "sold" | "changed" | "returned";
export interface Event {
  what: What;
  hash: string;
  time: number;
}
export interface Entry {
  /** The payment's contract and its number there, or the transaction of a plain transfer. */
  id: string;
  isReceived: boolean;
  isTransfer: boolean;
  /** What the payer typed, or who a received payment came from. */
  person: string;
  note: string;
  /** In units of a ten-millionth of a dollar or an XLM, as text. */
  amount: string;
  keptXlm: string | null;
  events: Event[];
}

const KEY = "pata.payments";
const listeners = new Set<() => void>();
let entries: Entry[] = JSON.parse(localStorage.getItem(KEY) ?? "[]");

function save(next: Entry[]) {
  entries = next;
  localStorage.setItem(KEY, JSON.stringify(entries));
  listeners.forEach((listener) => listener());
}

const event = (what: What, hash: string): Event => ({ what, hash, time: Math.floor(Date.now() / 1000) });

export const remember = (entry: Omit<Entry, "events">, hash: string) =>
  save([{ ...entry, events: [event(entry.isReceived ? "received" : "paid", hash)] }, ...entries]);

export const addEvent = (id: string, what: What, hash: string) =>
  save(
    entries.map((entry) =>
      entry.id === id && !entry.isReceived ? { ...entry, events: [...entry.events, event(what, hash)] } : entry,
    ),
  );

export const useHistory = () =>
  useSyncExternalStore(
    (listener) => (listeners.add(listener), () => listeners.delete(listener)),
    () => entries,
  );

export const readHistory = () => entries;

/** Payments whose contract can still change: dollars wait there, or XLM is kept. */
export const isOpen = (entry: Entry) =>
  !entry.isReceived && !entry.isTransfer && !entry.events.some(({ what }) => what === "returned");

export type State = "received" | "waiting" | "kept" | "returned" | "settled" | "paid";

export function stateOf(entry: Entry, view: PaymentView | undefined): State {
  if (entry.isReceived) return "received";
  if (view?.isWaiting) return "waiting";
  if (view?.loan) return "kept";
  const last = entry.events.at(-1)!.what;
  if (last === "returned") return "returned";
  return entry.events.some(({ what }) => what === "sold" || what === "cleared") ? "settled" : "paid";
}

export const STATE_NAMES: Record<State, string> = {
  received: "Received",
  waiting: "Waiting",
  kept: "XLM kept",
  returned: "Returned",
  settled: "Settled",
  paid: "Paid",
};

export const EVENT_NAMES: Record<What, string> = {
  paid: "Paid",
  received: "Received",
  collected: "Collected",
  cleared: "Paid off, and all the XLM came back",
  sold: "Settled with XLM, and the rest came back",
  changed: "Selling prices changed",
  returned: "Came back to you",
};
