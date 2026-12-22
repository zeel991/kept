import { expect, test } from "vitest";
import { marketOf, partFor, priceIn, withFee, worthOf, type OpenTrade } from "../src/lib/trading";

const ONE = 10_000_000n;
const market = marketOf("BTC")!;
const start = 100_000n * 10n ** 14n;
const trade = (is_up: boolean): OpenTrade => ({
  number: 1,
  market: "BTC",
  is_up,
  dollars: 100n * ONE,
  price: withFee(start, market, is_up),
  opened: 0n,
});
const dollars = (amount: bigint) => Number(amount) / 1e7;

test("a trade is worth what was put in, and what the price did since, less the fee each way", () => {
  const fees = 2 * market.fee;
  expect(dollars(worthOf(trade(true), start))).toBeCloseTo(100 - fees, 1);
  expect(dollars(worthOf(trade(false), start))).toBeCloseTo(100 - fees, 1);
  const higher = (start * 110n) / 100n;
  expect(dollars(worthOf(trade(true), higher))).toBeCloseTo(110 - fees * 1.1, 1);
  expect(dollars(worthOf(trade(false), higher))).toBeCloseTo(90 - fees * 1.1, 1);
});

test("a trade never goes under nothing, or over twice what was put in", () => {
  expect(worthOf(trade(false), start * 3n)).toBe(0n);
  expect(worthOf(trade(true), start * 3n)).toBe(200n * ONE);
});

test("paying from a trade takes just enough of it", () => {
  const worth = 125n * ONE;
  expect(partFor(trade(true), worth, 50n * ONE)).toBe(40n * ONE);
  expect(partFor(trade(true), worth, worth)).toBe(100n * ONE);
});

test("a post holds a price only for the assets in its mask", () => {
  const post = { prices: [11n, 22n, 33n], mask: new Uint8Array([0b0000_0101, 0b0000_0010]) };
  expect([0, 1, 2, 3, 9, 40].map((at) => priceIn(post, at))).toEqual([11n, undefined, 22n, undefined, 33n, undefined]);
});
