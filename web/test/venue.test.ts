// What a payment still pays rent for.
import { xdr } from "@stellar/stellar-sdk";
import { test } from "vitest";
import * as chain from "../src/lib/chain";
import { newAccount, giveDollars } from "../src/lib/practice";
import { xlmToKeep } from "../src/lib/terms";
import { sha256 } from "../src/mail/sha256";
const { ONE, server } = chain;
const big = (_: string, v: unknown) => (typeof v === "bigint" ? String(v) : v);
const log = (...all: unknown[]) => console.log("V", ...all.map((one) => (typeof one === "string" ? one : JSON.stringify(one, big))));

test("costs", { timeout: 280_000 }, async () => {
  const setting = (name: string) => {
    const id = (xdr.ConfigSettingId as any)[name];
    return (xdr.LedgerKey as any).configSetting(new (xdr as any).LedgerKeyConfigSetting({ configSettingId: typeof id === "function" ? id() : id }));
  };
  for (const name of ["configSettingContractLedgerCostV0", "configSettingContractLedgerCostExtV0", "configSettingLiveSorobanStateSizeWindow", "configSettingStateArchival"]) {
    try {
      const { entries } = await server.getLedgerEntries(setting(name));
      log(name, JSON.stringify(entries[0].val, big).slice(0, 1800));
    } catch (error) { log(name, String(error).slice(0, 300)); }
  }
  const simulate = server.simulateTransaction;
  let last: any;
  server.simulateTransaction = async (...args: any[]) => (last = await (simulate as any)(...args));
  const report = async (name: string) => {
    log("==", name, "fee", (Number(last.minResourceFee) / 1e7).toFixed(1));
    const keys = [...last.transactionData.build().resources.footprint.readWrite, ...last.transactionData.build().resources.footprint.readOnly];
    const ttl = new Map<string, number>();
    const { entries, latestLedger } = await server.getLedgerEntries(...keys);
    for (const e of entries) ttl.set(e.key.toXDR("base64"), Math.round((((e.liveUntilLedgerSeq ?? latestLedger) - latestLedger) * 5) / 86400));
    for (const c of last.stateChanges ?? []) {
      const k = c.key;
      const size = (e: any) => (e ? e.toXDR().length : 0);
      log(String(c.type), `${size(c.before)} -> ${size(c.after)}`, `ttl ${ttl.get(k.toXDR("base64"))}d`, JSON.stringify(k, big).slice(0, 330));
    }
    const ro = last.transactionData.build().resources.footprint.readOnly;
    for (const k of ro) log("read", `ttl ${ttl.get(k.toXDR("base64"))}d`, JSON.stringify(k, big).slice(0, 160));
  };
  const payer = await newAccount(), shop = await newAccount();
  const { lends } = await chain.readLendingTerms();
  const price = await chain.readPrice(payer.publicKey());
  const limits = { low: (price * 75n) / 100n, high: (price * 130n) / 100n };
  const keep = { xlm: xlmToKeep(10n * ONE, limits.low, lends), limits };
  log("free", await chain.countFree());
  const recipient: chain.Recipient = { tag: "Address", values: [shop.publicKey()] };
  const paid = await chain.preparePayment(payer, { recipient, amount: 10n * ONE, keep, expires: 0n });
  await report("shop, kept");
  const { id } = await paid.send();
  log("id", id);
  await giveDollars(payer.publicKey(), 60n * ONE);
  await chain.close(id!, payer, 10n * ONE);
  await report("close");
  const inbox: chain.Recipient = { tag: "Email", values: [{ owner: await sha256("ana@example.com"), keys: [new Uint8Array(32)] }] };
  await chain.preparePayment(payer, { recipient: inbox, amount: 10n * ONE, keep, expires: BigInt(Math.floor(Date.now() / 1000) + 600) });
  await report("email, kept");
  log("free", await chain.countFree());
});
