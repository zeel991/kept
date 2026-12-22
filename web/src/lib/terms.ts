// The arithmetic behind the terms that the payer sees before paying.

import { ONE } from "./chain";

/** The contract asks for 5% more than the loan. The rest is room for interest. */
const ROOM = 107n;

/** How much XLM has to be set aside, so that it still covers `dollars` at the `low` price. */
export function xlmToKeep(dollars: bigint, low: bigint, lends: number): bigint {
  return (dollars * ONE * ROOM) / (low * BigInt(Math.floor(lends * 100)));
}

/** How much XLM pays off `dollars` at `price`, with the 0.5% for whoever brings the dollars. */
export function xlmToSell(dollars: bigint, price: bigint): bigint {
  return (dollars * ONE * 1005n) / (price * 1000n);
}
