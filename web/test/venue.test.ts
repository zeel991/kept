// @ts-nocheck
import { contract, Networks, rpc, Address, scValToNative } from "@stellar/stellar-sdk";
import { test } from "vitest";
const show = (value: unknown) => JSON.stringify(value, (_, v) => (typeof v === "bigint" ? String(v) : v instanceof Map ? Object.fromEntries(v) : v));
const log = (...all: unknown[]) => console.log("V", ...all.map((one) => (typeof one === "string" ? one : show(one)?.slice(0, 1800))));
const URLS = ["https://mainnet.sorobanrpc.com", "https://soroban-rpc.mainnet.stellar.gateway.fm", "https://rpc.lightsail.network"];
test("the test network's Aquarius", { timeout: 240_000 }, async () => {
  const open = async (contractId: string): Promise<any> => contract.Client.from({ contractId, networkPassphrase: Networks.TESTNET, rpcUrl: "https://soroban-testnet.stellar.org" });
  const router = await open("CBCFTQSPDBAIZ6R6PJQKSQWKNKWH2QIV3I4J72SHWBIK3ADRRAM5A6GD");
  const X = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC", D = "CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU";
  const pools = (await router.get_pools({ tokens: [D, X] })).result;
  for (const id of new Map(pools as any).values() as Iterable<string>) {
    log("pool", id);
    const pool = await open(id).catch((error) => log("ERR", String(error).slice(0, 200)));
    if (!pool) continue;
    for (const m of ["get_tokens", "get_reserves", "get_fee_fraction", "pool_type", "get_is_killed_swap"]) log(m, await pool[m]().then((t: any) => t.result, (error: unknown) => String(error).slice(0, 200)));
    for (const out_amount of [10_000_000n, 400_000_000n]) log("in for", out_amount, await pool.estimate_swap_strict_receive({ in_idx: 1, out_idx: 0, out_amount }).then((t: any) => t.result, (error: unknown) => String(error).slice(0, 200)));
  }
  log("init fns", router.spec.funcs().map((f: any) => `${f.name}(${f.inputs.map((x: any) => x.name)})`).filter((x: string) => /init|deposit/i.test(x)));
});
