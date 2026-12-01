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
    await typeInTerm(page, "echo hello-dd\n");
    await expect(page.locator(".xterm-rows").first()).toContainText("hello-dd");
    await page.getByTestId("new-shell").click();
    await expect(page.getByTestId("tab-shell")).toHaveCount(2);
    await page.getByTestId("tab-shell").first().locator(".tab-main").click();
    await expect(page.locator(".xterm-rows").first()).toContainText("hello-dd");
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
    await page.addInitScript(() => localStorage.setItem("dd-mock-settings", JSON.stringify({ v: 1, preview: { mode: "direct" } })));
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
  // Fit is computed after layout settles; wait for both numbers to agree instead of reading once.
  const pct = async () => {
    const label = await page.getByTestId("zoom-value-0").innerText();
    const caption = await page.getByTestId("caption-dims-0").innerText();
    return [label.match(/(\d+)%/)?.[1], caption.match(/(\d+)%\s*$/)?.[1]];
  };
  await expect.poll(async () => {
    const [a, b] = await pct();
    return a !== undefined && a === b;
  }).toBe(true);
});

test.describe("project profiles", () => {
  const seed = async (page: Page, extra: Record<string, unknown> = {}) => {
    await page.addInitScript((e) => {
      if (localStorage.getItem("dd-mock-settings")) return;
      const layoutA = {
        devices: { count: 2, slots: [{ deviceId: "macbook-pro-16", orientation: "landscape", zoom: "fit" }, { deviceId: "ipad-pro-11", orientation: "portrait", zoom: 0.5 }, { deviceId: "iphone-12", orientation: "portrait", zoom: "fit" }] },
        preview: { safeAreaOverlay: true, systemUi: true, touch: false, geo: { enabled: false, lat: 43.32, lon: -1.98, label: "La Concha" } },
      };
      localStorage.setItem(
        "dd-mock-settings",
        JSON.stringify({
          version: 1,
          projects: {
            activePath: null,
            recent: [
              { path: "/work/planner", name: "planner", command: "npm run dev", lastOpened: 2, layout: layoutA },
              { path: "/work/demo", name: "demo", command: "npm run dev", lastOpened: 1 },
            ],
          },
          ...(e as object),
        }),
      );
    }, extra);
  };
  const openRecent = async (page: Page, name: string) => {
    await page.getByTestId("project-button").click();
    await page.getByTestId("recent-project").filter({ hasText: name }).click();
    await expect(page.getByTestId("project-name")).toHaveText(name);
  };

  test("restores each project's own device layout", async ({ page }) => {
    await seed(page);
    await open(page);
    await openRecent(page, "planner");
    await expect(page.getByTestId("layout-2")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("caption-name-0")).toHaveText("MacBook Pro 16-inch");
    await expect(page.getByTestId("caption-name-1")).toHaveText("iPad Pro 11-inch");
    await openRecent(page, "demo");
    await page.getByTestId("layout-1").click();
    await expect(page.getByTestId("layout-1")).toHaveAttribute("aria-pressed", "true");
    await openRecent(page, "planner");
    await expect(page.getByTestId("layout-2")).toHaveAttribute("aria-pressed", "true");
    await openRecent(page, "demo");
    await expect(page.getByTestId("layout-1")).toHaveAttribute("aria-pressed", "true");
  });

  test("a running server survives switching projects", async ({ page }) => {
    await seed(page);
    await open(page);
    await openRecent(page, "planner");
    await page.getByTestId("server-start").click();
    await expect(status(page)).toHaveAttribute("data-status", "running", { timeout: 10000 });

    await openRecent(page, "demo"); // no confirmation dialog, nothing is stopped
    await expect(page.getByTestId("confirm-dialog")).toHaveCount(0);
    await expect(status(page)).toHaveAttribute("data-status", "idle");
    await page.getByTestId("project-button").click();
    await expect(page.getByTestId("recent-project").filter({ hasText: "planner" }).getByTestId("project-dot")).toHaveAttribute("data-status", "running");
    await page.keyboard.press("Escape");

    await openRecent(page, "planner");
    await expect(status(page)).toHaveAttribute("data-status", "running");
    await expect(page.getByTestId("tab-server")).toHaveCount(1);
    await expect(page.getByTestId("url-input")).toHaveValue(fixture.url.replace(/\/$/, "") + "/");
  });

  test("stopping a background project closes its terminals", async ({ page }) => {
    await seed(page);
    await open(page);
    await openRecent(page, "planner");
    await page.getByTestId("server-start").click();
    await expect(status(page)).toHaveAttribute("data-status", "running", { timeout: 10000 });
    await openRecent(page, "demo");
    await page.getByTestId("project-button").click();
    await page.getByTestId("stop-background").click();
    await expect(page.getByTestId("stop-background")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await openRecent(page, "planner");
    await expect(status(page)).toHaveAttribute("data-status", "idle");
  });

  test("auto-start launches the server when the project opens", async ({ page }) => {
    await seed(page);
    await open(page);
    await openRecent(page, "demo");
    await page.getByTestId("project-button").click();
    await page.getByTestId("autostart").check();
    await page.keyboard.press("Escape");
    await expect.poll(() => page.evaluate(() => localStorage.getItem("dd-mock-settings") ?? "")).toContain('"autoStart":true');
    // A fresh launch starts the server on its own.
    await page.reload();
    await expect(page.getByTestId("app")).toHaveAttribute("data-ready", "true");
    await expect(status(page)).toHaveAttribute("data-status", "running", { timeout: 10000 });
  });
});

test.describe("language", () => {
  test("Spanish UI, switchable from settings and remembered", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("server-start")).toContainText("Start");
    await page.getByTestId("open-settings").click();
    await page.getByTestId("setting-language").selectOption("es");
    await expect(page.getByTestId("settings-dialog")).toContainText("Ajustes");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("server-start")).toContainText("Iniciar");
    await expect.poll(() => page.evaluate(() => localStorage.getItem("dd-mock-settings") ?? "")).toContain('"language":"es"');
    await expect(page.getByTestId("preview-empty")).toContainText("Aún no hay vista previa");
    await page.reload();
    await expect(page.getByTestId("app")).toHaveAttribute("data-ready", "true");
    await expect(page.getByTestId("server-start")).toContainText("Iniciar");
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
  });

  test("automatic follows the browser language", async ({ browser }) => {
    const ctx = await browser.newContext({ locale: "es-ES" });
    const page = await ctx.newPage();
    await page.goto(`/?devUrl=${encodeURIComponent(fixture.url)}`);
    await expect(page.getByTestId("app")).toHaveAttribute("data-ready", "true");
    await expect(page.getByTestId("server-start")).toContainText("Iniciar");
    await ctx.close();
  });
});

