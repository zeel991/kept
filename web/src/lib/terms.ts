// The arithmetic behind the terms that the payer sees before paying.

import { ONE, SWAP_FEE } from "./chain";

/** The contract asks for 5% more than the loan. The rest is room for interest. */
const ROOM = 107n;
/** Stays in the account for fees, which are high on the test network. */
export const SPARE = 300n * ONE;

/** How much XLM has to be set aside, so that it still covers `dollars` at the `low` price. */
export function xlmToKeep(dollars: bigint, low: bigint, lends: number): bigint {
  return (dollars * ONE * ROOM) / (low * BigInt(Math.floor(lends * 100)));
}

/** The largest payment that `xlm` can stand behind. */
export function mostDollars(xlm: bigint, low: bigint, lends: number): bigint {
  const free = xlm > SPARE ? xlm - SPARE : 0n;
  return (free * low * BigInt(Math.floor(lends * 100))) / (ONE * ROOM);
}

/** How much XLM pays off `dollars` at `price`, with the 0.5% for whoever brings the dollars. */
export function xlmToSell(dollars: bigint, price: bigint): bigint {
  return (dollars * ONE * 1005n) / (price * 1000n);
}

// What the practice market gives and takes, as in contracts/practice-market.
export const xlmFor = (dollars: bigint, price: bigint) => (((dollars * (1000n - SWAP_FEE)) / 1000n) * ONE) / price;
export const dollarsFor = (xlm: bigint, price: bigint) => (((xlm * price) / ONE) * (1000n - SWAP_FEE)) / 1000n;
/** How much XLM has to be sold to end up with `dollars`. */
export const xlmToGet = (dollars: bigint, price: bigint) => (dollars * 1000n * ONE) / (price * (1000n - SWAP_FEE)) + 1n;
