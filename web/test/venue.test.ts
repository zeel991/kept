import { contract, Keypair } from "@stellar/stellar-sdk";
import { test } from "vitest";
import * as chain from "../src/lib/chain";
import { newAccount, giveDollars } from "../src/lib/practice";
const { ONE, server } = chain;
const big = (_: string, v: unknown) => (typeof v === "bigint" ? String(v) : v);
const log = (...all: unknown[]) => console.log("V", ...all.map((one) => (typeof one === "string" ? one : JSON.stringify(one, big))));
test("pool", { timeout: 280_000 }, async () => {
  const at = async (contractId: string, signer?: Keypair): Promise<any> =>
    contract.Client.from({ contractId, rpcUrl: chain.RPC_URL, networkPassphrase: chain.NETWORK, server, ...(signer && { publicKey: signer.publicKey(), signTransaction: signer }) } as never);
  const pool = await at(chain.addresses.pool);
  log("config", (await pool.get_config()).result);
  for (const asset of (await pool.get_reserve_list()).result) {
    const r = (await pool.get_reserve({ asset })).result;
    const s = Number(r.data.b_supply * r.data.b_rate) / 1e19, d = Number(r.data.d_supply * r.data.d_rate) / 1e19;
    log(asset.slice(0, 6), r.config, `supplied ${s.toFixed(0)} borrowed ${d.toFixed(0)} util ${(d / s).toFixed(4)}`);
  }
  const lender = await newAccount();
  await giveDollars(lender.publicKey(), 5n * ONE);
  await chain.lendDollars(lender, 5n * ONE);
  const stranger = Keypair.random();
  await server.fundAddress(stranger.publicKey());
  try {
    const ready = await chain.prepareTakingOut(lender, stranger.publicKey(), ONE);
    log("prepared for a stranger");
    log("sent", await ready.send(), await chain.readBalances(stranger.publicKey()));
  } catch (e) { log("stranger refused", String((e as Error).message).slice(0, 900)); }
  try {
    const ready = await chain.prepareTransfer(lender, stranger.publicKey(), ONE);
    log("plain transfer prepared"); log(await ready.send());
  } catch (e) { log("plain refused", String((e as Error).message).slice(0, 500)); }
});
