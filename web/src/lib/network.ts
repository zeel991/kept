// Which network this build of the app is for, and what is there. `VITE_NETWORK` decides.

import { Asset, Networks } from "@stellar/stellar-sdk";
import mainnet from "../../../deployments/mainnet.json";
import rehearsal from "../../../deployments/rehearsal.json";
import testnet from "../../../deployments/testnet.json";

/** What every network has. The first four are ours. */
interface Addresses {
  desk: string;
  mail: string;
  /** Sells just enough XLM to pay someone. */
  seller: string;
  /** The hash of the code that every payment's contract runs. */
  paymentCode: string;
  /** Blend's pool, which lends the dollars. */
  pool: string;
  dollars: string;
  xlm: string;
  reflector: string;
  /** Pays addresses on other chains through Circle's CCTP. Only the test network has it for now. */
  crossing?: string;
}
interface Network {
  /** What the app calls it. */
  name: string;
  /** Whether everything is free, and people can move prices to see what happens. */
  isPractice: boolean;
  /** Whether the network opens accounts for free. */
  isFree: boolean;
  rpc: string;
  passphrase: string;
  explorer: string;
  /** Who issues the dollars. */
  issuer: string;
  /** Where XLM is traded, and what that costs. */
  exchange: "Soroswap" | "Aquarius";
  exchangeFee: string;
  /** An exchange whose price is further from the live one has been drained or played with. */
  widestGap: number;
  addresses: Addresses;
}

const TEST = {
  isFree: true,
  rpc: "https://soroban-testnet.stellar.org",
  passphrase: Networks.TESTNET,
  explorer: "https://stellar.expert/explorer/testnet",
  issuer: "GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56",
};
const NETWORKS: Record<string, Network> = {
  practice: {
    ...TEST,
    name: "Stellar's test network",
    isPractice: true,
    exchange: "Soroswap",
    exchangeFee: "0.3%",
    widestGap: 0.12,
    addresses: testnet,
  },
  /** The test network with everything else as on the real one: people's own wallets, and only live prices. */
  rehearsal: {
    ...TEST,
    name: "Stellar's test network",
    isPractice: false,
    exchange: "Aquarius",
    exchangeFee: "0.3%",
    widestGap: 0.3,
    addresses: rehearsal,
  },
  real: {
    name: "Stellar",
    isPractice: false,
    isFree: false,
    rpc: "https://mainnet.sorobanrpc.com",
    passphrase: Networks.PUBLIC,
    explorer: "https://stellar.expert/explorer/public",
    issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
    exchange: "Aquarius",
    exchangeFee: "0.1%",
    widestGap: 0.02,
    addresses: mainnet,
  },
};

export const network = NETWORKS[import.meta.env.VITE_NETWORK ?? "practice"];
export const { addresses, isPractice, isFree } = network;
/** Another server than the public one, for the real network. */
export const RPC_URL: string = import.meta.env.VITE_RPC ?? network.rpc;
export const NETWORK = network.passphrase;
export const USDC = new Asset("USDC", network.issuer);

/** Contracts that are only there for practice, and Soroswap's router. */
export const practice = testnet;
/** The pool where XLM is traded when the exchange is Aquarius. */
export const aquarius = (isFree ? rehearsal : mainnet).exchange;

/** What everyone should know before they pay. */
export const NOTICE = isFree
  ? "This is Stellar's test network. Nothing here has any value."
  : "Pata is new, and nobody outside has checked its contracts yet. Start with small amounts.";
