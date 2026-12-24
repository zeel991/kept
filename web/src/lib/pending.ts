// Payments that were sent and haven't arrived yet. If the page closes in that moment, the app finds
// out on its next start what became of them, so that no payment goes missing from the history.

import { readOutcome, type Outcome } from "./chain";
import { rememberFollow, type Follow } from "./follows";
import { readHistory, remember, type Entry } from "./history";
import type { Venue } from "./market";
import { stored } from "./stored";
import { rememberSale } from "./trades";

export interface Draft {
  payment: Omit<Entry, "id" | "events">;
  /** The trade that pays, if one does. */
  follow?: Pick<Follow, "market" | "isUp" | "number">;
  /** Where XLM is sold to pay, if it is. */
  sale?: Venue;
  /** What the trade gives up or the XLM that is sold, when the network's answer doesn't say. */
  sold?: string;
}
interface Pending extends Draft {
  hash: string;
  time: number;
}

/** After this long, a transaction that isn't on the network never will be. */
const GIVE_UP = 300;
const pending = stored<Pending[]>("pata.pending", []);
/** What this very page is still waiting for. */
const own = new Set<string>();
const now = () => Math.floor(Date.now() / 1000);

/** Notes a payment down just before it is sent. Another try has another hash. */
export function expectPayment(draft: Draft, hash: string) {
  own.add(hash);
  pending.change((old) => [...old, { ...draft, hash, time: now() }]);
}

const forget = (hash: string) => pending.change((old) => old.filter((one) => one.hash !== hash));

export function recordPayment({ payment, follow, sale, sold: expected }: Draft, hash: string, outcome: Outcome) {
  const { id } = outcome;
  // A payment to another chain answers with what it burnt, so its part of the trade or its XLM comes from
  // the review screen.
  const sold = expected === undefined ? outcome.sold : BigInt(expected);
  // Another tab may have been faster.
  if (!readHistory().some(({ events }) => events.some((event) => event.hash === hash))) {
    remember({ ...payment, id: id ?? hash, isTransfer: id === null }, hash);
    if (follow) rememberFollow({ what: "paid", ...follow, dollars: `${sold!}`, brought: payment.amount, hash });
    if (sale) rememberSale({ xlm: sold!, dollars: BigInt(payment.amount), hash, place: sale });
  }
  forget(hash);
}

/** Looks up what a page that was closed too early had sent. */
export async function recoverPayments() {
  for (const { hash, time, ...draft } of pending.read().filter((one) => !own.has(one.hash))) {
    const outcome = await readOutcome(hash);
    if (outcome === "failed" || (!outcome && now() - time > GIVE_UP)) forget(hash);
    else if (outcome) recordPayment(draft, hash, outcome);
  }
}
