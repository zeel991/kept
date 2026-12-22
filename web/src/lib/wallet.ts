// Signs with the person's own wallet. The app never sees its key: the wallet shows what it is asked to
// sign, and its owner says yes or no there.

import { NETWORK, isFree } from "./network";

export const WALLETS = {
  Freighter: "A browser extension, by Stellar's own foundation",
  Albedo: "Works in any browser, with nothing to install",
};
export type WalletName = keyof typeof WALLETS;

/** Whoever signs for an account that isn't kept by this app. */
export interface Wallet {
  name: WalletName;
  publicKey: () => string;
  /** Takes a transaction and returns it signed, both as base64. */
  sign: (transaction: string) => Promise<string>;
}

interface Connection {
  name: WalletName;
  address: string;
}
const STORED = "pata.wallet";
/** The wallet that this browser is connected to. The page loads again when it changes. */
export const connected: Connection | null = JSON.parse(globalThis.localStorage?.getItem(STORED) ?? "null");

/** Starts the app again with the other account, or with none. */
export function switchTo(connection: Connection | null) {
  if (connection) localStorage.setItem(STORED, JSON.stringify(connection));
  else localStorage.removeItem(STORED);
  location.hash = "#/";
  location.reload();
}

export class WalletError extends Error {}

/** Asks for the address of the account that the person picks in their wallet. */
export async function askWallet(name: WalletName): Promise<Connection> {
  if (name === "Albedo") {
    const { pubkey } = await (await openAlbedo()).publicKey({}).catch(turnedDown);
    return { name, address: pubkey };
  }
  const freighter = await openFreighter();
  if (!(await freighter.isConnected()).isConnected) {
    throw new WalletError("Freighter isn't in this browser. Install it from freighter.app, or use Albedo.");
  }
  const { address, error } = await freighter.requestAccess();
  if (error || !address) throw new WalletError("Freighter didn't give an address. Unlock it and try again.");
  const { networkPassphrase } = await freighter.getNetworkDetails();
  if (networkPassphrase !== NETWORK) {
    throw new WalletError(
      `Freighter is on another network. Switch it to ${isFree ? "Test Net" : "Main Net"} and try again.`,
    );
  }
  return { name, address };
}

export const walletOf = ({ name, address }: Connection): Wallet => ({
  name,
  publicKey: () => address,
  sign: async (transaction) => {
    if (name === "Albedo") {
      const network = isFree ? "testnet" : "public";
      const albedo = await openAlbedo();
      return (await albedo.tx({ xdr: transaction, pubkey: address, network }).catch(turnedDown)).signed_envelope_xdr;
    }
    const freighter = await openFreighter();
    const { signedTxXdr, error } = await freighter.signTransaction(transaction, { address, networkPassphrase: NETWORK });
    return error || !signedTxXdr ? turnedDown(error) : signedTxXdr;
  },
});

function turnedDown(error: unknown): never {
  console.warn(error);
  throw new WalletError("Your wallet didn't sign it, so nothing was sent.");
}

// Both come only when someone uses them.
const openFreighter = async () => (await import("@stellar/freighter-api")).default;
const openAlbedo = async () => (await import("@albedo-link/intent")).default;
