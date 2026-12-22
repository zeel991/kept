// Decides where a trade goes: to an exchange that others use too, or in practice to our own market, when
// the person has moved the price or the exchange can't give a fair one.

import { askExchange, ONE, prepareSale, swapInPractice, swapOnExchange, type Prepared, type Signer } from "./chain";
import { addresses, isPractice, network, practice } from "./network";
import { withFullMarket } from "./practice";
import { xlmFor, xlmToGet } from "./terms";

export type Venue = "Soroswap" | "Aquarius" | "Practice market";
const EXCHANGE = network.exchange;
export interface Quote {
  venue: Venue;
  /** Why it isn't the exchange. */
  reason: string;
  isBuy: boolean;
  dollars: bigint;
  xlm: bigint;
  /** Dollars for one XLM, with the fee, and how far that is from the live price. */
  rate: bigint;
  gap: number;
}

/** The practice price as a percentage of the real one. */
export const percentOf = (price: bigint, realPrice: bigint) => Math.round(Number((price * 1000n) / realPrice) / 10);

export async function readQuote(isBuy: boolean, dollars: bigint, price: bigint, realPrice: bigint): Promise<Quote> {
  const quote = (venue: Venue, xlm: bigint, reason = ""): Quote => {
    const rate = (dollars * ONE) / xlm;
    return { venue, reason, isBuy, dollars, xlm, rate, gap: Number(rate) / Number(price) - 1 };
  };
  const inPractice = (reason: string) => {
    if (!isPractice) throw new Error(reason);
    return quote("Practice market", (isBuy ? xlmFor : xlmToGet)(dollars, price), reason);
  };
  if (percentOf(price, realPrice) !== 100) return inPractice(`${EXCHANGE} can't follow the price that you moved.`);
  const xlm = await askExchange(isBuy, dollars).catch((error) => console.warn(error));
  if (!xlm) return inPractice(`${EXCHANGE} can't fill this right now.`);
  const real = quote(EXCHANGE, xlm);
  return Math.abs(real.gap) <= network.widestGap
    ? real
    : inPractice(`${EXCHANGE}'s price is too far from the live one right now.`);
}

export async function swap(person: Signer, { venue, isBuy, dollars, xlm }: Quote) {
  const [given, expected] = isBuy ? [dollars, xlm] : [xlm, dollars];
  const { hash, got } =
    venue === EXCHANGE
      ? await swapOnExchange(person, isBuy, given, expected)
      : await withFullMarket(() => swapInPractice(person, isBuy, given, expected));
  return { hash, ...(isBuy ? { xlm: got, dollars } : { xlm, dollars: got }) };
}

/** Pays `to` by selling just enough XLM. */
export const paySelling = (person: Signer, to: string, { venue, dollars, xlm }: Quote): Promise<Prepared> =>
  venue === EXCHANGE
    ? prepareSale(addresses.seller, person, to, dollars, xlm)
    : withFullMarket(() => prepareSale(practice.market, person, to, dollars, xlm));
