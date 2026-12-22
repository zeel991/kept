import { contract, Horizon, Asset } from "@stellar/stellar-sdk";
import { test } from "vitest";
import * as chain from "../src/lib/chain";
const { server } = chain;
const big = (_: string, v: unknown) => (typeof v === "bigint" ? String(v) : v);
const log = (...all: unknown[]) => console.log("V", ...all.map((one) => (typeof one === "string" ? one : JSON.stringify(one, big)?.slice(0, 900))));
const un = (r: any) => (r?.unwrap ? r.unwrap() : r);
const safe = async (name: string, run: () => Promise<unknown>) => {
  try { log(name, await run()); } catch (e) { log(name, "FAILED", String((e as Error)?.message ?? e).slice(0, 300)); }
};
test("coins", { timeout: 280_000 }, async () => {
  const at = async (contractId: string): Promise<any> =>
    contract.Client.from({ contractId, rpcUrl: chain.RPC_URL, networkPassphrase: chain.NETWORK, server } as never);
  const pool = await at(chain.addresses.pool);
  const config = (await pool.get_config()).result;
  log("config", config);
  const oracle = await at(config.oracle);
  const horizon = new Horizon.Server("https://horizon-testnet.stellar.org");
  const router = await at(chain.addresses.soroswap);
  const factory = await at(un((await router.get_factory()).result));
  const reserves = (await pool.get_reserve_list()).result;
  for (const asset of reserves) {
    const token = await at(asset);
    const name = (await token.name()).result;
    log("COIN", asset, name, (await token.symbol()).result, "decimals", (await token.decimals()).result);
    await safe(" reserve", async () => {
      const r = (await pool.get_reserve({ asset })).result;
      return { c_factor: r.config.c_factor, l_factor: r.config.l_factor, max_util: r.config.max_util, enabled: r.config.enabled, cap: r.config.supply_cap,
        supplied: Number(r.data.b_supply * r.data.b_rate) / 1e12 / 10 ** r.config.decimals, borrowed: Number(r.data.d_supply * r.data.d_rate) / 1e12 / 10 ** r.config.decimals };
    });
    await safe(" oracle", async () => [(await oracle.lastprice({ asset: { tag: "Stellar", values: [asset] } })).result, (await oracle.decimals()).result]);
    await safe(" admin", async () => (await token.admin()).result);
    for (const [k, other] of [["dollars", chain.addresses.dollars], ["xlm", chain.addresses.xlm]])
      if (asset !== other) await safe(` pair ${k}`, async () => {
        const id = un((await factory.get_pair({ token_a: asset, token_b: other })).result);
        const p = await at(id);
        return [id, (await p.token_0()).result.slice(0, 5), (await p.get_reserves()).result];
      });
    const [code, issuer] = name.split(":");
    if (issuer) await safe(" issuer", async () => { const a: any = await horizon.loadAccount(issuer); return [a.flags, (await horizon.orderbook(new Asset(code, issuer), Asset.native()).limit(3).call()).asks.slice(0, 2)]; });
  }
  log("now", Math.floor(Date.now() / 1000));
  await safe("reflector", async () => (await (await at(chain.addresses.reflector)).assets()).result);
});
