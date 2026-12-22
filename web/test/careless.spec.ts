// What people do that a walk through the app doesn't: mistakes, bad lines, small screens.
import { expect, test, type Page } from "@playwright/test";
import { writeFileSync } from "node:fs";

const RPC = "https://soroban-testnet.stellar.org/**";
test.use({ viewport: { width: 390, height: 844 } });
const errors: string[] = [];
test.beforeEach(({ page }, { title }) => {
  page.on("dialog", (dialog) => dialog.accept());
  page.on("pageerror", (error) => {
    errors.push(error.message);
    console.log(`CRASH in "${title}": ${error.stack?.slice(0, 600)}`);
  });
});
const shot = (page: Page, name: string) => page.screenshot({ path: `pictures/careless-${name}.png` });
const type = async (page: Page, keys: string) => {
  for (const key of keys) await page.getByRole("button", { name: key, exact: true }).click();
};
const start = async (page: Page, hash = "") => {
  await page.goto(`/${hash}`);
  if (!hash) await expect(page.getByText("You can pay up to")).toBeVisible();
};
const say = (...all: unknown[]) => console.log("SEEN", ...all);
const amount = (page: Page) => page.getByLabel("Amount").innerText();

test.skip("silly amounts and people", async ({ page }) => {
  await start(page);
  for (const text of ["asdf", "foo@", "@", "@a b", "G123", "hello@nowhere.invalid", "👻@gmail.com", "a".repeat(300) + "@gmail.com", "<b>x</b>@gmail.com", "Meera@Gmail.com ", "@this_handle_is_far_too_long", "@ana_01"]) {
    await page.goto("/#/pay");
    await page.getByLabel("Who to pay").fill(text);
    await page.waitForTimeout(150);
    const lines = (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 140);
    say("who", JSON.stringify(text.slice(0, 40)), "->", lines);
  }
  await page.goto("/#/pay?to=hello@nowhere.invalid");
  await type(page, "5");
  await page.getByRole("button", { name: "Review" }).click();
  await page.waitForTimeout(9000);
  await shot(page, "provider");
  say("provider", (await page.getByRole("alert").allInnerTexts()).join("|"));
  const own = await page.evaluate(() => localStorage.getItem("pata.account"));
  say("has key", !!own);
  await page.goto("/#/pay?to=meera@gmail.com");
  await page.reload();
  for (const keys of ["0", "00", "0.", ".5", "0.00", "9999999", "1.234", "..1"]) {
    await page.goto("/#/pay");
    await page.goto("/#/pay?to=meera@gmail.com");
    await expect(page.getByRole("button", { name: "Review" })).toBeVisible();
    await type(page, keys);
    say("typed", keys, "->", (await amount(page)).replace(/\s/g, ""), "review on:", await page.getByRole("button", { name: "Review" }).isEnabled(), "|", (await page.locator(".source").innerText()).replace(/\s+/g, " "));
  }
  await page.keyboard.type("12abc.5x");
  await shot(page, "amount");
  // Trades.
  await page.goto("/#/trade/BTC/up");
  await type(page, "5");
  await shot(page, "trade-broke");
  say("broke", (await page.locator(".gets").innerText()), await page.getByRole("button", { name: "Slide to open" }).isEnabled());
  await page.getByRole("button", { name: /500 of test dollars/ }).dblclick();
  await expect(page.getByRole("button", { name: "$50" })).toBeVisible();
  say("after a double tap on the gift", await page.locator(".source").innerText());
  for (const keys of ["0", ".5", "251", "100000"]) {
    await page.goto("/#/trade/BTC");
    await page.goto("/#/trade/BTC/up");
    await type(page, keys);
    say("trade", keys, "->", await page.locator(".gets").innerText(), await page.getByRole("button", { name: "Slide to open" }).isEnabled());
  }
});

test.skip("wrong addresses in the bar", async ({ page }) => {
  await start(page);
  for (const hash of ["nope", "paid/xyz", "payment/999999", "traded/zzz", "position/99", "position/abc", "trade/DOGE", "trade/btc", "trade/BTC/sideways", "collect/abc", "collect/99999999", "pay?to=garbage", "pay?to=meera@gmail.com&from=trade-9", "pay?to=meera@gmail.com&amount=abc"]) {
    await page.goto(`/#/${hash}`);
    await page.waitForTimeout(1500);
    say(hash, "->", (await page.locator(".screen").innerText()).replace(/\s+/g, " ").slice(0, 160));
  }
});

