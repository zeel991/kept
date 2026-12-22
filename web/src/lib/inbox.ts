// Receives claim emails, through a public test inbox. Any mail server would do: whoever receives
// the email can only do what its subject says.

const API = "https://api.maildrop.cc/graphql";

/** `pata-` and the end of the payment's id, as in `pata-pwvxmb6k6p2o3` for `C…PWVXMB6K6P2O-3`. */
const mailboxOf = (payment: string) => {
  const [address, number] = payment.split("-");
  return `pata-${address.slice(-12).toLowerCase()}${number}`;
};
export const claimAddress = (payment: string) => `${mailboxOf(payment)}@maildrop.cc`;

async function ask<T>(query: string, variables: Record<string, string>): Promise<T> {
  const response = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  if (!response.ok) throw new Error("The test inbox didn't answer.");
  return (await response.json()).data;
}

/** The newest email that wants to collect `payment`, as it was sent. */
export async function findClaim(payment: string): Promise<Uint8Array | null> {
  const mailbox = mailboxOf(payment);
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
