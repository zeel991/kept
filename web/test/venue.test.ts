import { Asset, contract, Horizon } from "@stellar/stellar-sdk";
import { test } from "vitest";
import * as chain from "../src/lib/chain";
import { newAccount } from "../src/lib/practice";
const { server } = chain;
const big = (_: string, v: unknown) => (typeof v === "bigint" ? String(v) : v);
const log = (...all: unknown[]) => console.log("V", ...all.map((one) => (typeof one === "string" ? one : JSON.stringify(one, big)?.slice(0, 1500))));
const G = "https://noether-api.proudmeadow-533cf0d8.germanywestcentral.azurecontainerapps.io";
const safe = async (name: string, run: () => Promise<unknown>) => {
  try { log(name, await run()); } catch (e) { log(name, "FAILED", String((e as Error)?.message ?? e).slice(0, 600)); }
};
test("noether", { timeout: 280_000 }, async () => {
  const at = async (contractId: string, publicKey?: string): Promise<any> =>
    contract.Client.from({ contractId, rpcUrl: chain.RPC_URL, networkPassphrase: chain.NETWORK, server, publicKey } as never);
  const get = async (url: string) => {
    const r = await fetch(url, { headers: { Origin: "https://pata-mu.vercel.app" } });
    log(url.slice(0, 80), r.status, "cors", r.headers.get("access-control-allow-origin") ?? "none");
    return r.text();
  };
  let ids: any = { market: "CBHHWFAYLB3SXJCE232DC6WNSK74IBEOROAGCI2AFBA2H5NQOH2KYKNN", vault: "CBSWA5P75NGV2LP5KOY7A7LOAX2CENI5OYBSJ5IVLHENKQJF2I3ZBSYE", noetherRouter: "CBDVQKYEN6QMRGQZC77DFYEQXQHDMCVJ3TPBJKNERJVMIESA6GQT44LG", noeracleShim: "CDRQJDCZ2EKIVAM6D6U2YFTE7VNMN3TFUUJGZ5SKAFB5TCLMSHSSWU6N", usdcToken: "CA63EPM4EEXUVUANF6FQUJEJ37RWRYIXCARWFXYUMPP7RLZWFNLTVNR4" };
  await safe("health", async () => {
    const health = JSON.parse(await get(`${G}/v1/health`));
    const live = Object.fromEntries(Object.entries(health.contracts ?? {}).map(([k, v]: any) => [k, v.address ?? v]));
    ids = { ...ids, ...live };
    return { ...health, contracts: live };
  });
  await safe("markets", async () => (await get(`${G}/v1/markets`)).slice(0, 1200));
  let latest = "";
  await safe("latest", async () => (latest = await get("https://api.noeracle.org/v1/latest")).slice(0, 1200));
  log("now", Math.floor(Date.now() / 1000));
  const market = await at(ids.market);
  for (const [name, args] of [["get_pause_state"], ["get_config"], ["is_asset_halted", { asset: "BTC" }], ["get_asset_risk", { asset: "BTC" }], ["get_asset_risk", { asset: "ETH" }]] as any)
    await safe(name, async () => (await market[name](args)).result);
  await safe("shim", async () => (await (await at(ids.noeracleShim)).lastprice({ asset: "BTC" })).result);
  await safe("pool", async () => (await (await at(ids.vault)).get_pool_info()).result);
  const router = await at(ids.noetherRouter);
  log("router", router.spec.funcs().map((f: any) => f.name().toString()).join(" "));
  let name = "";
  await safe("usdc", async () => (name = (await (await at(ids.usdcToken)).name()).result));
  const [code, issuer] = name.split(":");
  const horizon = new Horizon.Server("https://horizon-testnet.stellar.org");
  const asset = new Asset(code, issuer);
  await safe("asks", async () => (await horizon.orderbook(asset, Asset.native()).call()));
  await safe("pools", async () => (await horizon.liquidityPools().forAssets(asset).call()).records.map((r: any) => [r.reserves, r.fee_bp]));
  await safe("issuer", async () => { const a: any = await horizon.loadAccount(issuer); return [a.flags, a.home_domain]; });
  const soroswap = await at(chain.addresses.soroswap);
  await safe("pairs", async () => {
    const factory = await at((await soroswap.get_factory()).result);
    const out: any = {};
    for (const [k, other] of [["dollars", chain.addresses.dollars], ["xlm", chain.addresses.xlm]] as any)
      try { out[k] = (await factory.get_pair({ token_a: ids.usdcToken, token_b: other })).result; } catch (e) { out[k] = String(e).slice(0, 80); }
    return out;
  });
  // Does the call itself go through, up to the point where the dollars are missing?
  await safe("open without dollars", async () => {
    const person = await newAccount();
    const all = JSON.parse(latest); const list = Array.isArray(all) ? all : all.attestations ?? all.prices ?? all.data ?? all.feeds ?? Object.values(all);
    const btc = list.find((one: any) => one.tag === "BTCUSD" || one.asset === "BTC/USD");
    log("attestation", btc);
    const mine = await at(ids.noetherRouter, person.publicKey());
    const tx = await mine.open_with_price({ trader: person.publicKey(), collateral: 10n * chain.ONE, leverage: 1, direction: 0, acceptable_price: BigInt(btc.price) * 101n / 100n,
      att: { asset: "BTC", prices: [BigInt(btc.price)], timestamp: BigInt(btc.timestamp), round_id: BigInt(btc.round_id), pubkeys: [Buffer.from(btc.publisher, "hex")], sigs: [Buffer.from(btc.signature, "hex")] } });
    return tx.simulation?.error ?? tx.result;
  });
});
