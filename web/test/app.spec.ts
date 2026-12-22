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
      await expect(page.getByRole("heading", { name: /^Paid to/ })).toBeVisible();
      await picture(`paid-${keys}`);
    };

    await page.goto("/");
    await expect(page.getByText("You can pay up to")).toBeVisible();
    await picture("home-new");

    // A shop, from XLM that is kept.
    await page.getByRole("link", { name: "Pay", exact: true }).click();
    await picture("who");
    await page.getByRole("button", { name: /A practice shop/ }).click();
    await expect(page.getByText("Practice shop", { exact: true })).toBeVisible();
    await pay("40");
    await page.getByRole("link", { name: /kept/ }).click();
    await expect(page.getByText("since yesterday")).toBeVisible();
    await picture("payment");

    // XLM falls past the low price, so just enough of it is sold.
    if (size === "phone") await page.goto("/#/account");
    const slider = page.getByRole("slider", { name: "Practice price of XLM" });
    await slider.fill("73");
    await slider.press("ArrowLeft");
    await expect(page.getByText("came back to you")).toBeVisible({ timeout: 150_000 });
    await picture("sold");
    await page.getByRole("button", { name: /Back to the real price/ }).click();
    await expect(page.getByRole("button", { name: /Back to the real price/ })).toBeHidden();

    // An inbox, and a handle on X.
    await page.goto("/#/pay?to=meera.nair@gmail.com");
    await page.getByLabel("Note").fill("Dinner on Saturday");
    await pay("12.5");
    const inbox = page.url().split("/").pop();
    await page.goto("/#/pay?to=@devana_k");
    await page.getByRole("button", { name: /Keep my XLM/ }).click();
    await picture("source");
    await page.getByRole("button", { name: /^Dollars/ }).click();
    await pay("5");
    const handle = page.url().split("/").pop();

    await page.goto("/#/");
    await picture("home");
    await page.goto("/#/kept");
    await picture("kept");
    await page.goto("/#/history");
    await expect(page.getByText("Meera Nair", { exact: true })).toBeVisible();
    await picture("history");
    await page.getByRole("button", { name: "Waiting", exact: true }).click();
    await expect(page.getByText("Practice shop", { exact: true })).toBeHidden();
    await page.goto("/#/activity");
    await picture("activity");
    await page.goto("/#/receive");
    await picture("receive");
    await page.goto(`/#/collect/${inbox}`);
    await expect(page.getByText("is waiting for your email address")).toBeVisible();
    await picture("collect");
    await page.goto(`/#/collect/${handle}`);
    await expect(page.getByText("Show that the handle is yours")).toBeVisible();
    await picture("collect-handle");
    await page.goto("/#/scan");
    await picture("scan");
    await page.goto("/#/account");
    await picture("account");
    expect(errors).toEqual([]);
  });
}
