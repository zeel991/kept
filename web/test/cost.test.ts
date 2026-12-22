// Temporary: what makes a payment expensive to store.
import { contract, xdr } from "@stellar/stellar-sdk";
import { test } from "vitest";
import * as chain from "../src/lib/chain";
import { newAccount } from "../src/lib/practice";
import { xlmToKeep } from "../src/lib/terms";
test("cost", async () => {
  const payer = await newAccount(), shop = await newAccount();
  const price = await chain.readPrice(payer.publicKey());
  const limits = { low: (price * 75n) / 100n, high: (price * 140n) / 100n };
  const c = await contract.Client.from({ contractId: chain.addresses.desk, rpcUrl: chain.RPC_URL, networkPassphrase: chain.NETWORK, publicKey: payer.publicKey() }) as any;
  const tx = await c.pay({ payer: payer.publicKey(), recipient: { tag: "Address", values: [shop.publicKey()] }, amount: 40n * chain.ONE, keep: { xlm: xlmToKeep(40n * chain.ONE, limits.low, 0.855), limits }, expires: 0n, salt: new Uint8Array(32) });
  const sim = tx.simulation;
  console.log("min fee", sim.minResourceFee);
  const r = sim.transactionData.build ? sim.transactionData.build() : sim.transactionData;
  console.log(JSON.stringify(r, (_, v) => typeof v === "bigint" ? String(v) : v).slice(0, 1500));
  for (const s of sim.stateChanges ?? []) console.log(s.type, s.key?.toXDR ? s.key.toXDR("base64").length : JSON.stringify(s.key).length, "size", s.after ? (s.after.toXDR?.("base64") ?? JSON.stringify(s.after)).length * 3 / 4 : 0, s.key?.switch?.().name ?? "", (s.key?.toXDR?.("base64") ?? "").slice(0, 160));
}, 120000);
