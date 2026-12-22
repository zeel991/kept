// Puts an email back into the exact bytes that its provider signed (RFC 6376, "relaxed").

import { stateAfter } from "./sha256";

export interface Signature {
  domain: string;
  selector: string;
  /** The signed headers, in the form that the contract reads. */
  headers: Uint8Array;
  signature: Uint8Array;
}

export interface Message {
  from: string;
  subject: string;
  signatures: Signature[];
  /** The body, in relaxed form. */
  body: Uint8Array;
}

// One character per byte, so that nothing in the message changes.
const toText = (bytes: Uint8Array) => Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
const toBytes = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0));
export const fromBase64 = (text: string) => toBytes(atob(text.replace(/\s/g, "")));

/** Reads a saved email (`.eml`). */
export function readMessage(raw: Uint8Array): Message {
  const text = toText(raw).replace(/\r?\n/g, "\r\n");
  const split = text.indexOf("\r\n\r\n");
  if (split < 0) throw new Error("This file isn't a saved email.");
  const fields = text
    .slice(0, split)
    .split(/\r\n(?![ \t])/)
    .map((line) => ({ name: line.slice(0, line.indexOf(":")).trim().toLowerCase(), line }));
  const value = (name: string) => relaxed(fields.find((field) => field.name === name)?.line ?? ":").split(/:(.*)/)[1];
  return {
    from: value("from"),
    subject: value("subject"),
    signatures: fields.filter((field) => field.name === "dkim-signature").flatMap(({ line }) => readSignature(line, fields)),
    body: toBytes(relaxedBody(text.slice(split + 4))),
  };
}

function readSignature(line: string, fields: { name: string; line: string }[]): Signature[] {
  const tags = new Map(
    line
      .slice(line.indexOf(":") + 1)
      .split(";")
      .map((tag) => tag.split(/=(.*)/s).map((part) => part?.replace(/\s/g, "")) as [string, string]),
  );
  const [domain, selector, signature, names] = ["d", "s", "b", "h"].map((tag) => tags.get(tag));
  const isUsual = tags.get("a") === "rsa-sha256" && tags.get("c")?.startsWith("relaxed") && !tags.has("l");
  if (!isUsual || !domain || !selector || !signature || !names) return [];

  // A name that is listed twice takes the next field from the bottom up. A name with no field
  // left adds nothing: it only proves that there was none.
  const left = [...fields].reverse();
  const signed = names.split(":").flatMap((name) => {
    const at = left.findIndex((field) => field.name === name.toLowerCase());
    return at < 0 ? [] : left.splice(at, 1).map((field) => relaxed(field.line) + "\r\n");
  });
  const own = relaxed(line.replace(/([;:\s]b\s*=)[^;]*/, "$1"));
  return [
    { domain: domain.toLowerCase(), selector, signature: fromBase64(signature), headers: toBytes(signed.join("") + own) },
  ];
}

function relaxed(line: string): string {
  const at = line.indexOf(":");
  const value = line
    .slice(at + 1)
    .replace(/\r\n/g, "")
    .replace(/[ \t]+/g, " ")
    .trim();
  return `${line.slice(0, at).trim().toLowerCase()}:${value}`;
}

function relaxedBody(body: string): string {
  const lines = body.replace(/[ \t]+/g, " ").replace(/ (?=\r\n|$)/g, "");
  const trimmed = lines.replace(/(\r\n)+$/, "");
  return trimmed && trimmed + "\r\n";
}

/** The end of a body from just before `mark`, and the state of the hash of everything before. */
export function endingFrom(body: Uint8Array, mark: string) {
  const at = toText(body).replace(/=\r\n/g, (soft) => "\0".repeat(soft.length));
  const start = positionOf(at, mark);
  if (start < 0) return null;
  const blocks = Math.floor(start / 64);
  return { state: stateAfter(body, blocks), hashed: blocks * 64, text: body.slice(blocks * 64) };
}

/** Where `mark` last starts, reading past the marks that stand for soft line breaks. */
function positionOf(text: string, mark: string): number {
  const pattern = Array.from(mark, (char) => char.replace(/[^\w ]/, "\\$&")).join("\0*");
  return [...text.matchAll(new RegExp(pattern, "g"))].at(-1)?.index ?? -1;
}