test.skip("a slow connection, and none", async ({ page }) => {
  await page.route(RPC, async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    await route.continue();
  });
  const from = Date.now();
  await page.goto("/");
  await page.waitForTimeout(1500);
  await shot(page, "opening");
  await expect(page.getByText("You can pay up to")).toBeVisible();
  say("first screen on a slow line after", Date.now() - from);
  await page.unroute(RPC);
  await page.route(RPC, (route) => route.abort());
  await page.goto("/#/trade/BTC/up");
  await page.getByRole("button", { name: /500 of test dollars/ }).click();
  await page.waitForTimeout(6000);
  await shot(page, "offline-gift");
  say("offline", (await page.getByRole("alert").allInnerTexts()).join("|"));
  await page.reload();
  await page.waitForTimeout(6000);
  await shot(page, "offline-start");
  say("offline start", (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 200));
  await page.unroute(RPC);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("button", { name: /500 of test dollars/ })).toBeVisible();
});

test.skip("leaving while it pays", async ({ page }) => {
  await start(page);
  await page.goto("/#/pay");
  await page.getByRole("button", { name: /A practice shop/ }).dblclick();
  await expect(page.getByText("Practice shop", { exact: true })).toBeVisible();
  const review = async (keys: string) => {
    await type(page, keys);
    await page.getByRole("button", { name: "Review" }).click();
    await expect(page.getByRole("button", { name: "Slide to pay" })).toBeEnabled();
  };
  await review("10");
  const here = page.url();
  // Two presses at once must pay once.
  await page.getByRole("button", { name: "Slide to pay" }).evaluate((slide: HTMLElement) => (slide.click(), slide.click()));
  await expect(page.getByRole("heading", { name: /^Paid to/ })).toBeVisible();
  await page.goBack();
  await page.waitForTimeout(800);
  await shot(page, "back-after-paying");
  say("back after paying", await amount(page).catch(() => "no amount"), page.url().split("#")[1].slice(0, 20));
  const count = () => page.evaluate(() => JSON.parse(localStorage.getItem("pata.payments")!).length);
  say("payments after two presses", await count());
  // Going back while it is under way.
  await page.goto(here);
  await review("11");
  await page.getByRole("button", { name: "Slide to pay" }).press("Enter");
  await page.waitForTimeout(400);
  await page.goBack();
  await page.waitForTimeout(15_000);
  say("went back while paying", page.url().split("#")[1].slice(0, 20), await count());
  // Reloading while it is under way.
  await page.goto(here);
  await page.reload();
  await review("12");
  const before = await count();
  await page.getByRole("button", { name: "Slide to pay" }).press("Enter");
  await page.waitForTimeout(2500);
  await page.reload();
  await page.goto("/#/");
  await expect(page.getByText("You can pay up to")).toBeVisible();
  await page.waitForTimeout(15_000);
  await shot(page, "reloaded");
  say("reloaded while paying: was", before, "is", await count());
});

test.skip("two tabs", async ({ page, context }) => {
  await start(page);
  const other = await context.newPage();
  await other.goto("/");
  await expect(other.getByText("You can pay up to")).toBeVisible();
  const send = async (on: Page, to: string) => {
    await on.goto(`/#/pay?to=${to}`);
    await type(on, "3");
    await on.getByRole("button", { name: "Review" }).click();
    await expect(on.getByRole("button", { name: "Slide to pay" })).toBeEnabled();
    await on.getByRole("button", { name: "Slide to pay" }).press("Enter");
    await expect(on.getByRole("heading", { name: /^Paid to/ })).toBeVisible();
  };
  await send(page, "ana@gmail.com");
  await send(other, "bo@gmail.com");
  say("paid from two tabs, remembered", await page.evaluate(() => JSON.parse(localStorage.getItem("pata.payments")!).map((e: any) => e.person)));
});

test.skip("prices that are gone", async ({ page }) => {
  await start(page);
  await page.clock.install({ time: Date.now() + 3 * 3_600_000 });
  await page.reload();
  await page.clock.resume();
  for (const hash of ["", "trade", "trade/BTC", "trade/BTC/up", "trade/XLM"]) {
    await page.goto(`/#/${hash}`);
    await page.waitForTimeout(2500);
    await shot(page, `stale-${hash.replaceAll("/", "-") || "home"}`);
    say("three hours on", hash, "->", (await page.locator(".screen").innerText()).replace(/\s+/g, " ").slice(0, 200));
  }
});

