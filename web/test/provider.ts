// An email provider with a key of its own, for tests.

import { createHash, createSign, generateKeyPairSync } from "node:crypto";
import { keyId, type Key } from "../src/mail/keys";

export class Provider {
  private keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
  constructor(private domain: string) {}

  async key(): Promise<Key> {
    const modulus = new Uint8Array(Buffer.from(this.keys.publicKey.export({ format: "jwk" }).n!, "base64url"));
    return { id: await keyId(this.domain, modulus), modulus };
  }

  /** A saved email, as the receiver would download it. Lines are in relaxed form already. */
  send(from: string, to: string, subject: string, body: string): Buffer {
    const hash = createHash("sha256").update(body).digest("base64");
    const time = Math.floor(Date.now() / 1000);
    const tags = `v=1; a=rsa-sha256; c=relaxed/relaxed; d=${this.domain}; s=test; t=${time}; h=from:to:subject; bh=${hash}; b=`;
    const signed = `from:${from}\r\nto:${to}\r\nsubject:${subject}\r\ndkim-signature:${tags}`;
    const signature = createSign("sha256").update(signed).sign(this.keys.privateKey, "base64");
    return Buffer.from(
      `DKIM-Signature: ${tags}${signature}\r\nFrom: ${from}\r\nTo: ${to}\r\nSubject: ${subject}\r\n\r\n${body}`,
    );
  }
}
