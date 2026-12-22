// Turns saved emails into what the payment contract needs to see.

import { normalize } from "../mail/address";
import { findKey, findKeys, keyId, PROVIDERS } from "../mail/keys";
import { endingFrom, readMessage, type Message } from "../mail/message";
import { sha256 } from "../mail/sha256";
import type { Ending, Recipient, SignedMail } from "./chain";

/** The subject that collects `payment`, exactly as the contract expects it. */
export const subjectFor = (payment: string, to: string) => `Claim ${payment} to ${to}`;

/** Reads `to` back from the subject, so that the email alone is enough. */
export const destinationIn = (message: Message, payment: string) =>
  message.subject.startsWith(`Claim ${payment} to `) ? message.subject.split(" ")[3] : null;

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

/** The parts of an account email from X that show who it was for. */
export async function readNotice(raw: Uint8Array, find: FindKey = findKey): Promise<[SignedMail, Ending]> {
  const message = readMessage(raw);
  const ending = endingFrom(message.body, "> We sent this email to @");
  if (!/\bverify@x\.com>?$/i.test(message.from) || !ending) {
    throw new Error("Choose an email that X sent from verify@x.com, such as “New login to X”.");
  }
  return [await signedMail(message, find), ending];
}

export async function toEmail(address: string): Promise<Recipient> {
  const inbox = normalize(address)!;
  const domain = inbox.split("@")[1];
  const keys = (await findKeys(domain)).map((key) => key.id);
  if (!keys.length) throw new Error(`${domain} doesn't sign its email in a way that this app can check.`);
  return { tag: "Email", values: [{ owner: await sha256(inbox), keys }] };
}

export async function toHandle(handle: string): Promise<Recipient> {
  const [x, ...providers] = await Promise.all(["x.com", ...PROVIDERS].map(findKeys));
  const mail = new Map(providers.flat().map((key) => [key.modulus.join() + key.id.join(), key.id]));
  return {
    tag: "Handle",
    values: [{ name: await sha256(handle), x_keys: x.map((key) => key.id), mail_keys: [...mail.values()] }],
  };
}
