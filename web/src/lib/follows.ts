// What this browser remembers of trades that follow a price. The open ones are on the network.

import { useSyncExternalStore } from "react";

export interface Follow {
  what: "opened" | "closed" | "paid";
  market: string;
  isUp: boolean;
  /** What was put in, or the part of it that this took out. In units of a ten-millionth, as text. */
  dollars: string;
  /** What that part brought, if it ended. */
  brought: string | null;
  number: number;
  hash: string;
  time: number;
}

const KEY = "pata.follows";
const listeners = new Set<() => void>();
let follows: Follow[] = JSON.parse(localStorage.getItem(KEY) ?? "[]");

export function rememberFollow(follow: Omit<Follow, "time">) {
  follows = [{ ...follow, time: Math.floor(Date.now() / 1000) }, ...follows];
  localStorage.setItem(KEY, JSON.stringify(follows));
  listeners.forEach((listener) => listener());
}

export const useFollows = () =>
  useSyncExternalStore(
    (listener) => (listeners.add(listener), () => listeners.delete(listener)),
    () => follows,
  );

/** What a trade brought over what was put in, or `null` if it only opened. */
export const profitOf = ({ dollars, brought }: Follow) => (brought === null ? null : BigInt(brought) - BigInt(dollars));
