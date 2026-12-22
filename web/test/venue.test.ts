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
  const POOL = "CBBMQBNHB2FYVZYV7VNHOJHUMTFJLR4PUMRVQYNW6RHIKZO2NQMIBUCV";
  const client: any = await contract.Client.from({ contractId: POOL, networkPassphrase: Networks.PUBLIC, rpcUrl: url });
  for (const f of client.spec.funcs()) if (/swap|kill|token|reserve|fee|version|emergency|share|paused/i.test(f.name.toString())) log(f.name.toString(), show(f.inputs.map((x: any) => [x.name.toString(), x.type])).replaceAll('"type":', ""), "->", show(f.outputs));
  for (const m of ["get_tokens", "get_reserves", "get_fee_fraction", "get_is_killed_swap", "version", "pool_type", "contract_name"]) log(m, await call(POOL, m));
  for (const out_amount of [400_000_000n, 10_000_000_000n, 100_000_000_000n]) log("in for", out_amount, await call(POOL, "estimate_swap_strict_receive", { in_idx: 0, out_idx: 1, out_amount }));
  log("out of 1000 XLM", await call(POOL, "estimate_swap", { in_idx: 0, out_idx: 1, in_amount: 10_000_000_000n }));
  const test: any = await contract.Client.from({ contractId: "CBCFTQSPDBAIZ6R6PJQKSQWKNKWH2QIV3I4J72SHWBIK3ADRRAM5A6GD", networkPassphrase: Networks.TESTNET, rpcUrl: "https://soroban-testnet.stellar.org" }).catch((error) => log("test", String(error).slice(0, 300)));
  if (!test) return;
  const X = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC", D = "CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU";
  for (const tokens of [[X, D], [D, X]]) log("test pools", tokens[0].slice(0, 5), await test.get_pools({ tokens }).then((t: any) => t.result, (error: unknown) => String(error).slice(0, 300)));
});
