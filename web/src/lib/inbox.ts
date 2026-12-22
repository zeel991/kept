// Receives claim emails. On the test network that is a public test inbox, and on the real one our own
// (see `services/inbox`). Any mail server would do: whoever receives the email can only do what its
// subject says.

import { isFree } from "./network";

const API = "https://api.maildrop.cc/graphql";
/** The domain of our own inbox, which also answers over HTTPS. */
const OWN: string | undefined = import.meta.env.VITE_INBOX;
/** Without an inbox, nobody could collect a payment to an email address. */
export const hasInbox = Boolean(OWN) || isFree;

/** `pata-` and the end of the payment's id, as in `pata-pwvxmb6k6p2o3` for `C…PWVXMB6K6P2O-3`. */
const mailboxOf = (payment: string) => {
  const [address, number] = payment.split("-");
  return `pata-${address.slice(-12).toLowerCase()}${number}`;
};
export const claimAddress = (payment: string) => `${mailboxOf(payment)}@${OWN ?? "maildrop.cc"}`;

async function ask<T>(query: string, variables: Record<string, string>): Promise<T> {
  const response = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  if (!response.ok) throw new Error("The test inbox didn't answer.");
  return (await response.json()).data;
}

/** The newest email that wants to collect `payment`, as it was sent. Junk can arrive too: `isRight` tells. */
export async function findClaim(
  payment: string,
  isRight: (raw: Uint8Array) => Promise<boolean>,
): Promise<Uint8Array | null> {
  const mailbox = mailboxOf(payment);
  if (OWN) {
    const response = await fetch(`https://${OWN}/${mailbox}`);
    if (!response.ok) throw new Error("The inbox didn't answer.");
    const mails: string[] = await response.json();
    const raws = mails.map((mail) => Uint8Array.from(atob(mail), (char) => char.charCodeAt(0)));
    for (const raw of raws) if (await isRight(raw)) return raw;
    return raws[0] ?? null; // The newest. The page says what is wrong with it.
  }
  const { inbox } = await ask<{ inbox: { id: string; subject: string }[] }>(
    "query ($mailbox: String!) { inbox(mailbox: $mailbox) { id subject } }",
    { mailbox },
  );
  const found = inbox.find(({ subject }) => subject.replace(/\s+/g, " ").startsWith(`Claim ${payment} to `));
  if (!found) return null;
  const { message } = await ask<{ message: { data: string } }>(
    "query ($mailbox: String!, $id: String!) { message(mailbox: $mailbox, id: $id) { data } }",
    { mailbox, id: found.id },
  );
  return new TextEncoder().encode(message.data);
}
