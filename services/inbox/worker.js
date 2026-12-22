// The inbox for claim emails, as a Cloudflare Email Worker. It keeps the last emails for each payment for
// a day, and gives them to whoever asks for that payment. That is safe: an email can only do what its
// subject says, its sender and subject end up on Stellar anyway, and the payment contract checks its
// signature. This only passes it on.
//
// Setup: a domain on Cloudflare with Email Routing, a catch-all rule that sends to this worker, a KV
// namespace bound as MAIL, and a route for the same domain. Then build the app with VITE_INBOX=<domain>.

const MAILBOX = /^pata-[a-z2-7]{12}\d{1,10}$/;
const MOST_BYTES = 200_000;
/** Someone may send junk to a mailbox, so the newest email isn't always the right one. */
const MOST_MAILS = 20;
const A_DAY = 86_400;

export default {
  async email(message, env) {
    const mailbox = message.to.split("@")[0].toLowerCase();
    if (!MAILBOX.test(mailbox)) return message.setReject("There is no such mailbox.");
    if (message.rawSize > MOST_BYTES) return message.setReject("That is too large. Leave the email empty.");
    const raw = await new Response(message.raw).arrayBuffer();
    const { keys } = await env.MAIL.list({ prefix: `${mailbox}/` });
    if (keys.length >= MOST_MAILS) return message.setReject("This mailbox is full. Try again tomorrow.");
    // Keys sort as text, and these numbers all have the same length.
    await env.MAIL.put(`${mailbox}/${Date.now()}-${crypto.randomUUID()}`, raw, { expirationTtl: A_DAY });
  },

  /** `GET /<mailbox>` answers with its emails, newest first, each as base64. */
  async fetch(request, env) {
    const headers = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" };
    const mailbox = new URL(request.url).pathname.slice(1);
    if (request.method !== "GET" || !MAILBOX.test(mailbox)) return new Response(null, { status: 404, headers });
    const { keys } = await env.MAIL.list({ prefix: `${mailbox}/` });
    const mails = await Promise.all(keys.reverse().map(({ name }) => env.MAIL.get(name, "arrayBuffer")));
    const texts = mails.filter(Boolean).map((mail) => Buffer.from(mail).toString("base64"));
    return Response.json(texts, { headers });
  },
};
