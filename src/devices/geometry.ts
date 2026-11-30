import type { DeviceProfile, FrameLayout, Insets, Orientation, Rect, Size, Zoom } from "./types";

export const ZOOM_PRESETS = [0.5, 0.75, 1, 1.25] as const;
export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 2;
/** Space reserved around the chassis for protruding side buttons. */
export const BUTTON_PROTRUSION = 4;

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

export function toggleOrientation(o: Orientation): Orientation {
  return o === "portrait" ? "landscape" : "portrait";
}

/** Laptops ignore the requested orientation. */
export function effectiveOrientation(p: DeviceProfile, o: Orientation): Orientation {
  return p.fixedOrientation ? "portrait" : o;
}

/** Logical CSS viewport for an orientation (what `window.innerWidth/innerHeight` reports). */
export function getViewport(p: DeviceProfile, o: Orientation): Size {
  o = effectiveOrientation(p, o);
  const { widthPt: w, heightPt: h } = p.display;
  return o === "portrait" ? { width: w, height: h } : { width: h, height: w };
}

/** Physical pixel size for an orientation. */
export function getPixelSize(p: DeviceProfile, o: Orientation): Size {
  o = effectiveOrientation(p, o);
  const { pixelWidth: w, pixelHeight: h } = p.display;
  return o === "portrait" ? { width: w, height: h } : { width: h, height: w };
}

export function getSafeArea(p: DeviceProfile, o: Orientation): Insets {
  return { ...p.safeArea[effectiveOrientation(p, o)] };
}

/**
 * Safe-area insets as the page will see them. Real iOS Safari only reports
 * non-zero `env(safe-area-inset-*)` when the page opts in with
 * `viewport-fit=cover`.
 */
export function effectiveInsets(insets: Insets, viewportFitCover: boolean): Insets {
  return viewportFitCover ? { ...insets } : { top: 0, right: 0, bottom: 0, left: 0 };
}

export function safeAreaCssVars(insets: Insets): Record<string, string> {
  return {
    "--pdi-sai-top": `${insets.top}px`,
    "--pdi-sai-right": `${insets.right}px`,
    "--pdi-sai-bottom": `${insets.bottom}px`,
    "--pdi-sai-left": `${insets.left}px`,
  };
}

export function screenSizeMm(p: DeviceProfile): { w: number; h: number } {
  const diag = p.physical.screenDiagonalIn * 25.4;
  const d = Math.hypot(p.display.pixelWidth, p.display.pixelHeight);
  return { w: (diag * p.display.pixelWidth) / d, h: (diag * p.display.pixelHeight) / d };
}

/** Bezel thickness in CSS points, derived from the physical body and screen sizes. */
export function bezelPt(p: DeviceProfile): number {
  if (p.frame.bezel !== undefined) return p.frame.bezel;
  const s = screenSizeMm(p);
  const ptPerMm = p.display.widthPt / s.w;
  return round(Math.max(6, ((p.physical.widthMm - s.w) / 2) * ptPerMm), 1);
}

export function rotateRect(r: Rect, outer: Size, dir: "ccw" | "cw"): Rect {
  const W = outer.width;
  const H = outer.height;
  return dir === "ccw" ? { x: r.y, y: W - r.x - r.w, w: r.h, h: r.w } : { x: H - r.y - r.h, y: r.x, w: r.h, h: r.w };
}

