// Finds the keys that an email provider signs with, in DNS.

import { fromBase64 } from "./message";
import { sha256 } from "./sha256";

/**
 * The names under which well-known providers publish their keys. DNS can't list them, so a new one
 * has to be added here: look for `s=` in the DKIM-Signature of an email from that provider.
 */
const SELECTORS: Record<string, string[]> = {
  "gmail.com": ["20260707", "20251104"],
  "x.com": ["dkim-202308"],
  "outlook.com": ["selector1", "selector2"],
  "hotmail.com": ["selector1", "selector2"],
  "icloud.com": ["1a1hai"],
  "yahoo.com": ["s2048"],
  "proton.me": ["protonmail", "protonmail2", "protonmail3"],
};
/** The names that Google Workspace, Microsoft 365 and others use for a customer's own domain. */
const USUAL = ["google", "selector1", "selector2", "protonmail", "fm1", "s1", "k1", "default"];

/** The providers that the owner of a handle on X can answer from. */
export const PROVIDERS = Object.keys(SELECTORS).filter((domain) => domain !== "x.com");

export interface Key {
  id: Uint8Array;
  modulus: Uint8Array;
}

/** The keys that `domain` signs with now. Empty if there are none that the contract can check. */
export async function findKeys(domain: string): Promise<Key[]> {
  const found = await Promise.all((SELECTORS[domain] ?? USUAL).map((selector) => findKey(domain, selector)));
  return found.filter((key) => key !== null);
}

export async function findKey(domain: string, selector: string): Promise<Key | null> {
  const name = encodeURIComponent(`${selector}._domainkey.${domain}`);
  const response = await fetch(`https://dns.google/resolve?name=${name}&type=TXT`);
  if (!response.ok) throw new Error(`Couldn't look up the keys of ${domain}.`);
  const answer: { Answer?: { type: number; data: string }[] } = await response.json();
  const record = answer.Answer?.find((entry) => entry.type === 16 && /p=/.test(entry.data))?.data;
  const text = record?.replace(/"\s*"|"/g, "").match(/p=([A-Za-z0-9+/=\s]+)/)?.[1];
  const modulus = text ? readModulus(fromBase64(text)) : null;
  return modulus && { id: await keyId(domain, modulus), modulus };
}

/** See `KeyId` in crates/shared. */
export async function keyId(domain: string, modulus: Uint8Array): Promise<Uint8Array> {
  return sha256(Uint8Array.from([...new TextEncoder().encode(domain), 0, ...modulus]));
}

/** The modulus of an RSA-2048 key with exponent 65537, or `null` for any other key. */
function readModulus(der: Uint8Array): Uint8Array | null {
  // The key ends with: INTEGER of 257 bytes (a zero, then the modulus), INTEGER 65537.
  const end = [0x02, 0x03, 0x01, 0x00, 0x01];
  const start = der.length - end.length - 261;
  const isUsual =
    start >= 0 &&
    end.every((byte, i) => der[der.length - end.length + i] === byte) &&
    [0x02, 0x82, 0x01, 0x01, 0x00].every((byte, i) => der[start + i] === byte);
  return isUsual ? der.slice(start + 5, start + 261) : null;
}
