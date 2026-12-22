// What this browser knows about payments and the network doesn't: names, and past transactions.

import { useSyncExternalStore } from "react";

export interface Event {
  what: string;
  hash: string;
  time: number;
}
export interface Entry {
  id: string;
  to: string;
  /** In units of a ten-millionth of a dollar, as text. */
  amount: string;
  events: Event[];
  /** Plain transfers have no contract to look at. */
  isTransfer?: boolean;
}

const KEY = "kept.payments";
const listeners = new Set<() => void>();
let entries: Entry[] = JSON.parse(localStorage.getItem(KEY) ?? "[]");

function save(next: Entry[]) {
  entries = next;
  localStorage.setItem(KEY, JSON.stringify(entries));
  listeners.forEach((listener) => listener());
}

const event = (what: string, hash: string): Event => ({ what, hash, time: Math.floor(Date.now() / 1000) });

export const remember = (entry: Omit<Entry, "events">, hash: string) =>
  save([{ ...entry, events: [event("Paid", hash)] }, ...entries]);

export const addEvent = (id: string, what: string, hash: string) =>
  save(entries.map((entry) => (entry.id === id ? { ...entry, events: [...entry.events, event(what, hash)] } : entry)));

export const useHistory = () =>
  useSyncExternalStore(
    (listener) => (listeners.add(listener), () => listeners.delete(listener)),
    () => entries,
  );