/** Compute every box of the device chassis for an orientation. */
export function layoutFrame(p: DeviceProfile, o: Orientation): FrameLayout {
  o = effectiveOrientation(p, o);
  const f = p.frame;
  const bezel = bezelPt(p);
  const vpPortrait: Size = { width: p.display.widthPt, height: p.display.heightPt };
  const outerPortrait: Size = { width: vpPortrait.width + bezel * 2, height: vpPortrait.height + bezel * 2 };
  const rot = (r: Rect) => (o === "portrait" ? r : rotateRect(r, outerPortrait, f.landscapeRotation));

  const vp = getViewport(p, o);
  const outer: Size = o === "portrait" ? outerPortrait : { width: outerPortrait.height, height: outerPortrait.width };
  const screen: Rect = { x: bezel, y: bezel, w: vp.width, h: vp.height };

  // Hardware pieces are laid out in portrait, then rotated with the device.
  let cutout: FrameLayout["cutout"] = null;
  if (f.cutout) {
    const c = f.cutout;
    const rect = rot({ x: bezel + (vpPortrait.width - c.width) / 2, y: bezel + c.top, w: c.width, h: c.height });
    cutout = { kind: c.kind, rect, radius: c.radius };
  }

  let camera: FrameLayout["camera"] = null;
  if (f.camera) {
    const d = f.camera.diameter;
    const mid = (n: number) => (n - d) / 2;
    const bz = bezel / 2;
    const portraitRect: Rect =
      f.camera.edge === "top"
        ? { x: mid(outerPortrait.width), y: bz - d / 2, w: d, h: d }
        : f.camera.edge === "right"
          ? { x: outerPortrait.width - bz - d / 2, y: mid(outerPortrait.height), w: d, h: d }
          : { x: bz - d / 2, y: mid(outerPortrait.height), w: d, h: d };
    camera = { rect: rot(portraitRect) };
  }

  const T = BUTTON_PROTRUSION - 1; // visible thickness outside the chassis
  const buttons = f.buttons.map((b) => {
    let r: Rect;
    if (b.side === "left") r = { x: -T, y: b.offset, w: T + 1, h: b.length };
    else if (b.side === "right") r = { x: outerPortrait.width - 1, y: b.offset, w: T + 1, h: b.length };
    else r = { x: b.offset, y: -T, w: b.length, h: T + 1 };
    return { kind: b.kind, rect: rot(r) };
  });

  const base: Rect | null = f.base ? { x: -f.base.overhang, y: outer.height - 1, w: outer.width + f.base.overhang * 2, h: f.base.height } : null;

  const insets = getSafeArea(p, o);
  const safeAreaRects = {
    top: { x: 0, y: 0, w: vp.width, h: insets.top },
    bottom: { x: 0, y: vp.height - insets.bottom, w: vp.width, h: insets.bottom },
    left: { x: 0, y: 0, w: insets.left, h: vp.height },
    right: { x: vp.width - insets.right, y: 0, w: insets.right, h: vp.height },
  };

  const hi = f.homeIndicator;
  const homeIndicator: Rect | null = hi
    ? { x: (vp.width - hi.width) / 2, y: vp.height - hi.bottom - hi.height, w: hi.width, h: hi.height }
    : null;

  // iPhones hide the status bar in landscape; iPads keep it.
  const showStatusBar = f.statusBarHeight > 0 && !(p.family === "iphone" && o === "landscape");
  const statusBar: Rect | null = showStatusBar ? { x: 0, y: 0, w: vp.width, h: f.statusBarHeight } : null;

  return {
    orientation: o,
    outer,
    screen,
    viewport: vp,
    bezel,
    rim: p.family === "iphone" ? 3 : 2,
    screenRadius: f.screenRadius,
    bodyRadius: f.bodyRadius ?? f.screenRadius + bezel,
    cutout,
    camera,
    base,
    buttons,
    homeIndicator,
    statusBar,
    safeArea: insets,
    safeAreaRects,
  };
}

/** Box the chassis occupies including protruding buttons. */
export function paddedOuter(layout: FrameLayout): Size {
  const baseH = layout.base ? layout.base.h - 1 : 0;
  const side = Math.max(BUTTON_PROTRUSION, layout.base ? -layout.base.x : 0);
  return { width: layout.outer.width + side * 2, height: layout.outer.height + baseH + BUTTON_PROTRUSION * 2 };
}

export function fitScale(box: Size, available: Size, padding = 32, max = 1.5): number {
  if (available.width <= 0 || available.height <= 0) return 0.5;
  const s = Math.min((available.width - padding) / box.width, (available.height - padding) / box.height);
  return Math.max(0.1, Math.min(max, Number.isFinite(s) ? s : 0.5));
}

export function clampZoom(z: number): number {
  return round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z)), 2);
}

export function resolveScale(zoom: Zoom, fit: number): number {
  return zoom === "fit" ? fit : clampZoom(zoom);
}

export function stepZoom(current: number, dir: 1 | -1): number {
  return clampZoom(current + dir * 0.05);
}

export function zoomLabel(zoom: Zoom, scale: number): string {
  return zoom === "fit" ? `Fit · ${Math.round(scale * 100)}%` : `${Math.round(zoom * 100)}%`;
}

export function timestamp(d: Date): { date: string; time: string } {
  const p = (n: number) => String(n).padStart(2, "0");
  return {
    date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`,
    time: `${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`,
  };
}

/** `PDI_iPhone12_2026-11-30_091612.png` */
export function screenshotFilename(project: string, device: DeviceProfile, when: Date, suffix = ""): string {
  const { date, time } = timestamp(when);
  const proj = project.replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "Preview";
  return `${proj}_${device.fileToken}${suffix}_${date}_${time}.png`;
}

export function describeDisplay(p: DeviceProfile, o: Orientation): string {
  const vp = getViewport(p, o);
  const px = getPixelSize(p, o);
  return `${vp.width}×${vp.height} pt · ${px.width}×${px.height} px @${p.display.dpr}x`;
}
