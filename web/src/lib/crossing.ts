// Pays an address on another chain through Circle's CCTP. The Stellar side burns the USDC in the same
// transaction that takes the dollars. Circle then signs that it was burnt, and anyone can show that
// signature on the other chain, where the USDC is minted to the address.

import { connect, prepare, type Call, type Prepared, type Signer } from "./chain";
import { addresses } from "./network";

export interface Chain {
  /** Circle's number for it. */
  domain: number;
  name: string;
  /** Its test network, as a wallet knows it. */
  chainId: number;
  network: string;
  rpc: string;
  explorer: string;
  /** What pays for a transaction there. */
  gas: { name: string; symbol: string; decimals: number };
}

const ETH = { name: "Ether", symbol: "ETH", decimals: 18 };

/** Test networks that Circle's CCTP reaches, with the same contracts on each. */
export const CHAINS: Record<string, Chain> = {
  arc: {
    domain: 26,
    name: "Arc",
    chainId: 5042002,
    network: "Arc Testnet",
    rpc: "https://rpc.testnet.arc.io",
    explorer: "https://explorer.testnet.arc.io",
    gas: { name: "USDC", symbol: "USDC", decimals: 18 },
  },
  base: {
    domain: 6,
    name: "Base",
    chainId: 84532,
    network: "Base Sepolia",
    rpc: "https://sepolia.base.org",
    explorer: "https://sepolia.basescan.org",
    gas: ETH,
  },
  ethereum: {
    domain: 0,
    name: "Ethereum",
    chainId: 11155111,
    network: "Sepolia",
    rpc: "https://ethereum-sepolia-rpc.publicnode.com",
    explorer: "https://sepolia.etherscan.io",
    gas: ETH,
  },
  arbitrum: {
    domain: 3,
    name: "Arbitrum",
    chainId: 421614,
    network: "Arbitrum Sepolia",
    rpc: "https://sepolia-rollup.arbitrum.io/rpc",
    explorer: "https://sepolia.arbiscan.io",
    gas: ETH,
  },
};

/** Circle's MessageTransmitterV2, at the same address on every test network above. */
export const TRANSMITTER = "0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275";
const STELLAR_DOMAIN = 27;
const ATTESTATIONS = "https://iris-api-sandbox.circle.com/v2/messages";

export const canCross = Boolean(addresses.crossing);
export const isOtherChainAddress = (text: string) => /^0x[0-9a-fA-F]{40}$/.test(text.trim());

/** An address on another chain, as CCTP takes it: left-padded to 32 bytes. */
export function recipientBytes(address: string): Uint8Array {
  const bytes = new Uint8Array(32);
  const hex = address.trim().slice(2);
  for (let at = 0; at < 20; at++) bytes[12 + at] = parseInt(hex.slice(at * 2, at * 2 + 2), 16);
  return bytes;
}

/** Where the dollars come from, as the contract names it. */
export type CrossingSource =
  | { tag: "Dollars"; values: undefined }
  | { tag: "Trade"; values: readonly [number, bigint] }
  | { tag: "Sale"; values: readonly [bigint] };

interface Crossing {
  send(args: {
    person: string;
    source: CrossingSource;
    amount: bigint;
    domain: number;
    recipient: Uint8Array;
    max_fee: bigint;
  }): Call<bigint>;
  float(): Call<bigint>;
}

const crossing = (signer?: Signer) => connect<Crossing>(addresses.crossing!, signer);

export async function prepareCrossing(
  person: Signer,
  source: CrossingSource,
  amount: bigint,
  chain: Chain,
  to: string,
): Promise<Prepared> {
  const client = await crossing(person);
  return prepare(
    () =>
      client.send({
        person: person.publicKey(),
        source,
        amount,
        domain: chain.domain,
        recipient: recipientBytes(to),
        max_fee: 0n,
      }),
    () => ({ id: null }),
  );
}

/** How much can cross right now, in dollars with seven decimals. */
export async function readFloat(): Promise<bigint> {
  const client = await crossing();
  return (await client.float()).result;
}

export interface Attestation {
  status: "pending" | "complete";
  message?: string;
  attestation?: string;
}

/** Circle's signature that the USDC was burnt, once it has one. `null` while Circle hasn't seen it. */
export async function readAttestation(hash: string): Promise<Attestation | null> {
  const response = await fetch(`${ATTESTATIONS}/${STELLAR_DOMAIN}?transactionHash=${hash}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Circle answered ${response.status}`);
  const { messages } = (await response.json()) as { messages?: { status: string; message: string; attestation: string }[] };
  const [first] = messages ?? [];
  if (!first) return null;
  return first.status === "complete"
    ? { status: "complete", message: first.message, attestation: first.attestation }
    : { status: "pending" };
}

/** `receiveMessage(bytes message, bytes attestation)`, encoded for an EVM transaction. */
export function receiveMessageData(message: string, attestation: string): string {
  const words = (hex: string) => {
    const bare = hex.replace(/^0x/, "");
    const length = (bare.length / 2).toString(16).padStart(64, "0");
    const padded = bare.padEnd(Math.ceil(bare.length / 64) * 64, "0");
    return length + padded;
  };
  const first = words(message);
  const head = (n: number) => n.toString(16).padStart(64, "0");
  return `0x57ecfd28${head(64)}${head(64 + first.length / 2)}${first}${words(attestation)}`;
}

interface Ethereum {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>;
}

/** Finishes a payment on the other chain with the person's own wallet there. Returns its transaction. */
export async function finishOn(chain: Chain, message: string, attestation: string): Promise<string> {
  const ethereum = (window as unknown as { ethereum?: Ethereum }).ethereum;
  if (!ethereum) throw new Error(`No wallet for ${chain.name} in this browser. MetaMask or Rabby will do.`);
  const [from] = (await ethereum.request({ method: "eth_requestAccounts" })) as string[];
  const chainId = `0x${chain.chainId.toString(16)}`;
  try {
    await ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
  } catch (error) {
    if ((error as { code?: number }).code !== 4902) throw error;
    await ethereum.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId,
          chainName: chain.network,
          rpcUrls: [chain.rpc],
          blockExplorerUrls: [chain.explorer],
          nativeCurrency: chain.gas,
        },
      ],
    });
  }
  return (await ethereum.request({
    method: "eth_sendTransaction",
    params: [{ from, to: TRANSMITTER, data: receiveMessageData(message, attestation) }],
  })) as string;
}
