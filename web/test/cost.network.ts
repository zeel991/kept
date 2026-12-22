// What makes a payment expensive to store.
import { contract, rpc, xdr, Keypair } from "@stellar/stellar-sdk";
import { test } from "vitest";
import addresses from "../../deployments/testnet.json";
import * as chain from "../src/lib/chain";
import { findKeys } from "../src/mail/keys";
import { giveDollars, newAccount } from "../src/lib/practice";
import { xlmToKeep } from "../src/lib/terms";
const show = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? String(x) : x));
test("cost", async () => {
  for (const name of ["configSettingContractLedgerCostV0", "configSettingContractLedgerCostExtV0", "configSettingStateArchival", "configSettingLiveSorobanStateSizeWindow"]) {
    try {
      const id = (xdr.ConfigSettingId as any)[name]();
      const key = (xdr.LedgerKey as any).configSetting(new (xdr as any).LedgerKeyConfigSetting({ configSettingId: id }));
      const { entries } = await chain.server.getLedgerEntries(key);
      const s = (entries[0].val as any).configSetting();
      const inner = s.value();
      console.log("CFG", name, Array.isArray(inner) ? inner.map(String).join() : show(Object.fromEntries(Object.entries(inner._attributes ?? inner).map(([k, v]: any) => [k, v?.toString?.() ?? v]))));
    } catch (e) { console.log("CFG", name, "failed", String(e).slice(0, 200)); }
  }
  const payer = await newAccount(), shop = await newAccount();
  await giveDollars(payer.publicKey(), 60n * chain.ONE);
  const price = await chain.readPrice(payer.publicKey());
  const { lends } = await chain.readLendingTerms();
  const limits = { low: (price * 75n) / 100n, high: (price * 140n) / 100n };
  const keep = { xlm: xlmToKeep(12n * chain.ONE, limits.low, lends), limits };
  const email = { tag: "Email", values: [{ owner: new Uint8Array(32).fill(7), keys: (await findKeys("gmail.com")).map((k) => k.id) }] };
  const c = (await contract.Client.from({ contractId: addresses.desk, rpcUrl: "https://soroban-testnet.stellar.org", networkPassphrase: "Test SDF Network ; September 2015", publicKey: payer.publicKey() })) as any;
  const expires = BigInt(Math.floor(Date.now() / 1000) + 86400);
  for (const [name, recipient, k] of [["shop+loan", { tag: "Address", values: [shop.publicKey()] }, keep], ["email+loan", email, keep], ["email", email, undefined]] as const) {
    const tx = await c.pay({ payer: payer.publicKey(), recipient, amount: 12n * chain.ONE, keep: k, expires, salt: new Uint8Array(32).fill(3) });
    const sim = tx.simulation;
    const data = sim.transactionData.build ? sim.transactionData.build() : sim.transactionData;
    const plain = JSON.parse(show(data));
    console.log("SIM", name, "min", sim.minResourceFee, "res", show(plain.resources ?? plain._attributes?.resources).slice(0, 0));
    const r = data.resources ?? data.resources();
    const g = (o: any, k: string) => (typeof o[k] === "function" ? o[k]() : o[k]);
    console.log("   instr", g(r, "instructions"), "read", g(r, "diskReadBytes"), "write", g(r, "writeBytes"), "ro", g(g(r, "footprint"), "readOnly").length, "rw", g(g(r, "footprint"), "readWrite").length);
    for (const s of sim.stateChanges ?? []) {
      const b = (x: any) => (x ? (typeof x.toXDR === "function" ? x.toXDR().length : show(x).length) : 0);
      console.log("   ", String(s.type), "key", show(s.key).slice(0, 260), "before", b(s.before), "after", b(s.after));
    }
  }
}, 120000);
