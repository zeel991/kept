import { createHash, createSign, createVerify, generateKeyPairSync } from "node:crypto";
import { expect, test } from "vitest";
import { bodyFor, checkKey, destinationIn, strangeKeys, subjectFor } from "../src/lib/claim";
import type { Recipient } from "../src/lib/chain";
import { normalize, readHandle } from "../src/mail/address";
import { keyId } from "../src/mail/keys";
import { endingFrom, readMessage } from "../src/mail/message";
import { sha256, stateAfter } from "../src/mail/sha256";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });

/** Signs a message as a provider would, from its relaxed form. */
function signed(relaxedHeaders: string, relaxedBody: string, names: string) {
  const hash = createHash("sha256").update(relaxedBody, "latin1").digest("base64");
  const tags = `v=1; a=rsa-sha256; c=relaxed/relaxed; d=example.com; s=one; h=${names}; bh=${hash}; b=`;
  const signature = createSign("sha256")
    .update(`${relaxedHeaders}dkim-signature:${tags}`, "latin1")
    .sign(privateKey, "base64");
  const folded = signature.match(/.{1,60}/g)!.join("\r\n        ");
  return `DKIM-Signature: ${tags.replaceAll("; ", ";\r\n        ")}${folded}\r\n`;
}
const isValid = (headers: Uint8Array, signature: Uint8Array) =>
  createVerify("sha256").update(headers).verify(publicKey, signature);
const bytes = (text: string) => Buffer.from(text, "latin1");

test("rebuilds the bytes that were signed", () => {
  const header = signed(
    "from:Ana <ana@example.com>\r\nsubject:A long subject\r\nto:b@c.d\r\n",
    "Hello there\r\n\r\nBye\r\n",
    "from : Subject:to:cc:from",
  );
  const mail = `Received: by x\r\n${header}From:   Ana\t<ana@example.com>\r\nSUBJECT: A long\r\n subject \r\nTo: b@c.d\r\n\r\nHello  there \r\n \r\nBye\r\n\r\n\r\n`;
  for (const raw of [mail, mail.replaceAll("\r\n", "\n")]) {
    const message = readMessage(bytes(raw));
    expect(message.subject).toBe("A long subject");
    expect(message.signatures).toHaveLength(1);
    const [signature] = message.signatures;
    expect([signature.domain, signature.selector]).toEqual(["example.com", "one"]);
    expect(isValid(signature.headers, signature.signature)).toBe(true);
    expect(Buffer.from(message.body).toString()).toBe("Hello there\r\n\r\nBye\r\n");
  }
});

test("takes repeated headers from the bottom up", () => {
  const header = signed("x:two\r\nx:one\r\n", "", "x:x:x");
  const [signature] = readMessage(bytes(`${header}X: one\r\nX: two\r\n\r\n\r\n\r\n`)).signatures;
  expect(isValid(signature.headers, signature.signature)).toBe(true);
});

test("skips signatures that the contract can't check", () => {
  const header = signed("from:a@b.c\r\n", "", "from");
  for (const [from, to] of [
    ["rsa-sha256", "ed25519-sha256"],
    ["relaxed/relaxed", "simple/relaxed"],
    ["v=1", "v=1; l=5"],
  ]) {
    expect(readMessage(bytes(`${header.replace(from, to)}From: a@b.c\r\n\r\n`)).signatures).toEqual([]);
  }
  expect(() => readMessage(bytes("hello"))).toThrow();
});

test("splits a body so that its private part stays hidden", async () => {
  const body = bytes(`${"secret ".repeat(50)}<b> We sent this=\r\n email to @ana </b>\r\n`);
  const end = endingFrom(body, "> We sent this email to @")!;
  const text = Buffer.from(end.text).toString();
  expect(end.hashed % 64).toBe(0);
  expect(text).toContain("We sent this=\r\n email to @ana");
  expect(text.length).toBeLessThan(64 + 50);
  expect(stateAfter(body, 0)).toEqual(
    new Uint8Array(Buffer.from("6a09e667bb67ae853c6ef372a54ff53a510e527f9b05688c1f83d9ab5be0cd19", "hex")),
  );
  // With its own padding added, the state after the last block is the usual hash.
  const padded = Buffer.concat([bytes("abc"), Buffer.from([0x80]), Buffer.alloc(59), Buffer.from([24])]);
  expect(stateAfter(padded, 1)).toEqual(await sha256("abc"));
  expect(endingFrom(body, "> Not there")).toBeNull();
});

