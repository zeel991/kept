// @ts-nocheck
import { contract, Networks, rpc, SorobanDataBuilder } from "@stellar/stellar-sdk";
import { test } from "vitest";
const show = (value) => JSON.stringify(value, (_, v) => (typeof v === "bigint" ? String(v) : v));
const log = (...all) => console.log("V", ...all.map((one) => (typeof one === "string" ? one : show(one)?.slice(0, 1800))));
test("what Blend costs a new borrower on the real network", { timeout: 240_000 }, async () => {
  const rpcUrl = "https://mainnet.sorobanrpc.com";
  const XLM = "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA", POOL = "CBAKAZUEJBAFA2DCGBRS2WKJT3FNIMJBHTFL76AY7XMAVEINQNNIQWAO";
  const who = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
  const open = (contractId) => contract.Client.from({ contractId, networkPassphrase: Networks.PUBLIC, rpcUrl, publicKey: who });
  log("balance", (await (await open(XLM)).balance({ id: who })).result);
  const pool = await open(POOL);
  for (const amount of [50_000_000n, 60_000_000n]) {
    const t = await pool.submit({ from: who, spender: who, to: who, requests: [{ request_type: 2, address: XLM, amount: amount * 200n }, { request_type: 4, address: 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75', amount: 400_000_000n }] });
    const sim = t.simulation;
    log("error", sim.error?.slice(0, 600), "fee", sim.minResourceFee);
    if (sim.transactionData) {
      const data = sim.transactionData.build();
      log("resources", { i: data.resources.instructions, w: data.resources.writeBytes, r: data.resources.diskReadBytes, rw: data.resources.footprint.readWrite.length });
    }
    for (const change of sim.stateChanges ?? []) log(change.type, change.key?.type ?? "", change.before ? "changed" : "new", show(change.key?.value?.key ?? "").slice(0, 200));
  }
  const config = await new rpc.Server(rpcUrl).getFeeStats(); log(config);
});
