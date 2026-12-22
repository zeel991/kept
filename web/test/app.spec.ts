// Goes through the app as a person would, on Stellar's test network. `npm run test:app`

import { expect, test, type Page } from "@playwright/test";

const sizes = { laptop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } };

for (const [size, viewport] of Object.entries(sizes)) {
  test(`on a ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => message.type() === "error" && console.log(message.text().slice(0, 1500)));
    const picture = async (name: string) => {
      await page.screenshot({ path: `pictures/${size}-${name}.png`, fullPage: true });
      const isTooWide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
      expect(isTooWide, `${name} scrolls sideways`).toBe(false);
    };

    await page.goto("/");
    await picture("1-opening");
    await expect(page.getByRole("heading", { name: "Pay someone" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Pay $40.00" })).toBeDisabled();
    await page.getByRole("button", { name: "Use a practice shop" }).click();
    await expect(page.getByText("They get the dollars at once.")).toBeVisible();
    await picture("2-pay-a-shop");
    await page.getByRole("button", { name: "Pay $40.00" }).click();
    await expect(page.getByRole("heading", { name: /You owe \$40/ })).toBeVisible();
    await picture("3-paid");

    await moveTo(page, "Practice price of XLM", 72);
    await expect(page.getByRole("heading", { name: "Nothing is owed" })).toBeVisible({ timeout: 150_000 });
    await picture("4-paid-off");

    await page.goto("/#/pay?to=somebody@gmail.com&amount=12.50");
    await picture("5-pay-an-inbox");
    await page.getByRole("button", { name: "Pay $12.50" }).click();
    await expect(page.getByText("It waits for them until")).toBeVisible();
    await picture("6-waiting");
    await page.getByRole("link", { name: "Open it here" }).click();
    await expect(page.getByRole("heading", { name: "$12.50 is waiting for you" })).toBeVisible();
    await picture("7-collect");

    await page.goto("/#/pay?to=@somebody&amount=5");
    await page.getByLabel("Dollars").check();
    await picture("8-pay-a-handle");
    await page.getByRole("button", { name: "Pay $5.00" }).click();
    await page.getByRole("link", { name: "Open it here" }).click();
    await expect(page.getByText("Show that the handle is yours")).toBeVisible();
    await picture("9-collect-by-handle");

    await page.getByRole("link", { name: "Payments" }).click();
    await expect(page.getByRole("listitem")).toHaveCount(3);
    await picture("10-payments");
    expect(errors).toEqual([]);
  });
}

/** Sets a slider one step away and presses an arrow key for the last step, as a keyboard would. */
async function moveTo(page: Page, name: string, value: number) {
  const slider = page.getByRole("slider", { name });
  await slider.fill(String(value + 1));
  await slider.press("ArrowLeft");
}
