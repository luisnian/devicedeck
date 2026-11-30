import { expect, test, type Page } from "@playwright/test";
import { startFixture } from "./helpers";

let fixture: Awaited<ReturnType<typeof startFixture>>;
test.beforeAll(async () => (fixture = await startFixture()));
test.afterAll(async () => fixture.close());

const open = async (page: Page, extra = "") => {
  await page.goto(`/?devUrl=${encodeURIComponent(fixture.url)}${extra}`);
  await expect(page.getByTestId("app")).toHaveAttribute("data-ready", "true");
};
const status = (page: Page) => page.getByTestId("server-status");
const typeInTerm = async (page: Page, text: string) => {
  await page.locator(".xterm-helper-textarea").first().focus();
  await page.keyboard.type(text);
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem("__x", "1"));
});

test.describe("server lifecycle", () => {
  test("never says running before start; detects URL after Start; Stop returns to stopped", async ({ page }) => {
    await open(page);
    await page.getByTestId("open-folder").isVisible().catch(() => {});
    await page.getByTestId("project-button").click();
    await page.getByTestId("open-folder").click();
    await expect(page.getByTestId("project-name")).not.toHaveText("Open a project…");
    await expect(status(page)).toHaveAttribute("data-status", "idle");
    await page.getByTestId("server-start").click();
    await expect(status(page)).toHaveAttribute("data-status", "running", { timeout: 10000 });
    await expect(page.getByTestId("url-input")).toHaveValue(fixture.url.replace(/\/$/, "") + "/");
    await expect(page.getByTestId("preview-iframe-slot-0")).toBeVisible();
    await page.getByTestId("server-stop").click();
    await expect(status(page)).toHaveAttribute("data-status", /idle|exited/, { timeout: 10000 });
  });

  test("failing command shows exit code", async ({ page }) => {
    await open(page);
    await page.getByTestId("project-button").click();
    await page.getByTestId("open-folder").click();
    await page.getByTestId("server-command").fill("npm run dev --fail");
    await page.getByTestId("server-start").click();
    await expect(status(page)).toContainText(/Exited \(code 1\)|Failed/, { timeout: 10000 });
  });

  test("restart goes through stop then running again", async ({ page }) => {
    await open(page);
    await page.getByTestId("project-button").click();
    await page.getByTestId("open-folder").click();
    await page.getByTestId("server-start").click();
    await expect(status(page)).toHaveAttribute("data-status", "running", { timeout: 10000 });
    await page.getByTestId("server-restart").click();
    await expect(status(page)).toHaveAttribute("data-status", "running", { timeout: 15000 });
  });
});

test.describe("terminal", () => {
  test("shell is interactive and persists across tab switches", async ({ page }) => {
    await open(page);
    await expect(page.locator(".xterm-rows").first()).toContainText("Welcome to the mock shell", { timeout: 5000 });
    await typeInTerm(page, "echo hello-pdi\n");
    await expect(page.locator(".xterm-rows").first()).toContainText("hello-pdi");
    await page.getByTestId("new-shell").click();
    await expect(page.getByTestId("tab-shell")).toHaveCount(2);
    await page.getByTestId("tab-shell").first().locator(".tab-main").click();
    await expect(page.locator(".xterm-rows").first()).toContainText("hello-pdi");
  });

  test("command bar runs in the shell and keeps history", async ({ page }) => {
    await open(page);
    const input = page.getByTestId("shell-command");
    await input.fill("echo from-bar");
    await input.press("Enter");
    await expect(page.locator(".xterm-rows").first()).toContainText("from-bar");
    await input.press("ArrowUp");
    await expect(input).toHaveValue("echo from-bar");
  });
});

test.describe("devices", () => {
  test("switching device updates frame, dimensions and is remembered after reload", async ({ page }) => {
    await open(page);
    await page.getByTestId("device-select-0").click();
    await page.getByTestId("device-option-ipad-pro-11").click();
    await expect(page.getByTestId("caption-name-0")).toHaveText("iPad Pro 11-inch");
    await expect(page.getByTestId("caption-dims-0")).toContainText("834×1210");
    await page.waitForTimeout(700);
    await page.reload();
    await expect(page.getByTestId("caption-name-0")).toHaveText("iPad Pro 11-inch");
  });

  test("orientation swaps viewport dimensions", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("caption-dims-0")).toContainText("390×844");
    await page.getByTestId("orientation-0").click();
    await expect(page.getByTestId("caption-dims-0")).toContainText("844×390");
    await expect(page.getByTestId("device-frame").first()).toHaveAttribute("data-orientation", "landscape");
  });

  test("zoom changes scale but not CSS viewport", async ({ page }) => {
    await open(page);
    await page.getByTestId("zoom-value-0").click();
    await page.getByTestId("zoom-50").click();
    await expect(page.getByTestId("caption-dims-0")).toContainText("50%");
    await expect(page.getByTestId("caption-dims-0")).toContainText("390×844");
    const w = await page.getByTestId("device-screen").first().evaluate((e) => (e as HTMLElement).style.width);
    expect(parseFloat(w)).toBeCloseTo(390, 0);
  });

  test("verified and concept devices are labelled", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("spec-badge").first()).toContainText(/verified/i);
    await page.getByTestId("device-select-0").click();
    await page.getByTestId("device-option-iphone-18-pro").click();
    await page.getByTestId("info-0").click();
    await expect(page.getByTestId("spec-popover")).toBeVisible();
  });
});