test("agrees with the contract on what one inbox is", () => {
  expect(normalize(" A.na+pay@Gmail.com ")).toBe("ana@gmail.com");
  expect(normalize("a.b+c@example.com")).toBe("a.b+c@example.com");
  for (const bad of ["ana", "@a.b", "a@b", "a b@c.d", "a@b.c@d.e", "+x@gmail.com", `${"a".repeat(130)}@b.c`])
    expect(normalize(bad)).toBeNull();
  expect(readHandle("@Ana_01")).toBe("ana_01");
  for (const bad of ["ana", "@", "@a.b", "@abcdefghijklmnop"]) expect(readHandle(bad)).toBeNull();
});

test("says so when a provider signs with a key that the payer didn't know of", async () => {
  const message = readMessage(bytes("From: Ana <A.na@gmail.com>\r\n\r\n"));
  const mail = { headers: bytes(""), signature: bytes(""), modulus: bytes("new") };
  const inbox = async (owner: string, key: string): Promise<Recipient> => ({
    tag: "Email",
    values: [{ owner: await sha256(owner), keys: [await keyId("gmail.com", bytes(key))], code: new Uint8Array(32) }],
  });
  await expect(checkKey(message, mail, await inbox("ana@gmail.com", "old"))).rejects.toThrow(/key that gmail.com/);
  await checkKey(message, mail, await inbox("ana@gmail.com", "new"));
  // Someone else's email is the contract's to refuse.
  await checkKey(message, mail, await inbox("bob@gmail.com", "old"));
});

test("warns when a payment accepts keys that the provider doesn't publish", async () => {
  // A payer can list a key of their own, write the claim themselves and take the dollars first.
  const key = async (domain: string, modulus: string) => ({ id: await keyId(domain, bytes(modulus)), modulus: bytes(modulus) });
  const published: Record<string, Awaited<ReturnType<typeof key>>[]> = {
    "gmail.com": [await key("gmail.com", "real")],
    "x.com": [await key("x.com", "x")],
  };
  const find = async (domain: string) => published[domain] ?? [];
  const code = new Uint8Array(32);
  const inbox = (keys: Uint8Array[]): Recipient => ({ tag: "Email", values: [{ owner: new Uint8Array(32), keys, code }] });
  const real = published["gmail.com"][0].id;
  const own = (await key("gmail.com", "the payer's")).id;
  expect(await strangeKeys(inbox([real]), "gmail.com", find)).toEqual([]);
  expect(await strangeKeys(inbox([real, own]), "gmail.com", find)).toEqual(["gmail.com"]);
  const handle = (x: Uint8Array): Recipient => ({
    tag: "Handle",
    values: [{ name: new Uint8Array(32), x_keys: [x], mail_keys: [real], code }],
  });
  expect(await strangeKeys(handle(published["x.com"][0].id), "x.com", find)).toEqual([]);
  expect(await strangeKeys(handle((await key("x.com", "fake")).id), "x.com", find)).toEqual(["x.com"]);
});

test("reads the account from either subject, and from nothing else", () => {
  const payment = "CABC-2";
  const to = "GXYZ";
  const as = (subject: string) => ({ subject }) as Parameters<typeof destinationIn>[0];
  expect(subjectFor(payment, to)).toBe("Collecting my Pata payment: Claim CABC-2 to GXYZ");
  expect(subjectFor(payment, to, false)).toBe("Claim CABC-2 to GXYZ");
  expect(destinationIn(as(subjectFor(payment, to)), payment)).toBe(to);
  expect(destinationIn(as(subjectFor(payment, to, false)), payment)).toBe(to);
  expect(destinationIn(as("Collecting my Pata payment:\r\n Claim CABC-2 to GXYZ"), payment)).toBe(to);
  expect(destinationIn(as(`Re: ${subjectFor(payment, to)}`), payment)).toBeNull();
  expect(destinationIn(as(subjectFor("CABC-3", to)), payment)).toBeNull();
});

test("the claim email reads as a letter, with nothing private in it", () => {
  const body = bodyFor({ amount: "$5.00", paidTo: "my email address", payment: "CABC…WXYZ-2", into: "GABC…WXYZ", until: "Dec 30", app: "https://pata.example/" });
  expect(body.split("\n")[0]).toBe("Pata payment claim");
  expect(body).toContain("Amount: $5.00");
  expect(body).not.toMatch(/@/);
});
