import { expect, test } from "vitest";
import { receiveMessageData, recipientBytes } from "../src/lib/crossing";

test("an address on another chain is left-padded to 32 bytes", () => {
  const bytes = recipientBytes("0x000000000000000000000000000000000000dEaD");
  expect(bytes.length).toBe(32);
  expect([...bytes.slice(0, 30)].every((byte) => byte === 0)).toBe(true);
  expect([...bytes.slice(30)]).toEqual([0xde, 0xad]);
});

test("receiveMessage is encoded as Solidity's ABI has it", () => {
  const word = (hex: string) => hex.padStart(64, "0");
  const data = receiveMessageData("0xaabb", "0xcc");
  expect(data).toBe(
    "0x57ecfd28" +
      word("40") +
      word("80") +
      word("2") +
      "aabb".padEnd(64, "0") +
      word("1") +
      "cc".padEnd(64, "0"),
  );
});
