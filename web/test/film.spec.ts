// Records the app on a phone screen while it is used on Stellar's test network.
import { expect, test, type Frame, type Locator } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";

// The app runs in a frame of a phone's size that is drawn larger, so the film is sharp.
const SCALE = 2.5;
test.use({ viewport: { width: 390 * SCALE, height: 844 * SCALE }, trace: "off" });
const STAGE = `<!doctype html><style>*{margin:0}body{overflow:hidden}iframe{border:0;width:390px;height:844px;transform:scale(${SCALE});transform-origin:0 0}</style><iframe name="app" src="/"></iframe>`;

test("film", async ({ page }) => {
  mkdirSync("film/frames", { recursive: true });
  const frames: { file: string; time: number }[] = [];
  const marks: Record<string, number> = {};
  const mark = (name: string) => void (marks[name] = Date.now() / 1000);
  await page.addInitScript(() => {
    addEventListener("DOMContentLoaded", () => {
      if (window === window.top) return;
      const dot = document.createElement("div");
      dot.style.cssText =
        "position:fixed;z-index:99999;left:-60px;top:0;width:34px;height:34px;margin:-17px;border-radius:50%;pointer-events:none;background:rgba(16,24,21,.22);border:1.5px solid rgba(255,255,255,.75);opacity:0;transition:opacity .25s";
      document.documentElement.append(dot);
      let timer = 0;
      addEventListener("mousemove", (event) => {
        dot.style.left = `${event.clientX}px`;
        dot.style.top = `${event.clientY}px`;
        dot.style.opacity = "1";
        clearTimeout(timer);
        timer = window.setTimeout(() => (dot.style.opacity = "0"), 500);
      }, true);
    });
  });
  const wait = (ms: number) => page.waitForTimeout(ms);
  let app: Frame;
  const open = (hash: string) => app.evaluate((next) => void (location.hash = next), hash);
  let at = [195 * SCALE, 700 * SCALE];
  const go = async (x: number, y: number, ms = 380) => {
    const [fromX, fromY] = at;
    const steps = Math.round(ms / 16);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, ease = t * t * (3 - 2 * t);
      await page.mouse.move(fromX + (x - fromX) * ease, fromY + (y - fromY) * ease);
      await wait(12);
    }
    at = [x, y];
  };
  const tap = async (target: Locator) => {
    await target.scrollIntoViewIfNeeded();
    const box = (await target.boundingBox())!;
    await go(box.x + box.width / 2, box.y + box.height / 2);
    await wait(90);
    await page.mouse.down();
    await wait(70);
    await page.mouse.up();
  };
  const type = async (keys: string) => {
    for (const key of keys) {
      await tap(app.getByRole("button", { name: key, exact: true }));
      await wait(130);
    }
  };
  const slideToPay = async (name: string, label = "Slide to pay", done = /^Paid to/) => {
    const slide = app.getByRole("button", { name: label });
    await expect(slide).toBeEnabled();
    await wait(1200);
    mark(`${name}-ready`);
    await wait(2600);
    const box = (await slide.boundingBox())!;
    await go(box.x + 32 * SCALE, box.y + 31 * SCALE, 500);
    mark(`${name}-slide`);
    await page.mouse.down();
    await go(box.x + box.width - 26 * SCALE, box.y + 31 * SCALE, 800);
    await wait(150);
    await page.mouse.up();
    mark(`${name}-sent`);
    await expect(app.getByRole("heading", { name: done })).toBeVisible();
    mark(`${name}-paid`);
    await wait(4200);
  };

  const drag = async (name: string, to: number, ms: number, start = "move") => {
    const slider = app.getByRole("slider", { name: `Practice price of ${name}` });
    await slider.evaluate((el) => el.closest("section")!.scrollIntoView({ behavior: "smooth", block: "end" }));
    await wait(1100);
    mark(start);
    await wait(1000);
    const box = (await slider.boundingBox())!;
    const [low, high, now] = await slider.evaluate((el: HTMLInputElement) => [+el.min, +el.max, +el.value]);
    const x = (value: number) => box.x + 10 * SCALE + ((value - low) / (high - low)) * (box.width - 20 * SCALE);
    await go(x(now), box.y + box.height / 2, 500);
    await page.mouse.down();
    await go(x(to), box.y + box.height / 2, ms);
    await wait(300);
    await page.mouse.up();
  };

  await page.route("**/stage", (route) => route.fulfill({ contentType: "text/html", body: STAGE }));
  await page.goto("/stage");
  await expect.poll(() => page.frame("app")?.url()).toMatch(/4173/);
  app = page.frame("app")!;
  await expect(app.getByText("You can pay up to")).toBeVisible();
  // Test dollars, before the film starts.
  await open("#/trade/XLM/buy");
  await app.getByRole("button", { name: /500 of test dollars/ }).click();
  await expect(app.getByRole("button", { name: "$100" })).toBeVisible();
  await open("#/");
  await expect(app.getByText("You can pay up to")).toBeVisible();
  await wait(2500);
  const cdp = await page.context().newCDPSession(page);
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    const file = `${String(frames.length).padStart(5, "0")}.jpg`;
    writeFileSync(`film/frames/${file}`, Buffer.from(data, "base64"));
    frames.push({ file, time: metadata.timestamp! });
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 94, maxWidth: 1000, maxHeight: 2200, everyNthFrame: 1 });
  mark("home");
  await wait(3500);

  await tap(app.getByRole("link", { name: "Trade", exact: true }));
  mark("markets");
  await wait(1900);
  await page.mouse.move(195 * SCALE, 500 * SCALE);
  for (let i = 0; i < 40; i++) {
    await page.mouse.wheel(0, 14 * SCALE);
    await wait(30);
  }
  await wait(700);
  for (let i = 0; i < 40; i++) {
    await page.mouse.wheel(0, -14 * SCALE);
    await wait(18);
  }
  await wait(400);
  await tap(app.getByRole("link", { name: /Bitcoin/ }));
  mark("market");
  await wait(2300);
  await tap(app.getByRole("link", { name: "Up", exact: true }));
  mark("open-amount");
  await wait(700);
  await type("100");
  await slideToPay("open", "Slide to open", /goes up$/);
  await tap(app.getByRole("link", { name: "Watch it" }));
  mark("position");
  await wait(1200);
  await drag("Bitcoin", 118, 1700);
  mark("move-set");
  await expect(app.getByText(/Moving Bitcoin/)).toBeHidden();
  await app.evaluate(() => document.querySelector(".ticker")!.scrollIntoView({ behavior: "smooth", block: "end" }));
  mark("moved");
  await wait(3500);
  await tap(app.getByRole("link", { name: "Pay from it" }));
  mark("from-who");
  await wait(1200);
  await tap(app.getByRole("button", { name: /A practice shop/ }));
  await expect(app.getByText("Practice shop", { exact: true })).toBeVisible();
  mark("from-amount");
  await wait(900);
  await type("40");
  await wait(900);
  await tap(app.getByRole("button", { name: "Review" }));
  mark("from-review");
  await slideToPay("from");
  await tap(app.getByRole("link", { name: /Bitcoin, up/ }));
  mark("rest");
  await wait(2200);
  await tap(app.getByRole("button", { name: "Close it" }));
  mark("closing");
  await slideToPay("close", "Slide to close", /^Back in/);

  await open("#/trade/XLM");
  await expect(app.getByText("since yesterday")).toBeVisible();
  mark("xlm");
  await wait(2500);
  await tap(app.getByRole("link", { name: "Buy", exact: true }));
  mark("buy");
  await wait(900);
  await type("100");
  await slideToPay("buy", "Slide to buy", /^Bought for/);
  await tap(app.getByRole("link", { name: "Done" }));
  await expect(app.getByText("since yesterday")).toBeVisible();
  await wait(1500);

  await tap(app.getByRole("link", { name: /Pay from this position/ }));
  mark("who");
  await wait(1300);
  await tap(app.getByRole("link", { name: /Practice shop/ }));
  await expect(app.getByText("Practice shop", { exact: true })).toBeVisible();
  mark("shop-amount");
  await wait(900);
  await type("40");
  await wait(1200);
  await tap(app.getByRole("button", { name: "Review" }));
  mark("shop-review");
  await slideToPay("shop");
  await tap(app.getByRole("link", { name: /kept/ }));
  await expect(app.getByText("since yesterday")).toBeVisible();
  mark("payment");
  await wait(4500);
  const payment = new URL(app.url()).hash;

  await open("#/trade/XLM");
  await expect(app.getByText("since yesterday")).toBeVisible();
  await drag("XLM", 73, 2200, "price");
  mark("price-set");
  await expect(app.getByText("came back to you")).toBeVisible({ timeout: 150_000 });
  mark("sold");
  await wait(5000);
  await open(payment);
  mark("settled");
  await wait(3500);
  await open("#/trade/XLM");
  mark("reset");
  await app.getByRole("slider", { name: "Practice price of XLM" }).fill("99");
  await app.getByRole("slider", { name: "Practice price of XLM" }).press("ArrowRight");
  await wait(1000);
  await expect(app.getByText(/Moving XLM/)).toBeHidden();

  await open("#/pay");
  await wait(800);
  mark("email-who");
  await app.getByLabel("Who to pay").pressSequentially("meera@gmail.com", { delay: 85 });
  await wait(1100);
  await tap(app.getByRole("link", { name: /Meera/ }));
  mark("email-amount");
  await wait(700);
  await type("12.5");
  await wait(900);
  await tap(app.getByRole("button", { name: "Review" }));
  mark("email-review");
  await slideToPay("email");
  const id = app.url().split("/").pop();
  await open(`#/collect/${id}`);
  await expect(app.getByText("is waiting for your email address")).toBeVisible();
  mark("collect");
  await wait(6500);

  await open("#/earn");
  await expect(app.getByRole("button", { name: /^Earn on/ })).toBeVisible();
  mark("earn");
  await wait(1600);
  await tap(app.getByRole("button", { name: /^Earn on/ }));
  mark("earn-sent");
  await expect(app.getByText("Done. See it on Stellar")).toBeVisible();
  mark("earning");
  await wait(4500);
  await open("#/pay");
  await wait(900);
  mark("earn-who");
  await wait(500);
  await tap(app.getByRole("link", { name: /Practice shop/ }));
  mark("earn-amount");
  await wait(700);
  await tap(app.getByRole("button", { name: /Keep my XLM/ }));
  await wait(1300);
  await tap(app.getByRole("button", { name: /^Dollars that earn/ }));
  await wait(700);
  await type("25");
  await wait(900);
  await tap(app.getByRole("button", { name: "Review" }));
  mark("earn-review");
  await slideToPay("earn-pay");

  await open("#/");
  mark("end");
  await wait(5000);
  await cdp.send("Page.stopScreencast");
  mark("stop");

  const start = frames[0].time;
  const lines = frames.map(({ file, time }, i) => `file 'frames/${file}'\nduration ${Math.max((frames[i + 1]?.time ?? marks.stop) - time, 0.001).toFixed(4)}`);
  writeFileSync("film/list.txt", `${lines.join("\n")}\nfile 'frames/${frames.at(-1)!.file}'\n`);
  for (const name in marks) marks[name] = +(marks[name] - start).toFixed(3);
  writeFileSync("film/marks.json", JSON.stringify({ frames: frames.length, marks }, null, 1));
  console.log(JSON.stringify(marks));
});
