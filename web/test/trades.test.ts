import { beforeEach, expect, test, vi } from "vitest";
import { dollarsFor, xlmFor, xlmToGet } from "../src/lib/terms";

const ONE = 10_000_000n;
const usd = (value: number) => BigInt(Math.round(value * 1e7));
const stored = new Map<string, string>();
const readBook = () => JSON.parse(stored.get("pata.trades")!);

beforeEach(() => {
  stored.clear();
  vi.resetModules();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  });
});

test("what the XLM cost is an average, and only buying changes it", async () => {
  const { startBook, rememberBuy, rememberSale } = await import("../src/lib/trades");
  startBook(usd(0.1));
  startBook(usd(0.5)); // Too late to change it.
  rememberBuy(1_000n * ONE, 1_000n * ONE, usd(200), "a");
  expect(BigInt(readBook().cost)).toBe(usd(0.15));
  expect(rememberSale(400n * ONE, usd(80), "b")).toBe(usd(20));
  expect(rememberSale(400n * ONE, usd(40), "c")).toBe(usd(-20));
  expect(BigInt(readBook().cost)).toBe(usd(0.15));
  expect(readBook().trades.map((trade: { hash: string }) => trade.hash)).toEqual(["c", "b", "a"]);
});

test("the market takes 0.3%, and a sale brings at least what it has to pay", () => {
  expect(xlmFor(usd(100), usd(0.1))).toBe(997n * ONE);
  expect(dollarsFor(1_000n * ONE, usd(0.1))).toBe(usd(99.7));
  for (const price of [0.1109, 0.33333, 2.5].map(usd)) {
    const xlm = xlmToGet(usd(40), price);
    expect(dollarsFor(xlm, price)).toBeGreaterThanOrEqual(usd(40) - 1n);
    expect(dollarsFor(xlm - ONE / 1_000n, price)).toBeLessThan(usd(40));
  }
});
