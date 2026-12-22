import { contract, Networks, rpc, Address, scValToNative } from "@stellar/stellar-sdk";
import { test } from "vitest";
const show = (value: unknown) => JSON.stringify(value, (_, v) => (typeof v === "bigint" ? String(v) : v instanceof Map ? Object.fromEntries(v) : v));
const log = (...all: unknown[]) => console.log("V", ...all.map((one) => (typeof one === "string" ? one : show(one)?.slice(0, 1800))));
const URLS = ["https://mainnet.sorobanrpc.com", "https://soroban-rpc.mainnet.stellar.gateway.fm", "https://rpc.lightsail.network"];
test("the real network", { timeout: 240_000 }, async () => {
  let url = "";
  for (const one of URLS) {
    const health = await new rpc.Server(one).getHealth().catch((error) => String(error).slice(0, 200));
    log("rpc", one, health);
    if (!url && typeof health === "object") url = one;
  }
  const call = async (id: string, method: string, args: Record<string, unknown> = {}) => {
    try {
      const client: any = await contract.Client.from({ contractId: id, networkPassphrase: Networks.PUBLIC, rpcUrl: url });
      return (await client[method](args)).result;
    } catch (error) {
      return `ERR ${String(error).slice(0, 260)}`;
    }
  };
  const USDC = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75", XLM = "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA";
  for (const [name, backstop] of [["v2", "CAQQR5SWBXKIGZKPBZDH3KM5GQ5GUTPKB7JAFCINLZBC5WXPJKRG3IM7"], ["v2.1", "CCS4AZ5ORM6VLLPJTJUFRNXWBMHOO3L5WHHRPL2ZMILE35ZDMQFHOQMJ"]]) {
    const zone = await call(backstop, "reward_zone");
    log(name, "pools", zone);
    if (!Array.isArray(zone)) continue;
    for (const pool of zone) {
      const config = await call(pool, "get_config");
      const list = await call(pool, "get_reserve_list");
      log(name, pool, "config", config, "reserves", list);
      if (Array.isArray(list) && list.includes(USDC) && list.includes(XLM)) {
        for (const [asset, id] of [["USDC", USDC], ["XLM", XLM]]) log(asset, await call(pool, "get_reserve", { asset: id }));
      }
    }
  }
  for (const [name, id] of [["coins", "CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN"], ["currencies", "CBKGPWGKSKZF52CFHMTRR23TBWTPMRDIYZ4O2P5VS65BMHYH4DXMCJZC"]]) {
    log(name, "decimals", await call(id, "decimals"), "resolution", await call(id, "resolution"), "last", await call(id, "last_timestamp"), "now", Math.floor(Date.now() / 1000));
    log(name, "assets", await call(id, "assets"));
    log(name, "price", await call(id, "lastprice", { asset: { tag: "Other", values: [name === "coins" ? "XLM" : "XAU"] } }));
  }
});
