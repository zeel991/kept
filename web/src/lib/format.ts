import { StrKey } from "@stellar/stellar-sdk";
import { normalize, readHandle } from "../mail/address";
import { ONE } from "./chain";

const number = (value: bigint) => Number(value) / Number(ONE);
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export const dollars = (value: bigint) => usd.format(number(value));
export const xlm = (value: bigint) =>
  `${number(value).toLocaleString("en-US", { maximumFractionDigits: number(value) < 100 ? 1 : 0 })} XLM`;
export const price = (value: bigint) => `$${number(value).toFixed(number(value) < 1 ? 4 : 2)}`;
export const day = (seconds: bigint | number) =>
  new Date(Number(seconds) * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
export const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;
export const transactionUrl = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;

/** An amount in dollars, with at most two decimals. `null` if it isn't one. */
export function readDollars(text: string): bigint | null {
  const match = text.trim().match(/^\$?(\d{1,6})(?:\.(\d{1,2}))?$/);
  const value = match && BigInt(match[1]) * ONE + (BigInt((match[2] ?? "").padEnd(2, "0")) * ONE) / 100n;
  return value || null;
}

export type Payee = { kind: "address" | "email" | "handle"; value: string; label: string };

export function readPayee(text: string): Payee | null {
  const value = text.trim();
  if (StrKey.isValidEd25519PublicKey(value) || StrKey.isValidContract(value)) {
    return { kind: "address", value, label: short(value) };
  }
  const handle = readHandle(value);
  if (handle) return { kind: "handle", value: handle, label: value };
  return normalize(value) ? { kind: "email", value, label: value } : null;
}
