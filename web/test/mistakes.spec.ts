// What people do that a walk through the app doesn't: two tabs, double taps, bad links, lost connections.

import { expect, test, type Page } from "@playwright/test";
import { addFreighter, newShop } from "./freighter";

test.use({ viewport: { width: 390, height: 844 } });
const NETWORK = "https://soroban-testnet.stellar.org/**";

test.beforeEach(({ page }) => {
  page.on("pageerror", (error) => expect(error).toBeUndefined());
  page.on("dialog", (dialog) => dialog.accept()); // The browser asks before a page that is busy closes.
});

const slide = (page: Page) => page.getByRole("button", { name: "Slide to pay" });
test.beforeEach(({ context }) => {
  context.on("console", (message) => message.type() === "error" && console.log(`SAID ${message.text().slice(0, 700)}`));
});
const type = async (page: Page, keys: string) => {
  for (const key of keys) await page.getByRole("button", { name: key, exact: true }).click();
};
async function review(page: Page, to: string, keys: string) {
  await page.goto(`/#/pay?to=${to}`);
  await type(page, keys);
  await page.getByRole("button", { name: "Review" }).click();
  await expect(slide(page)).toBeEnabled();
}
const isPaid = (page: Page) => expect(page.getByRole("heading", { name: /^(Paid to|Ready for) / })).toBeVisible();
const start = async (page: Page) => {
  await page.goto("/");
  await expect(page.locator(".most")).toBeVisible();
};

test("two tabs keep one history, and two taps pay once", async ({ page, context }) => {
  await start(page);
  const other = await context.newPage();
  await start(other);
  await review(page, "ana@gmail.com", "3");
  await slide(page).evaluate((button: HTMLElement) => (button.click(), button.click()));
  await isPaid(page);
  await review(other, "bo@gmail.com", "4");
  await slide(other).click(); // With a mouse, one click is enough.
  await isPaid(other);
  for (const tab of [page, other]) {
    await tab.goto("/#/history");
    await expect(tab.getByText("Ana", { exact: true })).toHaveCount(1);
    await expect(tab.getByText("Bo", { exact: true })).toHaveCount(1);
  }
});

test("a payment isn't lost when the page is closed before it arrives", async ({ page }) => {
  await start(page);
  await review(page, "ana@gmail.com", "3");
  await slide(page).press("Enter");
  await page.waitForFunction(() => localStorage.getItem("pata.pending")?.includes("hash"));
  await page.waitForTimeout(800);
  await page.reload();
  await page.goto("/#/history");
  await expect(page.getByText("Ana", { exact: true })).toBeVisible();
  await expect(page.getByText("$3.00").first()).toBeVisible();
});

test("without a connection it says so, and goes on afterwards", async ({ page }) => {
  await start(page);
  await page.goto("/#/trade/BTC/up");
  await expect(page.getByText(/now$/)).toBeVisible();
  await page.route(NETWORK, (route) => route.abort());
  await type(page, "50");
  const open = page.getByRole("button", { name: "Slide to open" });
  await open.press("Enter");
  await expect(page.getByRole("alert")).toContainText("didn't answer");
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("didn't answer");
  await page.unroute(NETWORK);
  await page.getByRole("button", { name: "Try again" }).click();
  await type(page, "50");
  await open.evaluate((button: HTMLElement) => (button.click(), button.click()));
  await expect(page.getByRole("heading", { name: "Bitcoin goes up" })).toBeVisible();
  await page.goto("/#/trade");
  await expect(page.getByText("Bitcoin, up")).toHaveCount(1);
  await page.goto("/#/trade/BTC/up");
  await expect(page.getByText("$150.00", { exact: true })).toBeVisible();
});

test("wrong links and amounts lead nowhere, and say so", async ({ page }) => {
  await start(page);
  const says = async (hash: string, text: string | RegExp) => {
    await page.goto(`/#/${hash}`);
    await expect(page.locator(".screen").getByText(text).first()).toBeVisible();
  };
  await says("paid/xyz", "This payment isn't in this browser.");
  await says("traded/xyz", "This trade isn't in this browser.");
  await says("position/99", "You have no trade with this number.");
  await says("trade/DOGE", "There is nothing at this address.");
  await says("collect/abc", /missing its end/);
  await says(`collect/abc/${"a".repeat(43)}`, /nothing to collect here/);
  await says("pay?to=garbage", /Type a whole email address/);
  // An address on another chain is someone to pay, and the money arrives there through Circle.
  await page.goto("/#/pay");
  await page.getByLabel("Who to pay").fill("0x000000000000000000000000000000000000dEaD");
  await expect(page.getByText("Gets USDC on Arc, Base, Ethereum or Arbitrum")).toBeVisible();
  for (const [keys, shown, isRight] of [
    ["0.00", "$0.00", false],
    [".5", "$0.5", true],
    ["1.239", "$1.23", true],
    ["9999999", "$999999", false],
  ] as const) {
    await page.goto("/#/pay");
    await page.goto("/#/pay?to=meera@gmail.com");
    await type(page, keys);
    expect((await page.getByLabel("Amount").innerText()).replace(/\s/g, "")).toBe(shown);
    expect(await page.getByRole("button", { name: "Review" }).isEnabled()).toBe(isRight);
  }
});

test("someone who connects a wallet pays from it, and finds the practice account again afterwards", async ({ page }) => {
  const [wallet, shop] = await Promise.all([addFreighter(page), newShop()]);
  await start(page);
  await review(page, shop, "7");
  await slide(page).press("Enter");
  await isPaid(page);
  await page.goto("/#/account");
  await page.getByRole("button", { name: /Freighter/ }).click();
  await expect(page.locator(".most")).toBeVisible();
  await expect(page.getByText("$7.00")).toBeHidden(); // Another account, another history.

  // Someone else may take the same free contract at the same moment. Then nothing is paid, and the wallet is asked again.
  let again = 0;
  page.on("console", (message) => message.text().startsWith("Trying again") && again++);
  // Keeping XLM, then dollars that the app gets for free. The wallet signs each once, and pays no fee.
  const asked = wallet.asked;
  await review(page, shop, "8");
  await slide(page).press("Enter");
  await isPaid(page);
  await page.goto("/#/account");
  await expect(page.getByText(/^9,\d{3}\.\d+ XLM$/)).toBeVisible();
  expect(wallet.asked).toBe(asked + 1 + again);
  await page.getByRole("button", { name: /Disconnect/ }).click();
  await expect(page.getByText("$7.00").first()).toBeVisible();
  await expect(page.getByText("$8.00")).toBeHidden();
});
