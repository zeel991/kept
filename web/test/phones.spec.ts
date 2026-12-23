// The 8 steps of "Phone test.md", by touch, with what each step really showed. Then a check of every screen for people
// who see, hear or tap differently.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

const say = (...all: unknown[]) => console.log("SEEN", test.info().project.name, ...all);
const text = async (at: Locator) => (await at.innerText()).replace(/\s+/g, " ").trim();
const shot = async (page: Page, name: string) => {
  await page.waitForTimeout(700);
  await page.screenshot({ path: `pictures/${test.info().project.name}-${name}.png` });
};
const errors: string[] = [];
test.beforeEach(({ page }) => {
  page.on("dialog", (dialog) => dialog.accept());
  page.on("pageerror", (error) => (errors.push(error.message), say("CRASH", error.message)));
});
const type = async (page: Page, keys: string) => {
  for (const key of keys) await page.getByRole("button", { name: key, exact: true }).tap();
};
/** Slides with a finger where the browser lets a test do that, and otherwise with a pointer. */
async function slide(page: Page, name: string, halfway?: string) {
  const track = page.getByRole("button", { name });
  await expect(track).toBeEnabled();
  await track.scrollIntoViewIfNeeded();
  await page.waitForTimeout(350);
  const box = (await track.boundingBox())!;
  const [y, from, to] = [box.y + box.height / 2, box.x + 30, box.x + box.width - 12];
  const isTouch = test.info().project.name === "android";
  const cdp = isTouch ? await page.context().newCDPSession(page) : null;
  const touch = (type: string, x: number) =>
    cdp!.send("Input.dispatchTouchEvent", { type: type as "touchStart", touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  if (cdp) await touch("touchStart", from);
  else {
    await page.mouse.move(from, y);
    await page.mouse.down();
  }
  for (let i = 1; i <= 14; i++) {
    const x = from + ((to - from) * i) / 14;
    if (cdp) await touch("touchMove", x);
    else await page.mouse.move(x, y);
    await page.waitForTimeout(16);
    if (i === 8 && halfway) await page.screenshot({ path: `pictures/${test.info().project.name}-${halfway}.png` });
  }
  if (cdp) await touch("touchEnd", to);
  else await page.mouse.up();
}
const PAID = /^(Paid to|Sent to|Ready for) /;

test("the 8 steps", async ({ page }) => {
  const began = Date.now();
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Pay", exact: true })).toBeVisible();
  say("first screen after", Date.now() - began, "ms:", (await text(page.locator(".screen"))).slice(0, 260));
  await shot(page, "0-home");

  // 1. Trade.
  await page.getByRole("link", { name: "Trade", exact: true }).tap();
  await page.getByRole("link", { name: /Gold/ }).first().tap();
  await expect(page.getByText("since yesterday")).toBeVisible();
  await shot(page, "1-gold");
  await page.getByRole("link", { name: "Up", exact: true }).tap();
  await shot(page, "1-amount");
  await page.getByRole("button", { name: "$50", exact: true }).tap();
  await shot(page, "1-ready");
  await slide(page, "Slide to open", "1-sliding");
  await expect(page.getByRole("heading", { name: /goes up$/ })).toBeVisible();
  await shot(page, "1-opened");
  say("1", await text(page.locator(".finished")));

  // 2. Move the price.
  await page.getByRole("link", { name: /Watch it/ }).tap();
  await expect(page.locator(".ticker strong")).toBeVisible();
  await shot(page, "2-trade");
  const before = await text(page.locator(".ticker"));
  // Prices are real until someone opens the demo tool.
  const tool = page.locator("button:visible", { hasText: "Demo tool: try another price of Gold" });
  await tool.scrollIntoViewIfNeeded();
  await shot(page, "2-demo-tool");
  await tool.tap();
  const slider = page.getByRole("slider", { name: "Practice price of Gold" });
  await slider.scrollIntoViewIfNeeded();
  const box = (await slider.boundingBox())!;
  const at = (percent: number) => box.x + 12 + ((box.width - 24) * (percent - 40)) / 260;
  await page.mouse.move(at(100), box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(at(112), box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByText("Moving Gold ")).toBeVisible();
  await expect(page.getByText("Moving Gold ")).toBeHidden();
  await page.locator(".ticker strong").scrollIntoViewIfNeeded();
  await shot(page, "2-moved");
  say("2", before, "->", await text(page.locator(".ticker")));

  // 3. Pay from the trade.
  await page.getByRole("link", { name: "Pay from it" }).tap();
  await shot(page, "3-who");
  await page.getByRole("button", { name: /practice shop/i }).or(page.getByRole("link", { name: /Practice shop/ })).tap();
  await expect(page.locator(".source")).toBeVisible();
  await type(page, "20");
  await shot(page, "3-amount");
  await page.getByRole("button", { name: "Review" }).tap();
  await expect(page.getByRole("button", { name: "Slide to pay" })).toBeEnabled();
  await shot(page, "3-review");
  await slide(page, "Slide to pay");
  await expect(page.getByRole("heading", { name: PAID })).toBeVisible();
  await shot(page, "3-paid");
  say("3", await text(page.locator(".finished")));

  // 4. Keep the XLM.
  await page.goto("/#/pay");
  await page.getByRole("link", { name: /Practice shop/ }).tap();
  await type(page, "40");
  await page.locator(".source").tap();
  await shot(page, "4-sources");
  await page.getByRole("dialog").getByRole("button", { name: /Keep my XLM/ }).tap();
  await page.getByRole("button", { name: "Review" }).tap();
  await expect(page.getByRole("button", { name: "Slide to pay" })).toBeEnabled();
  await shot(page, "4-review");
  say("4 review", await text(page.getByRole("dialog")));
  await slide(page, "Slide to pay");
  await expect(page.getByRole("heading", { name: PAID })).toBeVisible();
  await shot(page, "4-paid");
  say("4", await text(page.locator(".finished")));

  // 5. Close the browser's page and open it again.
  await page.goto("about:blank");
  const again = Date.now();
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Pay", exact: true })).toBeVisible();
  say("5 opened again after", Date.now() - again);
  await shot(page, "5-home");
  await page.getByRole("link", { name: "History", exact: true }).tap();
  await expect(page.getByText("$20.00").first()).toBeVisible();
  await expect(page.getByText("$40.00").first()).toBeVisible();
  await shot(page, "5-history");
  say("5", (await text(page.locator(".screen"))).slice(0, 400));

  // 6. An email address, and its link.
  await page.goto("/#/pay?to=pata.test.nobody@gmail.com");
  await type(page, "5");
  await page.getByRole("button", { name: "Review" }).tap();
  await expect(page.getByRole("button", { name: "Slide to pay" })).toBeEnabled();
  await shot(page, "6-review");
  await slide(page, "Slide to pay");
  await expect(page.getByRole("heading", { name: PAID })).toBeVisible();
  await shot(page, "6-sent");
  say("6", await text(page.locator(".finished")));
  await page.goto(await collectLink(page));
  await expect(page.getByText(/is waiting/)).toBeVisible();
  await shot(page, "6-collect");
  say("6 link", await text(page.locator(".screen")));

  // 7. The camera, here without one.
  await page.goto("/#/receive");
  await shot(page, "7-receive");
  await page.goto("/#/scan");
  await page.waitForTimeout(2500);
  await shot(page, "7-scan");
  say("7 without a camera", await text(page.locator(".screen")));

  // 8. Nothing cut off.
  for (const hash of ["", "trade", "trade/XAU", "trade/XAU/up", "trade/XLM", "trade/XLM/buy", "pay", "earn", "history", "activity", "account", "receive", "collect"]) {
    await page.goto(`/#/${hash}`);
    await page.waitForTimeout(500);
    const cut = await page.locator(".screen").evaluate((screen) => {
      const area = screen.getBoundingClientRect();
      const wrong = [...screen.querySelectorAll<HTMLElement>("button,a,b,small,p,dd,dt,h1,h2")].flatMap((one) => {
        const box = one.getBoundingClientRect(), isCut = one.scrollWidth > one.clientWidth + 1 && getComputedStyle(one).overflow === "hidden";
        return box.width && !one.closest(".filters") && (box.right > area.right + 1 || box.left < area.left - 1 || isCut) ? [one.innerText.slice(0, 60)] : [];
      });
      return { sideways: screen.scrollWidth - screen.clientWidth, wrong };
    });
    if (cut.sideways > 0 || cut.wrong.length) say("8 cut off at", hash || "home", JSON.stringify(cut));
    await shot(page, `8-${hash.replaceAll("/", "-") || "home"}`);
  }
  say("crashes", errors.length);
});

test("the guide on the first screen", async ({ page }) => {
  await page.goto("/");
  const guide = page.locator(".guide");
  await expect(guide).toBeVisible();
  say("guide", await text(guide));
  const began = Date.now();
  await guide.getByRole("button", { name: /Put \$50 on gold/ }).tap();
  await shot(page, "g1-open");
  await slide(page, "Slide to open");
  await expect(page.getByRole("heading", { name: /goes up$/ })).toBeVisible();
  await shot(page, "g1-opened");
  await page.getByRole("button", { name: /^Next: move its price/ }).tap();
  await expect(page.locator(".ticker strong")).toBeVisible();
  await page.waitForTimeout(900);
  await shot(page, "g2-moved");
  await page.getByRole("button", { name: /^Next: pay a shop/ }).tap();
  await expect(page.locator(".source")).toBeVisible();
  await shot(page, "g2-pay");
  await page.getByRole("button", { name: "Review" }).tap();
  await expect(page.getByRole("button", { name: "Slide to pay" })).toBeEnabled();
  await slide(page, "Slide to pay");
  await expect(page.getByRole("heading", { name: PAID })).toBeVisible();
  await shot(page, "g2-paid");
  say("guide paid", await text(page.locator(".finished")));
  await page.getByRole("button", { name: /^Next: see the rest/ }).tap();
  await expect(page.locator(".ticker strong")).toBeVisible();
  await shot(page, "g3-trade");
  say("guide took", Date.now() - began, "ms;", await text(page.locator(".ticker")));
  await page.goto("/#/");
  await expect(guide).toBeHidden();
});

test("for everyone", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Pay", exact: true })).toBeVisible();
  const look = async (name: string) => {
    await page.waitForTimeout(700);
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"]).analyze();
    for (const { id, impact, nodes } of violations)
      say("axe", name, impact, id, nodes.length, JSON.stringify(nodes.slice(0, 3).map(({ html, any }) => [html.slice(0, 120), any[0]?.message?.slice(0, 160)])));
    const small = await page.locator(".screen").evaluate((screen) =>
      [...new Set([...screen.querySelectorAll<HTMLElement>("a,button,input,select,summary")].flatMap((one) => {
        const { width, height } = one.getBoundingClientRect();
        return width && (width < 40 || height < 40) ? [`${(one.getAttribute("aria-label") ?? one.innerText ?? one.tagName).slice(0, 24)} ${Math.round(width)}x${Math.round(height)}`] : [];
      }))]);
    if (small.length) say("small targets", name, small.join("; "));
  };
  for (const hash of ["", "trade", "trade/XAU", "trade/XAU/up", "trade/XLM", "trade/XLM/buy", "pay", "pay?to=pata.test.nobody@gmail.com", "earn", "history", "activity", "account", "receive", "collect", "scan"]) {
    await page.goto(`/#/${hash}`);
    await look(hash || "home");
  }
  await page.goto("/#/pay?to=pata.test.nobody@gmail.com");
  await type(page, "5");
  await page.locator(".source").tap();
  await look("sources sheet");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("button", { name: "Review" }).tap();
  await expect(page.getByRole("button", { name: "Slide to pay" })).toBeEnabled();
  await look("review sheet");
});

/** The link that the payer shares: it ends with the payment's secret, which only the payer's browser has. */
const collectLink = (page: import("@playwright/test").Page) =>
  page.evaluate(() => {
    const id = location.hash.split("/")[2];
    const entries: { id: string; isReceived: boolean; secret?: string }[] = JSON.parse(localStorage["pata.payments"]);
    const secret = entries.find((entry) => entry.id === id && !entry.isReceived)?.secret;
    return `${location.href.split("#")[0]}#/collect/${id}${secret ? `/${secret}` : ""}`;
  });
