import type { Size } from "./types";

/** A macOS-style window drawn on a laptop screen. Size is the *content* area (what the page sees). */
export interface DesktopWindow {
  /** Content width/height in pt. */
  w: number;
  h: number;
  /** Top-left of the window frame (title bar included), relative to the desktop area below the menu bar. */
  x: number;
  y: number;
}

/** Approximations of macOS chrome, in pt. */
export const MENU_BAR_HEIGHT = 37;
export const TITLE_BAR_HEIGHT = 28;
export const MIN_WINDOW: Size = { width: 480, height: 320 };

export type ResizeDir = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

/** Desktop area (below the menu bar) and the largest content box that fits in it. */
export function desktopArea(screen: Size): { desk: Size; maxContent: Size } {
  const desk = { width: screen.width, height: screen.height - MENU_BAR_HEIGHT };
  return { desk, maxContent: { width: desk.width, height: desk.height - TITLE_BAR_HEIGHT } };
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Keep a window inside the desktop and above its minimum size. */
export function clampWindow(win: DesktopWindow, screen: Size): DesktopWindow {
  const { desk, maxContent } = desktopArea(screen);
  const w = Math.round(clamp(win.w, MIN_WINDOW.width, maxContent.width));
  const h = Math.round(clamp(win.h, MIN_WINDOW.height, maxContent.height));
  return {
    w,
    h,
    x: Math.round(clamp(win.x, 0, desk.width - w)),
    y: Math.round(clamp(win.y, 0, desk.height - (h + TITLE_BAR_HEIGHT))),
  };
}

export function centerWindow(w: number, h: number, screen: Size): DesktopWindow {
  const { desk } = desktopArea(screen);
  return clampWindow({ w, h, x: (desk.width - w) / 2, y: (desk.height - (h + TITLE_BAR_HEIGHT)) / 2 }, screen);
}

/** Resize from an edge/corner by a pointer delta (in screen pt), keeping the opposite edge fixed. */
export function resizeWindow(start: DesktopWindow, dir: ResizeDir, dx: number, dy: number, screen: Size): DesktopWindow {
  const { desk, maxContent } = desktopArea(screen);
  let { x, y, w, h } = start;
  const right = start.x + start.w;
  const bottom = start.y + start.h + TITLE_BAR_HEIGHT;
  if (dir.includes("e")) w = clamp(start.w + dx, MIN_WINDOW.width, Math.min(maxContent.width, desk.width - start.x));
  if (dir.includes("w")) {
    w = clamp(start.w - dx, MIN_WINDOW.width, Math.min(maxContent.width, right));
    x = right - w;
  }
  if (dir.includes("s")) h = clamp(start.h + dy, MIN_WINDOW.height, Math.min(maxContent.height, desk.height - start.y - TITLE_BAR_HEIGHT));
  if (dir.includes("n")) {
    h = clamp(start.h - dy, MIN_WINDOW.height, Math.min(maxContent.height, bottom - TITLE_BAR_HEIGHT));
    y = bottom - TITLE_BAR_HEIGHT - h;
  }
  return clampWindow({ w, h, x, y }, screen);
}

export function moveWindow(start: DesktopWindow, dx: number, dy: number, screen: Size): DesktopWindow {
  return clampWindow({ ...start, x: start.x + dx, y: start.y + dy }, screen);
}

/** Common window sizes. Anything bigger than the desktop is dropped. */
export function windowPresets(screen: Size): { label: string; w: number; h: number }[] {
  const { maxContent } = desktopArea(screen);
  const all = [
    { label: "Maximized", w: maxContent.width, h: maxContent.height },
    { label: "1440 × 900", w: 1440, h: 900 },
    { label: "1280 × 800", w: 1280, h: 800 },
    { label: "1100 × 720", w: 1100, h: 720 },
    { label: "900 × 640", w: 900, h: 640 },
  ];
  return all.filter((p, i) => i === 0 || (p.w <= maxContent.width && p.h <= maxContent.height));
}
