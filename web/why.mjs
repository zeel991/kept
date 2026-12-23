import { rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
const plain = (v) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x instanceof Uint8Array ? "bytes" : x));
const show = (v) => { try { return plain(scValToNative(v)); } catch { return plain(v); } };
const get = (o, k) => (typeof o?.[k] === "function" ? o[k]() : o?.[k]);
for (const hash of process.argv.slice(2)) {
  const got = await fetch("https://soroban-testnet.stellar.org", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: { hash } }) }).then((r) => r.json());
  const r = got.result; console.log("TX", hash, r.status, r.ledger, r.createdAt);
  for (const e of r.diagnosticEventsXdr ?? []) {
    try {
      const body = get(get(xdr.DiagnosticEvent.fromXDR(e, "base64"), "event"), "body");
      const v0 = get(body, "v0") ?? get(body, "value") ?? body;
      const line = get(v0, "topics").map(show).join(" ") + " | " + show(get(v0, "data"));
      if (!/core_metrics/.test(line)) console.log("  EV", line.slice(0, 420));
    } catch (error) { console.log("  RAW", String(error).slice(0, 80), e.slice(0, 600)); }
  }
}