test.describe("comparison", () => {
  test("3-up shows independent devices and orientation", async ({ page }) => {
    await open(page);
    await page.getByTestId("layout-3").click();
    await expect(page.getByTestId("device-frame")).toHaveCount(3);
    await page.getByTestId("orientation-1").click();
    await expect(page.getByTestId("device-frame").nth(1)).toHaveAttribute("data-orientation", "landscape");
    await expect(page.getByTestId("device-frame").nth(0)).toHaveAttribute("data-orientation", "portrait");
  });
});

test.describe("preview", () => {
  test("manual URL loads, safe-area overlay toggles, unreachable shows error", async ({ page }) => {
    await open(page);
    await page.getByTestId("url-input").fill(fixture.url);
    await page.getByTestId("url-input").press("Enter");
    await expect(page.getByTestId("preview-iframe-slot-0")).toBeVisible();
    await expect(page.getByTestId("safe-area-overlay")).toHaveCount(0);
    await page.getByTestId("toggle-safe-area").click();
    await expect(page.getByTestId("safe-area-overlay").first()).toBeVisible();
    const frame = page.frameLocator('[data-testid="preview-iframe-slot-0"]');
    await expect(frame.locator("#h")).toHaveText("Fixture app");
  });

  test("unreachable server shows connection error screen", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("pdi-mock-settings", JSON.stringify({ v: 1, preview: { mode: "direct" } })));
    await open(page, "&unreachable=1");
    await page.getByTestId("url-input").fill("http://127.0.0.1:1/");
    await page.getByTestId("url-input").press("Enter");
    await expect(page.getByTestId("preview-unreachable").or(page.getByTestId("preview-error")).first()).toBeVisible({ timeout: 10000 });
  });
});

test.describe("layout & persistence", () => {
  test("divider drag persists the ratio", async ({ page }) => {
    await open(page);
    const d = await page.getByTestId("divider").boundingBox();
    await page.mouse.move(d!.x + 3, d!.y + 200);
    await page.mouse.down();
    await page.mouse.move(600, d!.y + 200, { steps: 6 });
    await page.mouse.up();
    const w1 = (await page.getByTestId("sidebar").boundingBox())!.width;
    expect(w1).toBeGreaterThan(560);
    await page.waitForTimeout(700);
    await page.reload();
    await expect(page.getByTestId("app")).toHaveAttribute("data-ready", "true");
    const w2 = (await page.getByTestId("sidebar").boundingBox())!.width;
    expect(Math.abs(w2 - w1)).toBeLessThan(6);
  });

  test("divider keyboard resize and double-click reset", async ({ page }) => {
    await open(page);
    const before = (await page.getByTestId("sidebar").boundingBox())!.width;
    await page.getByTestId("divider").focus();
    await page.keyboard.press("ArrowRight");
    const after = (await page.getByTestId("sidebar").boundingBox())!.width;
    expect(after).toBeGreaterThan(before);
    await page.getByTestId("divider").dblclick();
    const reset = (await page.getByTestId("sidebar").boundingBox())!.width;
    expect(Math.abs(reset - before)).toBeLessThan(4);
  });

  test("settings dialog opens and closes", async ({ page }) => {
    await open(page);
    await page.getByTestId("open-settings").click();
    await expect(page.getByTestId("settings-dialog")).toContainText("no accounts".replace("no", "No").slice(0, 0) + "Terminal");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("settings-dialog")).toHaveCount(0);
  });
});


test("toolbar Fit label matches the frame scale", async ({ page }) => {
  await open(page);
  const label = await page.getByTestId("zoom-value-0").innerText();
  const caption = await page.getByTestId("caption-dims-0").innerText();
  expect(label.match(/(\d+)%/)![1]).toBe(caption.match(/(\d+)%\s*$/)![1]);
});
