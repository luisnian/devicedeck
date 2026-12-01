import { expect, test, type Page } from "@playwright/test";
import { startFixture, startProxy } from "./helpers";

let fixture: Awaited<ReturnType<typeof startFixture>>;
let proxy: Awaited<ReturnType<typeof startProxy>>;
test.beforeAll(async () => {
  fixture = await startFixture();
  proxy = await startProxy(fixture.url);
});
test.afterAll(async () => {
  proxy.close();
  await fixture.close();
});

const open = async (page: Page, extra = "") => {
  await page.goto(`/?devUrl=${encodeURIComponent(fixture.url)}&proxy=${encodeURIComponent(proxy.origin)}${extra}`);
  await expect(page.getByTestId("app")).toHaveAttribute("data-ready", "true");
  await page.getByTestId("url-input").fill(fixture.url);
  await page.getByTestId("url-input").press("Enter");
};
const info = async (page: Page, slot = 0) => {
  const f = page.frameLocator(`[data-testid="preview-iframe-slot-${slot}"]`);
  await expect(f.locator("#info")).not.toBeEmpty({ timeout: 10000 });
  return JSON.parse((await f.locator("#info").textContent())!) as { w: number; h: number; top: string; bottom: string; tp: number; ua: string; g: string | null };
};

test("iframe CSS viewport equals device viewport and does not change with zoom", async ({ page }) => {
  await open(page);
  await expect.poll(async () => (await info(page)).w).toBe(390);
  expect((await info(page)).h).toBe(844);
  await page.getByTestId("zoom-value-0").click();
  await page.getByTestId("zoom-50").click();
  const i = await info(page);
  expect([i.w, i.h]).toEqual([390, 844]);
});

test("orientation swaps the page viewport", async ({ page }) => {
  await open(page);
  await expect.poll(async () => (await info(page)).w).toBe(390);
  await page.getByTestId("orientation-0").click();
  await expect.poll(async () => (await info(page)).w).toBe(844);
  expect((await info(page)).h).toBe(390);
});

test("safe-area insets reach env() and change with orientation", async ({ page }) => {
  await open(page);
  await expect.poll(async () => (await info(page)).top).toBe("47px");
  expect((await info(page)).bottom).toBe("34px");
  await page.getByTestId("orientation-0").click();
  await expect.poll(async () => (await info(page)).top).toBe("0px");
});

test("touch emulation and device user agent", async ({ page }) => {
  await open(page);
  await expect.poll(async () => (await info(page)).tp).toBeGreaterThan(0);
  expect((await info(page)).ua).toMatch(/iPhone/);
  await page.getByTestId("device-select-0").click();
  await page.getByTestId("device-option-ipad-pro-11").click();
  await expect.poll(async () => (await info(page)).ua).toMatch(/iPad|Macintosh/);
  await expect.poll(async () => (await info(page)).w).toBe(834);
});

test("navigation state and reload through the agent", async ({ page }) => {
  await open(page);
  const f = page.frameLocator('[data-testid="preview-iframe-slot-0"]');
  await f.locator("#l2").click();
  await expect(f.locator("#h")).toHaveText("Page two");
  await expect(page.getByTestId("nav-back")).toBeEnabled();
  await page.getByTestId("nav-back").click();
  await expect(f.locator("#h")).toHaveText("Fixture app");
  await page.getByTestId("nav-reload").click();
  await expect(f.locator("#h")).toHaveText("Fixture app");
});

test("screenshot saves a PNG named after the device, one per device in comparison", async ({ page }) => {
  await open(page);
  await expect.poll(async () => (await info(page)).w).toBe(390);
  await page.getByTestId("screenshot").click();
  await expect(page.getByTestId("toast").first()).toContainText(/Saved/, { timeout: 20000 });
  const shots = await page.evaluate(() => (window as unknown as { __PDI_SHOTS__: { fileName: string; bytes: number }[] }).__PDI_SHOTS__);
  expect(shots).toHaveLength(1);
  expect(shots[0].fileName).toMatch(/iPhone12_\d{4}-\d{2}-\d{2}_\d{6}\.png$/);
  expect(shots[0].bytes).toBeGreaterThan(1000);

  await page.getByTestId("layout-2").click();
  await expect.poll(async () => (await info(page, 1)).w, { timeout: 15000 }).toBeGreaterThan(0);
  await page.getByTestId("screenshot").click();
  await expect.poll(async () => (await page.evaluate(() => (window as unknown as { __PDI_SHOTS__: unknown[] }).__PDI_SHOTS__.length)), { timeout: 20000 }).toBe(3);
});

