import { expect, test } from "@playwright/test";

test("app renders with sidebar, workspace and ~35% split", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.getByTestId("app")).toHaveAttribute("data-ready", "true");
  await expect(page.getByTestId("sidebar")).toBeVisible();
  await expect(page.getByTestId("device-frame").first()).toBeVisible();
  const w = await page.getByTestId("sidebar").boundingBox();
  expect(w!.width / 1500).toBeGreaterThan(0.33);
  expect(w!.width / 1500).toBeLessThan(0.37);
  await page.screenshot({ path: "test-results/smoke.png" });
  expect(errors).toEqual([]);
});
