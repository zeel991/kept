import { network } from "./network";
import { StrKey } from "@stellar/stellar-sdk";
import { normalize, readHandle } from "../mail/address";
import { ONE } from "./chain";

const number = (value: bigint) => Number(value) / Number(ONE);
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const coins = (digits: number) =>
  new Intl.NumberFormat("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const dollars = (value: bigint) => usd.format(number(value));
export const xlm = (value: bigint, digits = 1) => `${coins(digits).format(number(value))} XLM`;
export const price = (value: bigint) => `$${number(value).toFixed(number(value) < 1 ? 3 : 2)}`;
/** A price where small moves count. */
export const rate = (value: bigint) => `$${number(value).toFixed(number(value) < 1 ? 4 : 2)}`;
const signed = (text: string, isDown: boolean) => (/[1-9]/.test(text) ? (isDown ? "−" : "+") + text : text);
/** A profit or a loss, with its sign. */
export const gain = (value: bigint) => signed(usd.format(Math.abs(number(value))), value < 0n);
export const percent = (from: bigint, to: bigint) => {
  const change = (Number(to) / Number(from) - 1) * 100;
  return signed(`${Math.abs(change).toFixed(1)}%`, change < 0);
};
/** How far a price is from the live one. */
export const gap = (share: number) =>
  Math.abs(share) < 0.0005
    ? "the live price"
    : `${(Math.abs(share) * 100).toFixed(1)}% ${share < 0 ? "under" : "over"} live`;
/** A market's price, which has 14 decimals. Small ones need more digits than large ones. */
export function quote(value: bigint | number): string {
  const amount = Number(value) / 1e14;
  const digits = amount >= 10 ? 2 : amount >= 0.01 ? 4 : 6;
  return `$${coins(digits).format(amount)}`;
}
/** What some XLM is worth, in dollars. */
export const worth = (amount: bigint, at: bigint) => dollars((amount * at) / ONE);

const inMs = (seconds: bigint | number) => new Date(Number(seconds) * 1000);
export const date = (seconds: bigint | number) =>
  inMs(seconds).toLocaleDateString("en-US", { month: "long", day: "numeric" });
export const time = (seconds: bigint | number) =>
  inMs(seconds).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
export function day(seconds: number): string {
  const daysAgo = Math.round((new Date().setHours(0, 0, 0, 0) - inMs(seconds).setHours(0, 0, 0, 0)) / 86_400_000);
  return daysAgo === 0 ? "Today" : daysAgo === 1 ? "Yesterday" : date(seconds);
}

export const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;
export const transactionUrl = (hash: string) => `${network.explorer}/tx/${hash}`;
export const contractUrl = (id: string) => `${network.explorer}/contract/${id}`;

/** An amount in dollars, with at most two decimals. `null` if it isn't one. */
export function readDollars(text: string): bigint | null {
  const match = text.trim().match(/^\$?(\d{1,6})(?:\.(\d{0,2}))?$/);
  const value = match && BigInt(match[1]) * ONE + (BigInt((match[2] ?? "").padEnd(2, "0")) * ONE) / 100n;
  return value || null;
}

export interface Person {
  kind: "address" | "email" | "handle" | "chain";
  /** What a payment needs: the address, the email address, the handle without its @, or the address on another chain. */
  value: string;
  name: string;
  /** What stands under the name, if that says more. */
  detail: string;
}

const PRACTICE_SHOPS = "pata.shops";
export const practiceShops = (): string[] => JSON.parse(localStorage.getItem(PRACTICE_SHOPS) ?? "[]");
export const addPracticeShop = (address: string) =>
  localStorage.setItem(PRACTICE_SHOPS, JSON.stringify([...practiceShops(), address]));

export function readPerson(text: string): Person | null {
  const value = text.trim();
  if (StrKey.isValidEd25519PublicKey(value) || StrKey.isValidContract(value)) {
    const isShop = practiceShops().includes(value);
    return {
      kind: "address",
      value,
      name: isShop ? "Practice shop" : short(value),
      detail: isShop ? short(value) : "Stellar address",
    };
  }
  if (/^0x[0-9a-fA-F]{40}$/.test(value)) {
    return { kind: "chain", value, name: `${value.slice(0, 6)}…${value.slice(-4)}`, detail: "Address on another chain" };
  }
  const handle = readHandle(value);
  if (handle) return { kind: "handle", value: handle, name: value, detail: "on X" };
  return normalize(value) ? { kind: "email", value, name: nameIn(value), detail: value } : null;
}

/** meera.nair@… is Meera Nair. */
const nameIn = (email: string) =>
  email
    .split("@")[0]
    .split("+")[0]
    .split(/[._-]+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(" ") || email;
