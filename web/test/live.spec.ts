// What only shows at the public address: links that others open, reloads, and the camera.
import { chromium, expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";

const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

test("links, reloads and the camera", async ({ browser, baseURL }) => {
  const payer = await (await browser.newContext(phone)).newPage();
  const response = await payer.goto("/");
  console.log(`LIVE ${response!.status()} ${payer.url()} ${JSON.stringify(response!.headers()["x-robots-tag"] ?? "")}`);
  await expect(payer.locator('.narrow-only', { hasText: "Stellar's test network" })).toBeVisible();
  await payer.screenshot({ path: "pictures/live-home.png" });

  // Someone pays an inbox, and its owner opens the link on another phone.
  await payer.goto("/#/pay?to=meera@gmail.com");
  for (const key of "2") await payer.getByRole("button", { name: key, exact: true }).click();
  await payer.getByRole("button", { name: "Review" }).click();
  const slide = payer.getByRole("button", { name: "Slide to pay" });
  await expect(slide).toBeEnabled();
  await slide.press("Enter");
  await expect(payer.getByRole("heading", { name: /^(Paid to|Ready for) / })).toBeVisible();
  const link = await collectLink(payer);
  const owner = await (await browser.newContext(phone)).newPage();
  await owner.goto(link);
  await expect(owner.getByText("is waiting for your email address")).toBeVisible();
  await owner.screenshot({ path: "pictures/live-collect.png" });
  await owner.reload();
  await expect(owner.getByText("is waiting for your email address")).toBeVisible();
  await payer.goto("/#/history");
  await payer.reload();
  await expect(payer.getByText("Meera", { exact: true })).toBeVisible();
  console.log("LIVE links and reloads work");

  // A phone scans the payer's code.
  await payer.goto("/#/receive");
  await payer.waitForTimeout(1500);
  await payer.screenshot({ path: "code.png" });
  execFileSync("ffmpeg", ["-v", "error", "-y", "-loop", "1", "-t", "4", "-i", "code.png", "-vf", "scale=720:-2,crop=720:1280:0:0,format=yuv420p", "-r", "10", "code.y4m"]);
  const camera = await chromium.launch({
    channel: "chrome",
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${process.cwd()}/code.y4m`],
  });
  const scanner = await (await camera.newContext({ ...phone, baseURL, permissions: ["camera"] })).newPage();
  await scanner.goto("/#/scan");
  await scanner.waitForTimeout(3000);
  await scanner.screenshot({ path: "pictures/live-scan.png" });
  await expect(scanner).toHaveURL(/#\/pay\?to=G/, { timeout: 45_000 });
  await scanner.screenshot({ path: "pictures/live-scanned.png" });
  console.log("LIVE camera works");
  await camera.close();
});

/** The link that the payer shares: it ends with the payment's secret, which only the payer's browser has. */
const collectLink = (page: import("@playwright/test").Page) =>
  page.evaluate(() => {
    const id = location.hash.split("/")[2];
    const entries: { id: string; isReceived: boolean; secret?: string }[] = JSON.parse(localStorage["pata.payments"]);
    const secret = entries.find((entry) => entry.id === id && !entry.isReceived)?.secret;
    return `${location.href.split("#")[0]}#/collect/${id}${secret ? `/${secret}` : ""}`;
  });
