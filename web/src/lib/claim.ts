// Turns saved emails into what the payment contract needs to see.

import { normalize } from "../mail/address";
import { findKey, findKeys, keyId, PROVIDERS } from "../mail/keys";
import { endingFrom, readMessage, type Message } from "../mail/message";
import { sha256 } from "../mail/sha256";
import type { Ending, Recipient, SignedMail } from "./chain";

/** The words that a payment from after Dec 23 accepts before its claim, so that the email reads as what it is. */
export const LEAD = "Collecting my Pata payment: ";

/** The subject that collects `payment`, exactly as the contract expects it. Older payments take the bare claim. */
export const subjectFor = (payment: string, to: string, isReadable = true) =>
  `${isReadable ? LEAD : ""}Claim ${payment} to ${to}`;

/** The `Claim … to …` part of a subject, with or without the readable words before it. */
export const claimIn = (subject: string) => {
  const one = subject.replace(/\s+/g, " ").trim();
  return one.startsWith(LEAD) ? one.slice(LEAD.length) : one;
};

/** Reads `to` back from the subject, so that the email alone is enough. */
export const destinationIn = (message: Message, payment: string) => {
  const claim = claimIn(message.subject);
  return claim.startsWith(`Claim ${payment} to `) ? claim.split(" ")[3] : null;
};

/** The body of the email that collects a payment. The contract reads only the subject; this is for people. */
export function bodyFor(lines: { amount: string; paidTo: string; payment: string; into: string; until: string; app: string }) {
  return [
    "Pata payment claim",
    "",
    `Amount: ${lines.amount}`,
    `Paid to: ${lines.paidTo}`,
    `Payment: ${lines.payment}`,
    `Collect into: ${lines.into}`,
    `Open until: ${lines.until}`,
    "",
    "I'm collecting this payment. My email provider signs this email, and Pata checks that signature on Stellar.",
    "The subject names the payment and the account, so the dollars can only go to that account.",
    "",
    `Sent with Pata: ${lines.app}`,
  ]
    .join("\n")
    .replaceAll("…", "..."); // Plain ASCII, so that no mail program has to re-encode the body.
}

type FindKey = typeof findKey;

/** The provider's own signature on a message, with the key that it was made with. */
export async function signedMail(message: Message, find: FindKey = findKey): Promise<SignedMail> {
  const domain = message.from.match(/@([^@>\s]+)>?$/)?.[1].toLowerCase();
  const signature = message.signatures.find((one) => one.domain === domain);
  if (!domain || !signature) {
    throw new Error("This copy has no signature from the email provider. Copies in the Sent folder don't have one.");
  }
  const key = await find(domain, signature.selector);
  if (!key) throw new Error(`${domain} no longer publishes the key that signed this email.`);
  return { headers: signature.headers, signature: signature.signature, modulus: key.modulus };
}

/** Explains it when the right person writes, but with a key that the payer didn't know of. */
export async function checkKey(message: Message, mail: SignedMail, recipient: Recipient): Promise<void> {
  if (recipient.tag === "Address") return;
  const [to] = recipient.values;
  const sender = normalize(message.from.match(/[^<\s]+@[^@>\s]+(?=>?$)/)?.[0] ?? "");
  if (!sender) return;
  if ("owner" in to && to.owner.join() !== (await sha256(sender)).join()) return;
  const domain = sender.split("@")[1];
  const id = (await keyId(domain, mail.modulus)).join();
  if (![...("keys" in to ? to.keys : to.mail_keys)].some((key) => key.join() === id)) {
    throw new Error(
      `This payment doesn't know the key that ${domain} signs with now. The payer gets the money back when the time is up, and can pay you again.`,
    );
  }
}

/** Whether an email could collect `payment`, as far as can be told without asking the contract. */
export async function canCollect(raw: Uint8Array, payment: string, recipient: Recipient): Promise<boolean> {
  try {
    const message = readMessage(raw);
    if (!destinationIn(message, payment)) return false;
    const [to] = recipient.values;
    if (typeof to !== "string" && "owner" in to) {
      const sender = normalize(message.from.match(/[^<\s]+@[^@>\s]+(?=>?$)/)?.[0] ?? "");
      if (!sender || to.owner.join() !== (await sha256(sender)).join()) return false;
    }
    await checkKey(message, await signedMail(message), recipient);
    return true;
  } catch {
    return false;
  }
}

/** The parts of an account email from X that show who it was for. */
export async function readNotice(raw: Uint8Array, find: FindKey = findKey): Promise<[SignedMail, Ending]> {
  const message = readMessage(raw);
  const ending = endingFrom(message.body, "> We sent this email to @");
  if (!/\bverify@x\.com>?$/i.test(message.from) || !ending) {
    throw new Error("Choose an email that X sent from verify@x.com, such as “New login to X”.");
  }
  return [await signedMail(message, find), ending];
}

/** This provider can't prove who wrote an email, so nobody could collect there. */
export class UnsignedError extends Error {}

/**
 * A secret for one payment, which only its link carries. The contract keeps its hash, and collecting
 * needs the secret itself. So an email that someone tricked out of the inbox, like an automatic answer
 * that repeats the subject, collects nothing without the link.
 */
export const newSecret = () => crypto.getRandomValues(new Uint8Array(32));
export const secretText = (secret: Uint8Array) =>
  btoa(String.fromCharCode(...secret)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export function readSecret(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]{43}$/.test(text)) return null;
  return Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
}

export async function toEmail(address: string, secret: Uint8Array): Promise<Recipient> {
  const inbox = normalize(address)!;
  const domain = inbox.split("@")[1];
  const keys = (await findKeys(domain)).map((key) => key.id);
  if (!keys.length) throw new UnsignedError(`${domain} doesn't sign its email in a way that Pata can check, so nobody could collect this.`);
  return { tag: "Email", values: [{ owner: await sha256(inbox), keys, code: await sha256(secret) }] };
}

export async function toHandle(handle: string, secret: Uint8Array): Promise<Recipient> {
  const [x, ...providers] = await Promise.all(["x.com", ...PROVIDERS].map(findKeys));
  const mail = new Map(providers.flat().map((key) => [key.modulus.join() + key.id.join(), key.id]));
  return {
    tag: "Handle",
    values: [
      {
        name: await sha256(handle),
        x_keys: x.map((key) => key.id),
        mail_keys: [...mail.values()],
        code: await sha256(secret),
      },
    ],
  };
}

/**
 * Keys that a payment accepts but the provider doesn't publish. The payer chose the keys, so a payer
 * could list one of their own, write the claim themselves, and take the dollars back before the
 * recipient collects. The recipient checks here, before relying on the payment.
 */
export async function strangeKeys(recipient: Recipient, domain: string, find = findKeys): Promise<string[]> {
  if (recipient.tag === "Address") return [];
  const [to] = recipient.values;
  const known = async (where: string) => new Set((await find(where)).map((key) => key.id.join()));
  const problems: string[] = [];
  if ("x_keys" in to) {
    const x = await known("x.com");
    if (to.x_keys.some((key) => !x.has(key.join()))) problems.push("x.com");
  }
  // For a handle, the owner can answer from any of the usual providers.
  const where = "keys" in to ? [domain] : PROVIDERS;
  const own = new Set((await Promise.all(where.map(known))).flatMap((set) => [...set]));
  const listed = "keys" in to ? to.keys : to.mail_keys;
  if (listed.some((key) => !own.has(key.join()))) problems.push("keys" in to ? domain : "email providers");
  return problems;
}
