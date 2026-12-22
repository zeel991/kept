// @ts-nocheck
import { test } from "vitest";
import { readBalances, readLendingTerms, readPrice, askExchange } from "../src/lib/chain";
import { readTrading } from "../src/lib/trading";
import { readQuote } from "../src/lib/market";
const show = (value) => JSON.stringify(value, (_, v) => (typeof v === "bigint" ? String(v) : v));
const log = (...all) => console.log("V", ...all.map((one) => (typeof one === "string" ? one : show(one)?.slice(0, 900))));
test("what the app reads on the real network", { timeout: 240_000 }, async () => {
  for (const url of ["https://mainnet.sorobanrpc.com", "https://soroban-rpc.mainnet.stellar.gateway.fm", "https://rpc.lightsail.network"]) {
    const answer = await fetch(url, { method: "OPTIONS", headers: { Origin: "https://pata-mu.vercel.app", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" } }).catch(String);
    log("cors", url, answer.status, answer.headers?.get("access-control-allow-origin"), answer.headers?.get("access-control-allow-headers"));
  }
  const who = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
  const tell = async (name, ask) => log(name, await ask().catch((error) => `ERR ${String(error).slice(0, 300)}`));
  const price = await readPrice(who); log("price", price);
  await tell("lending", readLendingTerms);
  await tell("balances", () => readBalances(who));
  await tell("board", async () => { const { board } = await readTrading(who); return Object.entries(board).map(([name, { price, past }]) => [name, price, past.length]); });
  await tell("buy", () => readQuote(true, 500_000_0000n, price, price));
  await tell("sell", () => readQuote(false, 500_000_0000n, price, price));
});