for (const [name, width, height] of [] as [string, number, number][] || [["tiny", 320, 568]] as const) {
  test(`fits a ${name} screen`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await start(page);
    for (const hash of ["", "trade", "trade/BTC", "trade/BTC/up", "trade/XLM", "trade/XLM/buy", "pay", "pay?to=meera@gmail.com", "earn", "history", "account", "receive", "collect", "activity"]) {
      await page.goto(`/#/${hash}`);
      await page.waitForTimeout(900);
      const { wide, cut } = await page.locator(".screen").evaluate((screen) => ({
        wide: screen.scrollWidth - screen.clientWidth,
        cut: [...screen.querySelectorAll("button,a")].filter((one) => {
          const box = one.getBoundingClientRect(), area = screen.getBoundingClientRect();
          return box.width && (box.right > area.right + 1 || box.left < area.left - 1);
        }).map((one) => one.textContent),
      }));
      if (wide > 0 || cut.length) say(name, hash, "sideways", wide, "cut", cut);
      await shot(page, `${name}-${hash.replace(/[/?=@.]/g, "-") || "home"}`);
    }
    if (width < 400) {
      await page.goto("/#/pay?to=meera@gmail.com");
      await type(page, "12.5");
      await page.getByRole("button", { name: "Review" }).click();
      await expect(page.getByRole("button", { name: "Slide to pay" })).toBeEnabled();
      await shot(page, `${name}-review`);
    }
  });
}

test("how it moves", async ({ page }) => {
  await start(page);
  await page.waitForTimeout(800);
  const film = async (name: string, act: () => Promise<unknown>) => {
    const cdp = await page.context().newCDPSession(page);
    let count = 0;
    cdp.on("Page.screencastFrame", ({ data, sessionId }) => {
      if (count < 14) writeFileSync(`pictures/move-${name}-${String(count).padStart(2, "0")}.jpg`, Buffer.from(data, "base64"));
      count++;
      cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
    });
    await cdp.send("Page.startScreencast", { format: "jpeg", quality: 60, everyNthFrame: 1 });
    await act();
    await page.waitForTimeout(700);
    await cdp.send("Page.stopScreencast");
    say("frames", name, count);
  };
  await film("tab", () => page.getByRole("link", { name: "Trade", exact: true }).click());
  await page.locator(".screen").evaluate((screen) => screen.scrollTo(0, 500));
  await page.waitForTimeout(300);
  await film("market", () => page.getByRole("link", { name: /Gold/ }).click());
  await film("back", () => page.getByRole("link", { name: "Back" }).click());
  say("back at", await page.locator(".screen").evaluate((screen) => screen.scrollTop));
  await page.goto("/#/pay?to=meera@gmail.com");
  await type(page, "4");
  await film("sheet", () => page.getByRole("button", { name: "Review" }).click());
  await film("leave", () => page.mouse.click(195, 20));
});

for (const half of [["BTC", "ETH", "SOL", "XRP", "ADA", "LINK", "AVAX", "DOT", "UNI", "ATOM"], ["XAU", "EUR", "GBP", "CHF", "CAD", "BRL", "MXN", "THB", "ARS"]]) {
  test(`a trade in ${half.join(" ")}`, async ({ page }) => {
    await start(page);
    await page.goto("/#/trade/BTC/up");
    await page.getByRole("button", { name: /500 of test dollars/ }).click();
    await expect(page.getByRole("button", { name: "$50" })).toBeVisible();
    for (const [index, symbol] of half.entries()) {
      const side = index % 2 ? "up" : "down";
      await page.goto(`/#/trade/${symbol}/${side}`);
      await type(page, "12");
      const open = page.getByRole("button", { name: "Slide to open" });
      if (!(await open.isEnabled())) say(symbol, "not ready at once", await page.locator(".gets").innerText(), await page.getByLabel("Amount").innerText());
      await expect(open).toBeEnabled();
      await open.focus();
      const focus = await page.evaluate(() => document.activeElement?.textContent);
      if (focus !== "Slide to open") say(symbol, "focus went to", focus);
      await open.press("Enter");
      await expect(page.getByRole("heading", { name: /goes (up|down)$/ })).toBeVisible();
      await page.getByRole("link", { name: "Watch it" }).click();
      const worth = await page.locator(".ticker strong").innerText();
      await page.getByRole("button", { name: "Close it" }).click();
      await page.getByRole("button", { name: "Slide to close" }).press("Enter");
      await expect(page.getByRole("heading", { name: "Back in your account" })).toBeVisible();
      say(symbol, side, "worth", worth, "back", await page.locator(".finished h1").innerText());
    }
  });
}
