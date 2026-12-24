// What this browser remembers of trades that follow a price. The open ones are on the network.

import { stored } from "./stored";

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

const follows = stored<Follow[]>("pata.follows", []);
export const useFollows = follows.use;

export const rememberFollow = (follow: Omit<Follow, "time">) =>
  follows.change((old) => [{ ...follow, time: Math.floor(Date.now() / 1000) }, ...old]);

/** What a trade brought over what was put in, or `null` if it only opened. */
export const profitOf = ({ dollars, brought }: Follow) =>
  // An older version could save a part that it didn't know as "undefined". That trade's profit is unknown.
  brought === null || !/^-?\d+$/.test(dollars) || !/^-?\d+$/.test(brought) ? null : BigInt(brought) - BigInt(dollars);
