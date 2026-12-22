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
  const POOL = "CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO", TEST = "CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF";
  for (const [name, id] of [["USDC", USDC], ["XLM", XLM]]) {
    const { data, config, scalar } = (await call(POOL, "get_reserve", { asset: id })) as any;
    const supplied = (Number(data.b_supply) * Number(data.b_rate)) / 1e12 / Number(scalar), lent = (Number(data.d_supply) * Number(data.d_rate)) / 1e12 / Number(scalar);
    log(name, "supplied", supplied, "lent", lent, "cap", Number(config.supply_cap) / 1e7, "max_util", config.max_util, "factors", config.c_factor, config.l_factor);
  }
  const shape = async (id: string, passphrase: string, rpcUrl: string) => {
    const client: any = await contract.Client.from({ contractId: id, networkPassphrase: passphrase, rpcUrl });
    return new Map<string, string>(client.spec.funcs().map((f: any) => [f.name.toString(), show({ i: f.inputs.map((x: any) => [x.name.toString(), show(x.type)]), o: f.outputs.map((x: any) => show(x)) })]));
  };
  const [real, trial] = [await shape(POOL, Networks.PUBLIC, url), await shape(TEST, Networks.TESTNET, "https://soroban-testnet.stellar.org")];
  log("only real", [...real.keys()].filter((k) => !trial.has(k)), "only test", [...trial.keys()].filter((k) => !real.has(k)), "changed", [...real.keys()].filter((k) => trial.has(k) && trial.get(k) !== real.get(k)));
  log("max positions etc", await call(TEST, "version").catch(String));
  const ROUTER = "CAG5LRYQ5JVEUI5TEID72EYOVX44TTUJT5BQR2J6J77FH65PCCFAJDDH";
  log("router", await call(ROUTER, "get_factory"));
  for (const dollars of [10, 100, 500, 5000]) log("sell for", dollars, await call(ROUTER, "router_get_amounts_in", { amount_out: BigInt(dollars * 1e7), path: [XLM, USDC] }), "buy with", await call(ROUTER, "router_get_amounts_out", { amount_in: BigInt(dollars * 1e7), path: [USDC, XLM] }));
  log("price", await call("CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN", "lastprice", { asset: { tag: "Other", values: ["XLM"] } }));
});