test("the screen clips the page to the device's rounded corners (clip-path, WebKit ignores overflow+radius on iframes)", async ({ page }) => {
  await open(page);
  const clip = await page.getByTestId("device-screen").evaluate((el) => getComputedStyle(el).clipPath);
  expect(clip).toMatch(/inset\(.*round/);
  const radius = await page.getByTestId("device-screen").evaluate((el) => parseFloat(getComputedStyle(el).borderTopLeftRadius));
  expect(radius).toBeGreaterThan(20);
});

test("MacBook Pro 16: 1728×1117 viewport, macOS UA, no touch, rotation disabled", async ({ page }) => {
  await open(page);
  await page.getByTestId("device-select-0").click();
  await page.getByTestId("device-option-macbook-pro-16").click();
  await expect(page.getByTestId("caption-name-0")).toHaveText("MacBook Pro 16-inch");
  await expect(page.getByTestId("orientation-0")).toBeDisabled();
  await expect(page.getByTestId("laptop-base")).toBeVisible();
  await expect.poll(async () => (await info(page)).w).toBe(1728);
  const i = await info(page);
  expect(i.h).toBe(1117);
  expect(i.tp).toBe(0);
  expect(i.ua).toMatch(/Macintosh/);
  await page.screenshot({ path: "test-results/mac.png" });
});

test("simulated geolocation reaches navigator.geolocation and can be switched off", async ({ page }) => {
  await open(page);
  await expect.poll(async () => (await info(page)).w).toBe(390);
  await page.getByTestId("geo-button").click();
  await page.getByTestId("geo-preset-donostia").click();
  await expect.poll(async () => (await info(page)).g).toBe("43.3183,-1.9812");
  await page.getByTestId("geo-lat").fill("40.5");
  await page.getByTestId("geo-lon").fill("-3.5");
  await page.getByTestId("geo-apply").click();
  await expect.poll(async () => (await info(page)).g).toBe("40.5,-3.5");
  await page.getByTestId("geo-enabled").uncheck();
  await expect.poll(async () => (await info(page)).g).not.toBe("40.5,-3.5");
});

test("MacBook window mode: preset size reaches the page, edge drag resizes, survives reload", async ({ page }) => {
  await open(page);
  await page.getByTestId("device-select-0").click();
  await page.getByTestId("device-option-macbook-pro-16").click();
  await expect.poll(async () => (await info(page)).w).toBe(1728);
  await page.getByTestId("window-button-0").click();
  await page.getByTestId("window-preset-1280x800").click();
  await expect(page.getByTestId("mac-window")).toBeVisible();
  await expect.poll(async () => (await info(page)).w).toBe(1280);
  expect((await info(page)).h).toBe(800);
  await expect(page.getByTestId("caption-dims-0")).toContainText("Window 1280×800");

  // drag the east edge ~100 screen px to the right (scale < 1, so the page grows by more than 100pt)
  const h = await page.getByTestId("window-handle-e").boundingBox();
  await page.mouse.move(h!.x + h!.width / 2, h!.y + h!.height / 2);
  await page.mouse.down();
  await page.mouse.move(h!.x + 60, h!.y + h!.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await info(page)).w).toBeGreaterThan(1280);
  await page.waitForTimeout(500); // let the final size settle before reading it
  const w2 = (await info(page)).w;

  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.getByTestId("app")).toHaveAttribute("data-ready", "true");
  await page.getByTestId("url-input").fill(fixture.url);
  await page.getByTestId("url-input").press("Enter");
  await expect.poll(async () => (await info(page)).w).toBe(w2);
  await page.screenshot({ path: "test-results/mac-window.png" });

  await page.getByTestId("window-button-0").click();
  await page.getByTestId("window-fullscreen").click();
  await expect.poll(async () => (await info(page)).w).toBe(1728);
  await expect(page.getByTestId("mac-window")).toHaveCount(0);
});

test("responsive audit reports confirmed overflow, possible and advice levels", async ({ page }) => {
  await open(page);
  await page.getByTestId("url-input").fill(`${fixture.url}wide`);
  await page.getByTestId("url-input").press("Enter");
  await expect(page.frameLocator('[data-testid="preview-iframe-slot-0"]').locator("#w")).toBeVisible({ timeout: 10000 });
  await page.getByTestId("open-checks").click();
  await page.getByTestId("run-audit").click();
  const slot = page.getByTestId("audit-slot-0");
  await expect(slot.getByTestId("finding-overflow")).toBeVisible({ timeout: 15000 });
  await expect(slot.getByTestId("finding-overflow")).toContainText("scrolls sideways");
  await expect(slot.locator(".ck-advice", { hasText: "20×20" })).toBeVisible();
  await expect(slot.getByTestId("finding-no-viewport-meta")).toBeVisible();
});

test("responsive audit finds nothing confirmed on a well-behaved page", async ({ page }) => {
  await open(page);
  await page.getByTestId("url-input").fill(`${fixture.url}color?c=blue`);
  await page.getByTestId("url-input").press("Enter");
  await expect(page.frameLocator('[data-testid="preview-iframe-slot-0"]').locator("#box")).toBeVisible({ timeout: 10000 });
  await page.getByTestId("open-checks").click();
  await page.getByTestId("run-audit").click();
  await expect(page.getByTestId("audit-slot-0")).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId("audit-slot-0").getByTestId("finding-overflow")).toHaveCount(0);
});

test("visual regression: baseline, unchanged, then a real change with diff image", async ({ page }) => {
  await open(page);
  const go = async (u: string) => {
    await page.getByTestId("url-input").fill(u);
    await page.getByTestId("url-input").press("Enter");
    await expect(page.frameLocator('[data-testid="preview-iframe-slot-0"]').locator("#box")).toBeVisible({ timeout: 10000 });
  };
  await go(`${fixture.url}color?c=blue`);
  await page.getByTestId("open-checks").click();
  await page.getByTestId("checks-tab-visual").click();
  await page.getByTestId("set-baseline").click();
  await expect(page.getByTestId("baseline-status")).toContainText("Baseline saved", { timeout: 30000 });
  await page.getByTestId("compare-baseline").click();
  await expect(page.getByTestId("visual-same").first()).toBeVisible({ timeout: 30000 });
  await expect(page.getByTestId("visual-changed")).toHaveCount(0);
  await page.getByTestId("checks-close").click();
  await go(`${fixture.url}color?c=red`);
  await page.getByTestId("open-checks").click();
  await page.getByTestId("checks-tab-visual").click();
  await page.getByTestId("compare-baseline").click();
  await expect(page.getByTestId("visual-changed").first()).toBeVisible({ timeout: 30000 });
  await expect(page.getByTestId("diff-image").first()).toBeVisible();
});
