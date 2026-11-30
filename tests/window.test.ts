import { describe, expect, it } from "vitest";
import {
  MENU_BAR_HEIGHT,
  MIN_WINDOW,
  TITLE_BAR_HEIGHT,
  centerWindow,
  clampWindow,
  desktopArea,
  moveWindow,
  resizeWindow,
  windowPresets,
} from "../src/devices/window";

const screen = { width: 1728, height: 1117 };

describe("desktop window geometry", () => {
  it("largest content box excludes the menu bar and title bar", () => {
    expect(desktopArea(screen).maxContent).toEqual({ width: 1728, height: 1117 - MENU_BAR_HEIGHT - TITLE_BAR_HEIGHT });
  });
  it("clamps size and position inside the desktop", () => {
    const w = clampWindow({ w: 5000, h: 10, x: -50, y: 9999 }, screen);
    expect(w.w).toBe(1728);
    expect(w.h).toBe(MIN_WINDOW.height);
    expect(w.x).toBe(0);
    expect(w.y + w.h + TITLE_BAR_HEIGHT).toBeLessThanOrEqual(1117 - MENU_BAR_HEIGHT);
  });
  it("centers a window", () => {
    const w = centerWindow(1280, 800, screen);
    expect(w.x).toBe(Math.round((1728 - 1280) / 2));
    expect(w.w).toBe(1280);
  });
  it("moves but never leaves the desktop", () => {
    const w = moveWindow({ w: 1000, h: 600, x: 100, y: 100 }, 5000, -5000, screen);
    expect(w.x).toBe(1728 - 1000);
    expect(w.y).toBe(0);
  });
  it("resizing the east edge grows width and keeps x", () => {
    const w = resizeWindow({ w: 1000, h: 600, x: 100, y: 50 }, "e", 120, 0, screen);
    expect(w).toMatchObject({ w: 1120, x: 100, h: 600 });
  });
  it("resizing the west edge keeps the right edge fixed", () => {
    const start = { w: 1000, h: 600, x: 300, y: 50 };
    const w = resizeWindow(start, "w", -100, 0, screen);
    expect(w.w).toBe(1100);
    expect(w.x + w.w).toBe(start.x + start.w);
  });
  it("resizing the north edge keeps the bottom edge fixed", () => {
    const start = { w: 1000, h: 600, x: 100, y: 200 };
    const w = resizeWindow(start, "n", 0, -80, screen);
    expect(w.h).toBe(680);
    expect(w.y + w.h).toBe(start.y + start.h);
  });
  it("never shrinks below the minimum", () => {
    const w = resizeWindow({ w: 600, h: 400, x: 100, y: 100 }, "se", -900, -900, screen);
    expect([w.w, w.h]).toEqual([MIN_WINDOW.width, MIN_WINDOW.height]);
  });
  it("presets that do not fit are dropped, maximized always present", () => {
    const p = windowPresets({ width: 1000, height: 700 });
    expect(p[0].label).toBe("Maximized");
    expect(p.every((x) => x.w <= 1000)).toBe(true);
  });
});
