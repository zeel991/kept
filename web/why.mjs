import { rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
const server = new rpc.Server("https://soroban-testnet.stellar.org");
const show = (v) => { try { return JSON.stringify(scValToNative(v), (_, x) => (typeof x === "bigint" ? x.toString() : x instanceof Uint8Array ? "bytes" : x)); } catch { return "?"; } };
for (const hash of process.argv.slice(2)) {
  const got = await fetch("https://soroban-testnet.stellar.org", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: { hash } }) }).then((r) => r.json());
  const r = got.result; console.log("TX", hash, r.status, r.ledger, r.createdAt, Object.keys(r).join(" "));
  const list = r.diagnosticEventsXdr ?? r.events?.diagnosticEventsXdr ?? [];
  for (const e of list) { const d = xdr.DiagnosticEvent.fromXDR(e, "base64").event().body().v0(); const line = d.topics().map(show).join(" ") + " | " + show(d.data()); if (!/core_metrics/.test(line)) console.log("  EV", line.slice(0, 420)); }
}
