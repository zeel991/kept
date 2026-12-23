// Goes through the app with a wallet of one's own, with everything else as on the real network: only live
// prices, no free dollars, and fees that the person pays. `npm run test:wallet`

import { expect, test } from "@playwright/test";
import { addFreighter, newShop } from "./freighter";

const sizes = { laptop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };

for (const [size, viewport] of Object.entries(sizes)) {
  test(`with a wallet, on a ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    page.on("console", (message) => message.type() === "error" && console.log(message.text().slice(0, 1500)));
    const picture = async (name: string) => {
      await page.waitForTimeout(700);
      await page.screenshot({ path: `pictures/wallet-${size}-${name}.png` });
    };
    const press = async (keys: string) => {
      for (const key of keys) await page.getByRole("button", { name: key, exact: true }).click();
    };
    const slide = async (name: string) => {
      const button = page.getByRole("button", { name });
      await expect(button).toBeEnabled();
      await button.press("Enter");
    };
    const [wallet, shop] = await Promise.all([addFreighter(page), newShop()]);

    // Connecting. The first tries go wrong.
    await page.goto("/");
    await expect(page.getByText("stay in your own wallet")).toBeVisible();
    await picture("welcome");
    const freighter = page.getByRole("button", { name: /Freighter/ });
    wallet.network = "Public Global Stellar Network ; September 2015";
    await freighter.click();
    await expect(page.getByRole("alert")).toContainText("Switch it to Test Net");
    wallet.network = "Test SDF Network ; September 2015";
    wallet.says = "no";
    await freighter.click();
    await expect(page.getByRole("alert")).toContainText("Your wallet didn't sign it");
    wallet.says = "yes";
    await freighter.click();
    await expect(page.locator(".most")).toBeVisible();
    await picture("home");
    for (const name of ["Try another price", "A practice shop"]) await expect(page.getByText(name)).toBeHidden();

    // Selling XLM is where the first dollars come from.
    await page.goto("/#/trade/XLM/sell");
    await press("60");
    await expect(page.getByText("Aquarius", { exact: true })).toBeVisible();
    await picture("sell");
    await slide("Slide to sell");
    await expect(page.getByRole("heading", { name: /^Sold/ })).toBeVisible();
    await page.getByRole("link", { name: "Done" }).click();

    // Paying while keeping the XLM. Saying no in the wallet pays nothing.
    await page.goto(`/#/pay?to=${shop}&from=keep`);
    await press("40");
    await page.getByRole("button", { name: "Review" }).click();
    await expect(page.getByText(/^At most .* XLM$/)).toBeVisible();
    await picture("review");
    wallet.says = "no";
    await slide("Slide to pay");
    await expect(page.getByRole("alert")).toContainText("Your wallet didn't sign it");
    wallet.says = "yes";
    const before = wallet.asked;
    await slide("Slide to pay");
    await expect(page.getByRole("heading", { name: /^(Paid to|Ready for) / })).toBeVisible();
    expect(wallet.asked).toBe(before + 1);
    await picture("paid");
    await page.reload(); // The account and its history are still there.
    await page.goto("/#/history");
    await page.getByRole("link", { name: /\$40\.00/ }).click();

    // Paying it off by selling just enough.
    await page.getByRole("button", { name: "Pay it off" }).click();
    await picture("pay-off");
    await page.getByRole("button", { name: /By selling \d/ }).click();
    await expect(page.getByText(/XLM sold/)).toBeVisible();
    await picture("paid-off");

    // Paying with dollars, but not with more than there are.
    await page.goto(`/#/pay?to=${shop}&from=dollars`);
    await press("90");
    await expect(page.getByText(/^You have \$/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Review" })).toBeDisabled();
    await page.getByRole("button", { name: /delete/i }).click();
    await page.getByRole("button", { name: "Review" }).click();
    await slide("Slide to pay");
    await expect(page.getByRole("heading", { name: /^(Paid to|Ready for) / })).toBeVisible();

    await page.goto("/#/account");
    await picture("account");
    await page.getByRole("button", { name: /Disconnect/ }).click();
    await expect(page.getByText("stay in your own wallet")).toBeVisible();
  });
}
