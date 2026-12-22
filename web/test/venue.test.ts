import { contract } from "@stellar/stellar-sdk";
import { test } from "vitest";
import * as chain from "../src/lib/chain";
const { server } = chain;
const big = (_: string, v: unknown) => (typeof v === "bigint" ? String(v) : v);
const log = (...all: unknown[]) => console.log("V", ...all.map((one) => (typeof one === "string" ? one : JSON.stringify(one, big)?.slice(0, 1200))));
const safe = async (name: string, run: () => Promise<unknown>) => {
  try { log(name, await run()); } catch (e) { log(name, "FAILED", String((e as Error)?.message ?? e).slice(0, 300)); }
};
test("feeds", { timeout: 290_000 }, async () => {
  const at = async (contractId: string): Promise<any> =>
    contract.Client.from({ contractId, rpcUrl: chain.RPC_URL, networkPassphrase: chain.NETWORK, server } as never);
  const now = Math.floor(Date.now() / 1000);
  const { readPastDay } = chain;
  await safe("xlm day", async () => (await readPastDay(24)).length);
  const at2 = async (id: string) => { try { return await at(id); } catch (e) { log(id, "GONE", String(e).slice(0, 200)); return {}; } };
  const band = await at2("CBRV5ZEQSSCQ4FFO64OF46I3UASBVEJNE5C2MCFWVIXL4Z7DMD7PJJMF");
  log("band", Object.keys(band).filter((k) => typeof band[k] === "function").join(" "));
  for (const s of ["BTC", "ETH", "SOL", "XAU", "XAG", "EUR", "INR", "AAPL", "XLM", "DOGE"]) await safe(`band ${s}`, async () => (await band.get_reference_data({ symbol_pairs: [[s, "USD"]] })).result);
  const link = await at2("CBUF6IADAWPWIDWRTHJNINKXHG2UTIQ6TU2F2HRAXWAI7OT3KJPKK6O4");
  log("link", Object.keys(link).filter((k) => typeof link[k] === "function").join(" "));
  const red = await at2("CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3");
  log("red", Object.keys(red).filter((k) => typeof red[k] === "function").join(" "));
  await safe("link btc", async () => (await link.latest_round({ data_id: Buffer.from("01a0b4d920000332000000000000000000000000000000000000000000000000", "hex"), decimals: 8 })).result);
  await safe("red read", async () => (await red.read_prices({ feed_ids: ["BTC", "ETH", "XLM"] })).result);
  const spec = red.spec?.entries ?? []; log("specs", spec.length);
});
