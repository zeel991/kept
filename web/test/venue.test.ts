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
  const AQUA = "CBQDHNBFBZYE4MKPWBSJOPIYLW4SFSXAXUTSXJN76GNKYVYPCKWC6QUK";
  const client: any = await contract.Client.from({ contractId: AQUA, networkPassphrase: Networks.PUBLIC, rpcUrl: url }).catch((error) => log("aqua", String(error).slice(0, 300)));
  if (!client) return;
  log("aqua", client.spec.funcs().map((f: any) => `${f.name}(${f.inputs.map((x: any) => x.name)})`).filter((x: string) => /swap/i.test(x)));
  const tokens = [XLM, USDC].sort();
  log("sorted", tokens);
  const pools = await call(AQUA, "get_pools", { tokens });
  const list: [Uint8Array, string][] = pools instanceof Map ? [...pools] : (pools as any);
  log("pools", list.map(([k, v]) => [Buffer.from(k).toString("hex"), v]));
  for (const [index, address] of list) {
    log(address, "reserves", await call(address, "get_reserves"), "fee", await call(address, "get_fee_fraction"));
    for (const dollars of [10, 100, 500, 5000]) log("sell xlm for", dollars, await call(AQUA, "estimate_swap_strict_receive", { tokens, token_in: XLM, token_out: USDC, pool_index: index, out_amount: BigInt(dollars * 1e7) }), "buy with", await call(AQUA, "estimate_swap", { tokens, token_in: USDC, token_out: XLM, pool_index: index, in_amount: BigInt(dollars * 1e7) }));
  }
});
