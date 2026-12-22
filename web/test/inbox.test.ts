// The worker that receives claim emails on the real network, with a stand-in for Cloudflare's storage.

import { expect, test } from "vitest";
// @ts-expect-error It is plain JavaScript, as Cloudflare runs it.
import worker from "../../services/inbox/worker.js";

function open() {
  const kept = new Map<string, ArrayBuffer>();
  const MAIL = {
    list: async ({ prefix }: { prefix: string }) => ({
      keys: [...kept.keys()]
        .filter((name) => name.startsWith(prefix))
        .sort()
        .map((name) => ({ name })),
    }),
    put: async (name: string, mail: ArrayBuffer) => void kept.set(name, mail),
    get: async (name: string) => kept.get(name) ?? null,
  };
  const send = async (to: string, text: string) => {
    let refusal = "";
    const raw = new Response(text).body;
    await worker.email({ to, raw, rawSize: text.length, setReject: (why: string) => void (refusal = why) }, { MAIL });
    return refusal;
  };
  const ask = (path: string, method = "GET"): Promise<Response> =>
    worker.fetch(new Request(`https://claims.example/${path}`, { method }), { MAIL });
  return { send, ask };
}
const BOX = "pata-pwvxmb6k6p2o3";

test("keeps emails for a payment, and gives back the newest first", async () => {
  const { send, ask } = open();
  expect(await send(`${BOX}@claims.example`, "first")).toBe("");
  await new Promise((done) => setTimeout(done, 5));
  expect(await send(`${BOX.toUpperCase()}@claims.example`, "second")).toBe("");
  const mails: string[] = await (await ask(BOX)).json();
  expect(mails.map(atob)).toEqual(["second", "first"]);
  expect(await (await ask("pata-aaaaaaaaaaaa1")).json()).toEqual([]);
});

test("takes nothing else", async () => {
  const { send, ask } = open();
  expect(await send("info@claims.example", "hello")).toMatch(/no such mailbox/);
  expect(await send(`${BOX}@claims.example`, "x".repeat(200_001))).toMatch(/too large/);
  for (const path of ["", "info", `${BOX}/../x`]) expect((await ask(path)).status).toBe(404);
  expect((await ask(BOX, "POST")).status).toBe(404);
  for (let count = 0; count < 20; count++) expect(await send(`${BOX}@claims.example`, "junk")).toBe("");
  expect(await send(`${BOX}@claims.example`, "junk")).toMatch(/full/);
});
