// @ts-nocheck
import { Keypair } from "@stellar/stellar-sdk";
import { test } from "vitest";
import { borrowFor, connect, readBalances, readLendingTerms, readPrice, server, takePracticeDollars, ONE } from "../src/lib/chain";
import { practice } from "../src/lib/network";
const show = (value) => JSON.stringify(value, (_, v) => (typeof v === "bigint" ? String(v) : v));
const log = (...all) => console.log("V", ...all.map((one) => (typeof one === "string" ? one : show(one)?.slice(0, 1500))));
test("what is left for people who try the app", { timeout: 240_000 }, async () => {
  const tell = async (name, ask) => log(name, await ask().catch((error) => `ERR ${String(error).slice(0, 900)}`));
  for (const name of ["market", "trading", "pool"]) await tell(name, () => readBalances(practice[name]));
  await tell("lending", readLendingTerms);
  await tell("reserve", async () => { const pool = await connect(practice.pool); const r = (await pool.get_reserve({ asset: practice.dollars })).result; const lent = Number(r.data.d_supply * r.data.d_rate) / 1e19, all = Number(r.data.b_supply * r.data.b_rate) / 1e19; return { lent, all, used: lent / all, max: r.config.max_util }; });
  await import("./venue.mjs");
  const giver = Keypair.random(); await server.fundAddress(giver.publicKey());
  await tell("gift", async () => (await takePracticeDollars(giver.publicKey(), 500n * ONE, giver)).hash);
  await tell("borrow", async () => (await borrowFor(practice.market, 500n * ONE, 9_000n * ONE, giver)).hash);
});
