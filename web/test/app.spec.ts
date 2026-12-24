// Goes through the app as a person would, on Stellar's test network. `npm run test:app`

import { expect, test } from "@playwright/test";

const sizes = { laptop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };

for (const [size, viewport] of Object.entries(sizes)) {
  test(`on a ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const errors: string[] = [];
    page.on("pageerror", (error) => {
      errors.push(error.message);
      console.log(error.stack);
    });
    page.on("console", (message) => message.type() === "error" && console.log(message.text().slice(0, 1500)));
    const picture = async (name: string) => {
      await page.waitForTimeout(700); // Lets the movement end.
      await page.screenshot({ path: `pictures/${size}-${name}.png` });
      const isTooWide = await page.locator(".screen").evaluate((screen) => screen.scrollWidth > screen.clientWidth);
      expect(isTooWide, `${name} scrolls sideways`).toBe(false);
    };
    const pay = async (keys: string) => {
      for (const key of keys) await page.getByRole("button", { name: key, exact: true }).click();
      await picture(`amount-${keys}`);
      await page.getByRole("button", { name: "Review" }).click();
      const slide = page.getByRole("button", { name: "Slide to pay" });
      await expect(slide).toBeEnabled();
      await picture(`review-${keys}`);
      await slide.press("Enter");
      await expect(page.getByRole("heading", { name: /^(Paid to|Ready for) / })).toBeVisible();
      await picture(`paid-${keys}`);
    };

    /** Opens the sheet with everything that a payment can come from. */
    const source = () => page.locator("button.source");
    const keep = async () => {
      await source().click();
      await page.getByRole("button", { name: /^Keep my XLM/ }).last().click();
    };

    // The first visit opens the shop. After that it is one of the people paid.
    const shop = () =>
      page
        .getByRole("button", { name: /A practice shop/ })
        .or(page.getByRole("link", { name: /Practice shop/ }))
        .click();

    await page.goto("/");
    await expect(page.getByText("Try it in a minute")).toBeVisible();
    await picture("home-new");

    // Buying and selling.
    const swap = async (verb: "Buy" | "Sell", keys: string, on: string) => {
      await page.getByRole("link", { name: verb, exact: true }).click();
      await expect(page.getByRole("button", { name: "$100" })).toBeVisible();
      if (verb === "Buy") await picture("buy-empty");
      for (const key of keys) await page.getByRole("button", { name: key, exact: true }).click();
      const slide = page.getByRole("button", { name: `Slide to ${verb.toLowerCase()}` });
      await expect(slide).toBeEnabled();
      // Soroswap's small test pool can drift over 12% from the live price. The app then trades in the
      // practice market and says why, which is what a person would meet too.
      const venue = page.getByText(on, { exact: true });
      await expect(
        on === "Soroswap" ? venue.or(page.getByText("too far from the live one", { exact: false })).first() : venue,
      ).toBeVisible();
      await picture(verb.toLowerCase());
      await slide.press("Enter");
      await expect(page.getByRole("heading", { name: verb === "Buy" ? /^Bought for/ : /^Sold/ })).toBeVisible();
      await picture(`${verb.toLowerCase()}-done`);
      await page.getByRole("link", { name: "Done" }).click();
    };
    const slider = page.getByRole("slider", { name: "Practice price of XLM" });
    const move = async (percent: number) => {
      // Prices are real unless someone opens the demo tool.
      const tool = page.locator("button:visible", { hasText: "Demo tool: try another price of XLM" });
      if (await tool.count()) await tool.click();
      await slider.fill(String(percent + 1));
      await slider.press("ArrowLeft");
      await expect(page.getByText(/Moving XLM/)).toBeHidden();
    };
    await page.goto("/#/trade/XLM");
    await expect(page.getByText("since yesterday")).toBeVisible();
    await picture("xlm-new");
    await swap("Buy", "20", "Soroswap");
    await move(112);
    await picture("trade-up");
    await swap("Sell", "60", "Practice market");
    await expect(page.getByText("Profit already taken")).toBeVisible();
    await page.getByRole("button", { name: /Back to the real price/ }).click();
    await expect(page.getByText(/Moving XLM/)).toBeHidden();

    // A shop, from XLM that is sold, and another one from XLM that is kept.
    await page.goto("/#/pay");
    await shop();
    await source().click();
    await picture("source-shop");
    await page.getByRole("button", { name: /^Sell just enough/ }).click();
    await pay("15");
    await expect(page.getByText("Paid with XLM that you sold")).toBeVisible();
    await expect(page.getByText("on what it cost you")).toBeVisible();
    await page.goto("/#/");
    await page.getByRole("link", { name: "Pay", exact: true }).click();
    await picture("who");
    await shop();
    await expect(page.getByText("Practice shop", { exact: true })).toBeVisible();
    await keep();
    await pay("40");
    await page.getByRole("link", { name: /set aside/ }).click();
    await expect(page.getByText("since yesterday")).toBeVisible();
    await picture("payment");

    // XLM falls past the low price, so just enough of it is sold.
    if (size === "phone") await page.goto("/#/trade/XLM");
    await move(72);
    await expect(page.getByText("came back to you")).toBeVisible({ timeout: 150_000 });
    await picture("sold");
    await page.getByRole("button", { name: /Back to the real price/ }).click();
    await expect(page.getByText(/Moving XLM/)).toBeHidden();

    // Our own market: gold up, which then pays a shop, and Bitcoin down.
    await page.goto("/#/trade");
    await expect(page.getByRole("link", { name: /Argentine peso/ })).toBeVisible();
    await picture("markets");
    await page.getByLabel("Search the markets").fill("gol");
    await page.getByRole("link", { name: /Gold/ }).click();
    await expect(page.getByText("since yesterday")).toBeVisible();
    await picture("market");
    const follow = async (side: "Up" | "Down", keys: string) => {
      await page.getByRole("link", { name: side, exact: true }).click();
      await expect(page.getByRole("button", { name: "$50" })).toBeVisible();
      for (const key of keys) await page.getByRole("button", { name: key, exact: true }).click();
      await expect(page.getByText(/becomes \$/).first()).toBeVisible();
      await picture(`open-${side.toLowerCase()}`);
      await page.getByRole("button", { name: "Slide to open" }).press("Enter");
      await expect(page.getByRole("heading", { name: /goes (up|down)$/ })).toBeVisible();
      await picture(`opened-${side.toLowerCase()}`);
      await page.getByRole("link", { name: "Watch it" }).click();
      await expect(page.getByText("Price you got in at")).toBeVisible();
    };
    const moveMarket = async (name: string, percent: number) => {
      const slider = page.getByRole("slider", { name: `Practice price of ${name}` });
      const tool = page.locator("button:visible", { hasText: `Demo tool: try another price of ${name}` });
      if (await tool.count()) await tool.click();
      await slider.fill(String(percent + 1));
      await slider.press("ArrowLeft");
      await expect(page.getByText(`Moving ${name} `)).toBeHidden();
    };
    await follow("Up", "60");
    await moveMarket("Gold", 112);
    await expect(page.getByText(/^\+\$[67]\./).first()).toBeVisible();
    await picture("position");
    await page.getByRole("link", { name: "Pay from it" }).click();
    await shop();
    await picture("source-trade");
    await pay("20");
    await expect(page.getByText("Paid out of your trade")).toBeVisible();
    await page.getByRole("link", { name: /Gold, up/ }).click();
    await page.getByRole("button", { name: "Close it" }).click();
    await expect(page.getByRole("button", { name: "Slide to close" })).toBeEnabled();
    await picture("closing");
    await page.getByRole("button", { name: "Slide to close" }).press("Enter");
    await expect(page.getByRole("heading", { name: "Back in your account" })).toBeVisible();
    await picture("closed");
    await page.goto("/#/trade/BTC");
    await follow("Down", "25");
    await page.goto("/#/trade");
    await expect(page.getByText("Your open trades")).toBeVisible();
    await picture("markets-open");

    // Dollars that earn until a shop gets them.
    await page.goto("/#/earn");
    await expect(page.getByRole("button", { name: /^Earn on/ })).toBeVisible();
    await picture("earn-empty");
    await page.getByRole("button", { name: /^Earn on/ }).click();
    await expect(page.getByText("Done. See it on Stellar")).toBeVisible();
    await picture("earn");
    await page.goto("/#/pay");
    await shop();
    await source().click();
    await page.getByRole("button", { name: /^Dollars in Earn/ }).click();
    await pay("9");

    // A loan that ends early, by selling on Soroswap.
    await page.goto("/#/pay");
    await shop();
    await keep();
    await pay("8");
    await page.getByRole("link", { name: /set aside/ }).click();
    await page.getByRole("button", { name: "Pay it off" }).click();
    // When Soroswap's test pool is too far from the live price, the app says so and dollars pay it off.
    const selling = page.getByRole("button", { name: /By selling \d/ });
    const tooFar = page.getByText(/too far from the live one right now, so it would sell too much/);
    await expect(selling.or(tooFar).first()).toBeVisible({ timeout: 30_000 });
    await picture("pay-off");
    if (await tooFar.isVisible()) {
      await page.getByRole("button", { name: /^With dollars/ }).click();
      await expect(page.getByText("Paid off", { exact: true }).first()).toBeVisible();
    } else {
      await selling.click();
      await expect(page.getByText("Paid off by selling XLM")).toBeVisible();
    }
    await picture("sold-off");

    // An inbox, and a handle on X.
    await page.goto("/#/pay?to=meera@gmail.com");
    await page.getByLabel("Note").fill("Dinner on Saturday");
    await pay("12.5");
    const inbox = page.url().split("/").pop();
    await page.goto("/#/pay?to=@devana_k");
    await source().click();
    await picture("source");
    await page.getByRole("button", { name: /^Dollars/ }).click();
    await pay("5");
    const handle = page.url().split("/").pop();

    await page.goto("/#/");
    await picture("home");
    await page.goto("/#/trade/XLM");
    await picture("xlm");
    await page.goto("/#/history");
    await expect(page.getByText("Meera", { exact: true })).toBeVisible();
    await picture("history");
    await page.getByRole("button", { name: "Waiting", exact: true }).click();
    await expect(page.getByText("Practice shop", { exact: true })).toBeHidden();
    await page.getByRole("button", { name: "Trades", exact: true }).click();
    await picture("trades");
    await page.goto("/#/activity");
    await picture("activity");
    await page.goto("/#/receive");
    await picture("receive");
    // The link that the payer shares ends with the payment's secret, which only this browser has.
    const link = (id: string | undefined) =>
      page.evaluate((id) => {
        const entries: { id: string; isReceived: boolean; secret: string }[] = JSON.parse(localStorage["pata.payments"]);
        return `/#/collect/${id}/${entries.find((entry) => entry.id === id && !entry.isReceived)!.secret}`;
      }, id);
    await page.goto(`/#/collect/${inbox}`);
    await expect(page.getByText("This link is missing its end")).toBeVisible();
    await page.goto(await link(inbox));
    await expect(page.getByText("is waiting for your email address")).toBeVisible();
    await picture("collect");
    await page.goto(await link(handle));
    await expect(page.getByText("Show that the handle is yours")).toBeVisible();
    await picture("collect-handle");
    await page.goto("/#/scan");
    await picture("scan");
    await page.goto("/#/account");
    await picture("account");
    expect(errors).toEqual([]);
  });
}