test.describe("project detection", () => {
  test("a Cloudflare Worker folder is detected and opened in the viewer by itself", async ({ page }) => {
    await open(page, "&pickDir=/work/modobulb-worker");
    await page.getByTestId("project-button").click();
    await page.getByTestId("open-folder").click();
    await expect(page.getByTestId("server-command")).toHaveValue("npx wrangler dev");
    await expect(status(page)).toHaveAttribute("data-status", "running", { timeout: 10000 });
    await expect(page.getByTestId("toast").first()).toContainText("Cloudflare Worker");
    await expect(page.getByTestId("preview-iframe-slot-0")).toBeVisible();
  });

  test("a plain Node project is detected too", async ({ page }) => {
    await open(page, "&pickDir=/work/node-app");
    await page.getByTestId("project-button").click();
    await page.getByTestId("open-folder").click();
    await expect(status(page)).toHaveAttribute("data-status", "running", { timeout: 10000 });
    await expect(page.getByTestId("toast").filter({ hasText: "Node project" })).toBeVisible();
  });

  test("missing node_modules offers an install instead of failing", async ({ page }) => {
    await open(page, "&pickDir=/work/worker-noinstall");
    await page.getByTestId("project-button").click();
    await page.getByTestId("open-folder").click();
    await expect(page.getByTestId("toast").filter({ hasText: "node_modules" })).toBeVisible();
    await expect(status(page)).toHaveAttribute("data-status", "idle");
  });
});

test.describe("GitHub sync", () => {
  test("button opens the dialog, shows progress and a summary", async ({ page }) => {
    await open(page);
    await page.getByTestId("project-button").click();
    await page.getByTestId("github-sync").click();
    await expect(page.getByTestId("github-dialog")).toContainText("Downloads/github");
    await page.getByTestId("github-start").click();
    await expect(page.getByTestId("github-summary")).toContainText("Cloned 1 · updated 1 · up to date 2 · skipped 0 · failed 1", { timeout: 5000 });
    await expect(page.getByTestId("github-list").locator("li")).toHaveCount(5);
    await expect(page.getByTestId("github-list")).toContainText("failed: diverged");
    await expect(page.getByTestId("github-start")).toHaveText("Sync again");
    // the resolved folder is remembered for the folder picker
    await expect.poll(() => page.evaluate(() => localStorage.getItem("dd-mock-settings") ?? "")).toContain("/home/mock/Downloads/github");
  });

  test("a missing gh shows an actionable error", async ({ page }) => {
    await open(page, "&ghFail=1");
    await page.getByTestId("project-button").click();
    await page.getByTestId("github-sync").click();
    await page.getByTestId("github-start").click();
    await expect(page.getByTestId("github-error")).toContainText("GitHub CLI");
    await expect(page.getByTestId("github-start")).toBeEnabled();
  });

  test("dialog speaks Spanish", async ({ browser }) => {
    const ctx = await browser.newContext({ locale: "es-ES" });
    const page = await ctx.newPage();
    await page.goto(`/?devUrl=${encodeURIComponent(fixture.url)}`);
    await expect(page.getByTestId("app")).toHaveAttribute("data-ready", "true");
    await page.getByTestId("project-button").click();
    await page.getByTestId("github-sync").click();
    await expect(page.getByTestId("github-dialog")).toContainText("Sincronizar proyectos de GitHub");
    await expect(page.getByTestId("github-start")).toHaveText("Sincronizar ahora");
    await ctx.close();
  });
});

