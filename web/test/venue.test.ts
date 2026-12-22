// Checks Soroswap's contracts on the test network, and makes a real swap each way.
import { contract, Keypair } from "@stellar/stellar-sdk";
import { expect, test } from "vitest";
import * as chain from "../src/lib/chain";
import { giveDollars, newAccount } from "../src/lib/practice";

const { ONE } = chain;
const ROUTER = "CCJUD55AG6W5HAI5LRVNKAE5WDP5XGZBUDS5WNTIVDU7O264UZZE7BRD";
const [xlm, dollars] = [chain.addresses.xlm, chain.addresses.dollars];
const at = async (contractId: string, signer?: Keypair): Promise<any> =>
  contract.Client.from({
    contractId,
    rpcUrl: chain.RPC_URL,
    networkPassphrase: chain.NETWORK,
    ...(signer && { publicKey: signer.publicKey(), signTransaction: signer }),
  } as never);
const log = (...all: unknown[]) => console.log("V", ...all.map((one) => (typeof one === "string" ? one : JSON.stringify(one, (_, v) => (typeof v === "bigint" ? String(v) : v)))));

test("soroswap", { timeout: 200_000 }, async () => {
  const published = await (await fetch("https://raw.githubusercontent.com/soroswap/core/main/public/testnet.contracts.json")).json();
  log("published", published.ids);
  expect(published.ids.router).toBe(ROUTER);
  const router = await at(ROUTER);
  const unwrap = (value: any) => (typeof value?.unwrap === "function" ? value.unwrap() : value);
  const factoryId = unwrap((await router.get_factory()).result);
  log("factory", factoryId);
  const factory = await at(factoryId);
  const pairId = unwrap((await factory.get_pair({ token_a: xlm, token_b: dollars })).result);
  const pair = await at(pairId);
  log("pair", pairId, unwrap((await pair.token_0()).result), unwrap((await pair.token_1()).result), (await pair.get_reserves()).result);

  const trader = await newAccount();
  const id = trader.publicKey();
  await giveDollars(id, 20n * ONE);
  const signed = await at(ROUTER, trader);
  const live = await chain.readPrice(id);
  log("live price", live);
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 300);
  const quote = await router.router_get_amounts_out({ amount_in: 20n * ONE, path: [dollars, xlm] });
  log("quote raw", quote.result, typeof quote.result?.unwrap);
  const out = unwrap(quote.result);
  const before = await chain.readBalances(id);
  const buy = await signed.swap_exact_tokens_for_tokens({ amount_in: 20n * ONE, amount_out_min: (out[1] * 99n) / 100n, path: [dollars, xlm], to: id, deadline });
  const bought = await buy.signAndSend();
  log("bought", bought.sendTransactionResponse.hash, unwrap(bought.result), before, await chain.readBalances(id));
  const need = unwrap((await router.router_get_amounts_in({ amount_out: 10n * ONE, path: [xlm, dollars] })).result);
  log("quote in", need);
  const sell = await signed.swap_exact_tokens_for_tokens({ amount_in: need[0], amount_out_min: 9n * ONE, path: [xlm, dollars], to: id, deadline });
  const sold = await sell.signAndSend();
  log("sold", sold.sendTransactionResponse.hash, unwrap(sold.result), await chain.readBalances(id));
  try {
    const bad = await signed.swap_exact_tokens_for_tokens({ amount_in: need[0], amount_out_min: 11n * ONE, path: [xlm, dollars], to: id, deadline });
    log("too little gives", bad.result, String(unwrap(bad.result)));
  } catch (error) {
    log("too little throws", String((error as Error).message).slice(0, 700));
  }
});
