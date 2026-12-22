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
  for (const [name, id] of [["CEX", "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63"], ["FIAT", "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W"]]) {
    const feed = await at(id);
    log(name, "base", (await feed.base()).result, "decimals", (await feed.decimals()).result, "resolution", (await feed.resolution()).result, "last", now - Number((await feed.last_timestamp()).result), "s ago");
    await safe("retention", async () => (await feed.history_retention_period()).result);
    await safe("cache", async () => (await feed.cache_size()).result);
    const assets = (await feed.assets()).result;
    for (const asset of assets) await safe(`${name} ${asset.values[0]}`, async () => {
      const p = (await feed.lastprice({ asset })).result;
      if (!p) return "none";
      let old: any = null;
      for (const n of [255, 100, 24, 12]) try { const h = (await feed.prices({ asset, records: n })).result; old = h && [n, h.length, Number(h.at(-1).price) / 1e14]; break; } catch {}
      return [Number(p.price) / 1e14, now - Number(p.timestamp), old];
    });
  }
  const band = await at("CBRV5ZEQSSCQ4FFO64OF46I3UASBVEJNE5C2MCFWVIXL4Z7DMD7PJJMF");
  log("band", Object.keys(band).filter((k) => typeof band[k] === "function").join(" "));
  for (const s of ["BTC", "ETH", "SOL", "XAU", "XAG", "EUR", "INR", "AAPL", "XLM", "DOGE"]) await safe(`band ${s}`, async () => (await band.get_reference_data({ symbol_pairs: [[s, "USD"]] })).result);
  const link = await at("CBUF6IADAWPWIDWRTHJNINKXHG2UTIQ6TU2F2HRAXWAI7OT3KJPKK6O4");
  log("link", Object.keys(link).filter((k) => typeof link[k] === "function").join(" "));
  const red = await at("CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3");
  log("red", Object.keys(red).filter((k) => typeof red[k] === "function").join(" "));
});
