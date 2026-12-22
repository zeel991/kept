// Decides where a trade goes: to Soroswap, an exchange that others use on the test network too, or to
// our practice market, when the person has moved the price or Soroswap can't give a fair one.

import type { Keypair } from "@stellar/stellar-sdk";
import { addresses, askSoroswap, ONE, prepareSale, swapInPractice, swapOnSoroswap, type Prepared } from "./chain";
import { withFullMarket } from "./practice";
import { xlmFor, xlmToGet } from "./terms";

export type Venue = "Soroswap" | "Practice market";
export interface Quote {
  venue: Venue;
  /** Why it isn't Soroswap. */
  reason: string;
  isBuy: boolean;
  dollars: bigint;
  xlm: bigint;
  /** Dollars for one XLM, with the fee, and how far that is from the live price. */
  rate: bigint;
  gap: number;
}

/** A price this far from the live one means that the pool has been drained or played with. */
const WIDEST_GAP = 0.12;

/** The practice price as a percentage of the real one. */
export const percentOf = (price: bigint, realPrice: bigint) => Math.round(Number((price * 1000n) / realPrice) / 10);

export async function readQuote(isBuy: boolean, dollars: bigint, price: bigint, realPrice: bigint): Promise<Quote> {
  const quote = (venue: Venue, xlm: bigint, reason = ""): Quote => {
    const rate = (dollars * ONE) / xlm;
    return { venue, reason, isBuy, dollars, xlm, rate, gap: Number(rate) / Number(price) - 1 };
  };
  const practice = (reason: string) => quote("Practice market", (isBuy ? xlmFor : xlmToGet)(dollars, price), reason);
  if (percentOf(price, realPrice) !== 100) return practice("Soroswap can't follow the price that you moved.");
  try {
    const real = quote("Soroswap", await askSoroswap(isBuy, dollars));
    return Math.abs(real.gap) <= WIDEST_GAP ? real : practice("Soroswap's price is too far from the live one right now.");
  } catch {
    return practice("Soroswap can't fill this right now.");
  }
}

export async function swap(person: Keypair, { venue, isBuy, dollars, xlm }: Quote) {
  const [given, expected] = isBuy ? [dollars, xlm] : [xlm, dollars];
  const { hash, got } =
    venue === "Soroswap"
      ? await swapOnSoroswap(person, isBuy, given, expected)
      : await withFullMarket(() => swapInPractice(person, isBuy, given, expected));
  return { hash, ...(isBuy ? { xlm: got, dollars } : { xlm, dollars: got }) };
}

/** Pays `to` by selling just enough XLM. */
export const paySelling = (person: Keypair, to: string, { venue, dollars, xlm }: Quote): Promise<Prepared> =>
  venue === "Soroswap"
    ? prepareSale(addresses.seller, person, to, dollars, xlm)
    : withFullMarket(() => prepareSale(addresses.market, person, to, dollars, xlm));
