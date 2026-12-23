// Pays an address on Arc's test network from a Pata account, through Circle's CCTP, the whole way:
// the burn on Stellar, Circle's signature, and the mint on Arc.
// `npm run test:crossing`. With ARC_KEY, a key whose Arc address holds some test USDC for gas, it
// also finishes the payment on Arc. Without it, it stops at Circle's signature.

import { expect, test } from "vitest";
import { ONE } from "../src/lib/chain";
import { CHAINS, prepareCrossing, readAttestation, readFloat, receiveMessageData, TRANSMITTER } from "../src/lib/crossing";
import { giveDollars, newAccount } from "../src/lib/practice";

const arc = CHAINS.arc;
const rpc = async <T>(method: string, params: unknown[]): Promise<T> => {
  const response = await fetch(arc.rpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const { result, error } = await response.json();
  if (error) throw new Error(JSON.stringify(error));
  return result as T;
};
const balanceOnArc = async (address: string) => BigInt(await rpc<string>("eth_getBalance", [address, "latest"]));
const wait = (seconds: number) => new Promise((done) => setTimeout(done, seconds * 1000));

test("pays an address on Arc out of Pata's dollars, through Circle", async () => {
  expect(await readFloat()).toBeGreaterThanOrEqual(ONE);
  // Someone who has never had anything on Arc.
  const to = `0x${[...crypto.getRandomValues(new Uint8Array(20))].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
  const person = await newAccount();
  await giveDollars(person.publicKey(), ONE);
  const { hash } = await (await prepareCrossing(person, { tag: "Dollars", values: undefined }, ONE, arc, to)).send();
  console.log(`Burnt $1 on Stellar for ${to}: https://stellar.expert/explorer/testnet/tx/${hash}`);

  let signed = await readAttestation(hash);
  for (let tries = 0; signed?.status !== "complete" && tries < 100; tries++) {
    await wait(15);
    signed = await readAttestation(hash).catch(() => null);
  }
  expect(signed?.status).toBe("complete");
  console.log("Circle signed it");

  const key = process.env.ARC_KEY;
  if (!key) return console.log("No ARC_KEY, so it stops here");
  // viem is only installed for this run, in the workflow that has a key.
  const [viem, accounts] = ["viem", "viem/accounts"];
  const { createWalletClient, http, defineChain } = await import(/* @vite-ignore */ viem);
  const { privateKeyToAccount } = await import(/* @vite-ignore */ accounts);
  const account = privateKeyToAccount(key as `0x${string}`);
  const wallet = createWalletClient({
    account,
    chain: defineChain({
      id: arc.chainId,
      name: arc.network,
      nativeCurrency: arc.gas,
      rpcUrls: { default: { http: [arc.rpc] } },
    }),
    transport: http(arc.rpc),
  });
  const minted = await wallet.sendTransaction({
    to: TRANSMITTER,
    data: receiveMessageData(signed!.message!, signed!.attestation!) as `0x${string}`,
  });
  console.log(`Minted on Arc: ${arc.explorer}/tx/${minted}`);
  let balance = 0n;
  for (let tries = 0; balance === 0n && tries < 30; tries++) {
    await wait(2);
    balance = await balanceOnArc(to);
  }
  // Arc counts USDC with 18 decimals, and Circle's fee is nothing for a final burn.
  expect(balance).toBe(10n ** 18n);
});
