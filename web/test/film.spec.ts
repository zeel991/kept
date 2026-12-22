// Records the app on a phone screen while it is used on Stellar's test network.
import { expect, test, type Locator } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";

test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: false, trace: "off" });

test("film", async ({ page }) => {
  mkdirSync("film/frames", { recursive: true });
  const frames: { file: string; time: number }[] = [];
  const marks: Record<string, number> = {};
  const mark = (name: string) => void (marks[name] = Date.now() / 1000);
  await page.addInitScript(() => {
    addEventListener("DOMContentLoaded", () => {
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
  let at = [195, 700];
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
      await tap(page.getByRole("button", { name: key, exact: true }));
      await wait(130);
    }
  };
  const slideToPay = async (name: string) => {
    const slide = page.getByRole("button", { name: "Slide to pay" });
    await expect(slide).toBeEnabled();
    await wait(1200);
    mark(`${name}-ready`);
    await wait(2600);
    const box = (await slide.boundingBox())!;
    await go(box.x + 32, box.y + 31, 500);
    mark(`${name}-slide`);
    await page.mouse.down();
    await go(box.x + box.width - 26, box.y + 31, 800);
    await wait(150);
    await page.mouse.up();
    mark(`${name}-sent`);
    await expect(page.getByRole("heading", { name: /^Paid to/ })).toBeVisible();
    mark(`${name}-paid`);
    await wait(4200);
  };

  await page.goto("/");
  await expect(page.getByText("You can pay up to")).toBeVisible();
  await wait(1500);
  const cdp = await page.context().newCDPSession(page);
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    const file = `${String(frames.length).padStart(5, "0")}.jpg`;
    writeFileSync(`film/frames/${file}`, Buffer.from(data, "base64"));
    frames.push({ file, time: metadata.timestamp! });
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 94, maxWidth: 1170, maxHeight: 2532, everyNthFrame: 1 });
  mark("home");
  await wait(3500);

  await tap(page.getByRole("link", { name: "Pay", exact: true }));
  mark("who");
  await wait(1300);
  await tap(page.getByRole("button", { name: /A practice shop/ }));
  await expect(page.getByText("Practice shop", { exact: true })).toBeVisible();
  mark("shop-amount");
  await wait(900);
  await type("40");
  await wait(1200);
  await tap(page.getByRole("button", { name: "Review" }));
  mark("shop-review");
  await slideToPay("shop");
  await tap(page.getByRole("link", { name: /kept/ }));
  await expect(page.getByText("since yesterday")).toBeVisible();
  mark("payment");
  await wait(4500);
  const payment = page.url();

  await page.goto("/#/account");
  const slider = page.getByRole("slider", { name: "Practice price of XLM" });
  await slider.scrollIntoViewIfNeeded();
  await wait(900);
  mark("price");
  await wait(1200);
  const box = (await slider.boundingBox())!;
  const [low, high, now] = await slider.evaluate((el: HTMLInputElement) => [+el.min, +el.max, +el.value]);
  const x = (value: number) => box.x + 10 + ((value - low) / (high - low)) * (box.width - 20);
  await go(x(now), box.y + box.height / 2, 500);
  await page.mouse.down();
  await go(x(73), box.y + box.height / 2, 2200);
  await wait(300);
  await page.mouse.up();
  mark("price-set");
  await expect(page.getByText("came back to you")).toBeVisible({ timeout: 150_000 });
  mark("sold");
  await wait(5000);
  await page.goto(payment);
  mark("settled");
  await wait(3500);
  await page.goto("/#/account");
  mark("reset");
  await page.getByRole("slider", { name: "Practice price of XLM" }).fill("99");
  await page.getByRole("slider", { name: "Practice price of XLM" }).press("ArrowRight");
  await wait(1000);
  await expect(page.getByText(/Moving XLM/)).toBeHidden();

  await page.goto("/#/pay");
  await wait(800);
  mark("email-who");
  await page.getByLabel("Who to pay").pressSequentially("meera@gmail.com", { delay: 85 });
  await wait(1100);
  await tap(page.getByRole("link", { name: /Meera/ }));
  mark("email-amount");
  await wait(700);
  await type("12.5");
  await wait(900);
  await tap(page.getByRole("button", { name: "Review" }));
  mark("email-review");
  await slideToPay("email");
  const id = page.url().split("/").pop();
  await page.goto(`/#/collect/${id}`);
  await expect(page.getByText("is waiting for your email address")).toBeVisible();
  mark("collect");
  await wait(6500);
  await page.goto("/#/");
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