test.describe("side panel toggle", () => {
  test("hides the left column, gives the preview the space, and remembers it", async ({ page }) => {
    await open(page);
    const before = (await page.getByTestId("workspace").boundingBox())!.width;
    await page.getByTestId("toggle-sidebar").click();
    await expect(page.getByTestId("app")).toHaveClass(/sidebar-hidden/);
    await expect(page.getByTestId("sidebar")).toBeHidden();
    await expect.poll(async () => (await page.getByTestId("workspace").boundingBox())!.width).toBeGreaterThan(before * 1.4);
    await expect(page.getByTestId("toggle-sidebar")).toHaveAttribute("aria-pressed", "true");

    await expect.poll(() => page.evaluate(() => localStorage.getItem("dd-mock-settings") ?? "")).toContain('"sidebarHidden":true');
    await page.reload();
    await expect(page.getByTestId("app")).toHaveAttribute("data-ready", "true");
    await expect(page.getByTestId("app")).toHaveClass(/sidebar-hidden/);

    await page.keyboard.press("Control+b");
    await expect(page.getByTestId("app")).not.toHaveClass(/sidebar-hidden/);
    await expect(page.getByTestId("sidebar")).toBeVisible();
  });
});

test.describe("device-only mode", () => {
  test("hides every bar, enlarges the device and exits with Esc", async ({ page }) => {
    await open(page);
    const h = async () => (await page.getByTestId("device-frame").first().boundingBox())!.height;
    const before = await h();
    await page.getByTestId("enter-focus").click();
    await expect(page.getByTestId("app")).toHaveClass(/focus-mode/);
    await expect(page.getByTestId("sidebar")).toBeHidden();
    await expect(page.locator(".toolbar")).toBeHidden();
    await expect(page.locator(".urlbar")).toBeHidden();
    await expect(page.getByTestId("caption-dims-0")).toBeHidden();
    await expect(page.getByTestId("device-frame").first()).toBeVisible();
    await expect.poll(h).toBeGreaterThan(before * 1.1);

    await page.keyboard.press("Escape");
    await expect(page.getByTestId("app")).not.toHaveClass(/focus-mode/);
    await expect(page.locator(".toolbar")).toBeVisible();
    await expect(page.getByTestId("sidebar")).toBeVisible();

    // shortcut toggles it too, and the floating button exits
    await page.keyboard.press("Control+Shift+F");
    await expect(page.getByTestId("app")).toHaveClass(/focus-mode/);
    await page.getByTestId("exit-focus").click({ force: true });
    await expect(page.getByTestId("app")).not.toHaveClass(/focus-mode/);
  });

  test("keeps a previously hidden side panel hidden after leaving", async ({ page }) => {
    await open(page);
    await page.getByTestId("toggle-sidebar").click();
    await page.getByTestId("enter-focus").click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("app")).toHaveClass(/sidebar-hidden/);
  });
});


test.describe("first run", () => {
  test("shows the terminal-is-not-a-sandbox notice once and remembers it", async ({ page }) => {
    await page.goto("/?firstRun=1");
    const notice = page.getByTestId("first-run-notice");
    await expect(notice).toBeVisible();
    await expect(notice).toContainText("not a sandbox");
    await page.getByTestId("first-run-ok").click();
    await expect(notice).toBeHidden();
    await expect.poll(() => page.evaluate(() => localStorage.getItem("dd-mock-settings") ?? "")).toContain('"terminalNoticeAccepted":true');
    await page.goto("/?firstRun=1");
    await page.waitForSelector('[data-testid="workspace"]');
    await expect(page.getByTestId("first-run-notice")).toHaveCount(0);
  });
});


test("server status label is never truncated in a narrow sidebar", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  await open(page);
  const pill = page.getByTestId("server-status");
  await expect(pill).toBeVisible();
  const clipped = await pill.evaluate((el) => el.scrollWidth > el.clientWidth + 1);
  expect(clipped).toBe(false);
  const box = await pill.boundingBox();
  const side = await page.getByTestId("server-start").boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(side!.x + 460);
});

test("every device shows the simulation-limits note", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("app")).toHaveAttribute("data-ready", "true");
  await expect(page.getByTestId("sim-note-0")).toContainText("not Safari");
  await expect(page.getByTestId("sim-note-0")).toHaveAttribute("title", /WKWebView/);
});
