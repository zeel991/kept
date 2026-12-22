import { Keypair, Transaction, Networks } from "@stellar/stellar-sdk";
import { test } from "vitest";
import * as chain from "../src/lib/chain";
const log = (...all: unknown[]) => console.log("V", ...all.map((one) => (typeof one === "string" ? one : JSON.stringify(one, (_, v) => (typeof v === "bigint" ? String(v) : v))?.slice(0, 1500))));
test("faucet", { timeout: 200_000 }, async () => {
  const key = Keypair.random();
  await chain.server.fundAddress(key.publicKey());
  const answer = await fetch(`https://ewqw4hx7oa.execute-api.us-east-1.amazonaws.com/getAssets?userId=${key.publicKey()}`);
  const text = await answer.text();
  log("faucet", answer.status, text.slice(0, 200));
  if (!answer.ok) return;
  const tx = new Transaction(text.replaceAll('"', ""), Networks.TESTNET);
  log("source", tx.source === key.publicKey(), "fee", tx.fee, tx.operations.map((op: any) => ({ type: op.type, source: op.source === key.publicKey() ? "me" : op.source, to: op.destination === key.publicKey() ? "me" : op.destination, asset: `${op.asset?.code ?? op.line?.code}:${op.asset?.issuer ?? op.line?.issuer}`, limit: op.limit, amount: op.amount })));
  const { hash } = await (tx.sign(key), chain.server.sendTransaction(tx));
  const done = await chain.server.pollTransaction(hash, { attempts: 30 });
  log("done", done.status, await chain.readBalances(key.publicKey()));
});
