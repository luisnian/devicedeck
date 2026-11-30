import { describe, expect, it } from "vitest";
import { DEVICES, devicesByFamily, getDevice, makeCustomProfile } from "../src/devices/registry";
import {
  bezelPt,
  clampZoom,
  effectiveInsets,
  fitScale,
  getPixelSize,
  getSafeArea,
  getViewport,
  layoutFrame,
  paddedOuter,
  resolveScale,
  rotateRect,
  safeAreaCssVars,
  screenshotFilename,
  stepZoom,
  toggleOrientation,
  BUTTON_PROTRUSION,
} from "../src/devices/geometry";
import { buildPreviewConfig } from "../src/lib/previewConfig";

describe("device registry", () => {
  it("contains the requested devices with unique ids", () => {
    expect(DEVICES.map((d) => d.name)).toEqual([
      "iPhone 12",
      "iPhone 18 Pro",
      "iPhone 18 Pro Max",
      "iPad mini",
      "iPad Pro 11-inch",
      "iPad Pro 13-inch",
      "MacBook Pro 16-inch",
    ]);
    expect(new Set(DEVICES.map((d) => d.id)).size).toBe(DEVICES.length);
    expect(new Set(DEVICES.map((d) => d.fileToken)).size).toBe(DEVICES.length);
  });

  it("groups devices by family", () => {
    const g = devicesByFamily();
    expect(g.iphone).toHaveLength(3);
    expect(g.ipad).toHaveLength(3);
  });

  it("falls back to the first device for unknown ids", () => {
    expect(getDevice("nope").id).toBe(DEVICES[0].id);
  });

  it("every profile has sources, a note and a provenance for each spec group", () => {
    for (const d of DEVICES) {
      expect(d.sources.length, d.id).toBeGreaterThan(0);
      expect(d.note.length, d.id).toBeGreaterThan(20);
      expect(d.display.provenance.resolution).toBe("apple");
      expect(d.display.provenance.viewport).toBe("derived");
      expect(d.safeArea.provenance).toBe("approximate");
      expect(d.frame.provenance).toBe("approximate");
    }
  });

  it("never labels approximations as verified: safe areas and frames are flagged", () => {
    for (const d of DEVICES) expect(["apple", "derived"]).not.toContain(d.frame.provenance);
  });
});

describe("device dimensions", () => {
  const expected: Record<string, [number, number, number, number, number]> = {
    // id: [cssW, cssH, pxW, pxH, dpr]
    "iphone-12": [390, 844, 1170, 2532, 3],
    "iphone-18-pro": [402, 874, 1206, 2622, 3],
    "iphone-18-pro-max": [440, 956, 1320, 2868, 3],
    "ipad-mini": [744, 1133, 1488, 2266, 2],
    "ipad-pro-11": [834, 1210, 1668, 2420, 2],
    "ipad-pro-13": [1032, 1376, 2064, 2752, 2],
  };

  it.each(Object.entries(expected))("%s matches Apple's published pixels", (id, [w, h, pw, ph, dpr]) => {
    const d = getDevice(id);
    expect(getViewport(d, "portrait")).toEqual({ width: w, height: h });
    expect(getPixelSize(d, "portrait")).toEqual({ width: pw, height: ph });
    expect(d.display.dpr).toBe(dpr);
  });

  it("physical pixels are exactly CSS pixels × DPR for every device", () => {
    for (const d of DEVICES) {
      expect(d.display.widthPt * d.display.dpr).toBe(d.display.pixelWidth);
      expect(d.display.heightPt * d.display.dpr).toBe(d.display.pixelHeight);
    }
  });

  it("derives believable bezels from the physical dimensions", () => {
    for (const d of DEVICES) {
      const b = bezelPt(d);
      expect(b, d.id).toBeGreaterThan(8);
      expect(b, d.id).toBeLessThan(70);
    }
    // iPads have visibly thicker bezels than phones.
    expect(bezelPt(getDevice("ipad-mini"))).toBeGreaterThan(bezelPt(getDevice("iphone-18-pro")));
  });
});

describe("orientation", () => {
  it("toggles", () => {
    expect(toggleOrientation("portrait")).toBe("landscape");
    expect(toggleOrientation("landscape")).toBe("portrait");
  });

  it("swaps viewport and pixel dimensions in landscape", () => {
    const d = getDevice("iphone-12");
    expect(getViewport(d, "landscape")).toEqual({ width: 844, height: 390 });
    expect(getPixelSize(d, "landscape")).toEqual({ width: 2532, height: 1170 });
  });

  it("rotates rectangles with the device", () => {
    const outer = { width: 100, height: 200 };
    // top-centre strip → left-centre strip when turning counter-clockwise
    expect(rotateRect({ x: 40, y: 0, w: 20, h: 10 }, outer, "ccw")).toEqual({ x: 0, y: 40, w: 10, h: 20 });
    // clockwise puts it on the right
    expect(rotateRect({ x: 40, y: 0, w: 20, h: 10 }, outer, "cw")).toEqual({ x: 190, y: 40, w: 10, h: 20 });
  });

  it("keeps the screen inside the chassis in both orientations", () => {
    for (const d of DEVICES) {
      for (const o of ["portrait", "landscape"] as const) {
        const l = layoutFrame(d, o);
        expect(l.screen.x + l.screen.w + l.bezel).toBeCloseTo(l.outer.width, 5);
        expect(l.screen.y + l.screen.h + l.bezel).toBeCloseTo(l.outer.height, 5);
        expect(l.screen.w).toBe(l.viewport.width);
        expect(l.screen.h).toBe(l.viewport.height);
      }
    }
  });

  it("moves the Dynamic Island to the left edge in landscape", () => {
    const d = getDevice("iphone-18-pro");
    const p = layoutFrame(d, "portrait").cutout!;
    const l = layoutFrame(d, "landscape").cutout!;
    // portrait: centred at the top, wide
    expect(p.rect.w).toBeGreaterThan(p.rect.h);
    expect(p.rect.x + p.rect.w / 2).toBeCloseTo(layoutFrame(d, "portrait").outer.width / 2, 5);
    // landscape: hugging the left edge, tall
    expect(l.rect.h).toBeGreaterThan(l.rect.w);
    expect(l.rect.x).toBeLessThan(layoutFrame(d, "landscape").bezel + 20);
    expect(l.rect.y + l.rect.h / 2).toBeCloseTo(layoutFrame(d, "landscape").outer.height / 2, 5);
  });

  it("uses a notch on iPhone 12 and an island on Pro devices; iPads have neither", () => {
    expect(layoutFrame(getDevice("iphone-12"), "portrait").cutout?.kind).toBe("notch");
    expect(layoutFrame(getDevice("iphone-18-pro-max"), "portrait").cutout?.kind).toBe("island");
    expect(layoutFrame(getDevice("ipad-mini"), "portrait").cutout).toBeNull();
    expect(layoutFrame(getDevice("ipad-mini"), "portrait").camera).not.toBeNull();
  });

  it("hides the iPhone status bar in landscape but keeps it on iPad", () => {
    expect(layoutFrame(getDevice("iphone-12"), "landscape").statusBar).toBeNull();
    expect(layoutFrame(getDevice("ipad-mini"), "landscape").statusBar).not.toBeNull();
  });

  it("keeps the home indicator at the bottom of the screen in landscape", () => {
    const l = layoutFrame(getDevice("iphone-12"), "landscape");
    expect(l.homeIndicator!.y + l.homeIndicator!.h).toBeLessThan(l.viewport.height);
    expect(l.homeIndicator!.y).toBeGreaterThan(l.viewport.height - 30);
  });

  it("places buttons outside the chassis on the correct sides", () => {
    const d = getDevice("iphone-12");
    const p = layoutFrame(d, "portrait");
    const leftBtns = p.buttons.filter((b) => b.rect.x < 0);
    const rightBtns = p.buttons.filter((b) => b.rect.x >= p.outer.width - 1);
    expect(leftBtns).toHaveLength(3);
    expect(rightBtns).toHaveLength(1);
    const l = layoutFrame(d, "landscape");
    // After turning counter-clockwise the left-side buttons are on the bottom edge.
    expect(l.buttons.filter((b) => b.rect.y >= l.outer.height - 1)).toHaveLength(3);
    expect(l.buttons.filter((b) => b.rect.y < 0)).toHaveLength(1);
  });

  it("reserves space for protruding buttons", () => {
    const l = layoutFrame(getDevice("iphone-12"), "portrait");
    expect(paddedOuter(l).width).toBeGreaterThan(l.outer.width);
  });
});

describe("safe areas", () => {
  it("returns per-orientation insets", () => {
    const d = getDevice("iphone-12");
    expect(getSafeArea(d, "portrait")).toEqual({ top: 47, right: 0, bottom: 34, left: 0 });
    expect(getSafeArea(d, "landscape")).toEqual({ top: 0, right: 47, bottom: 21, left: 47 });
  });

  it("returns copies, not the registry's own objects", () => {
    const d = getDevice("iphone-12");
    getSafeArea(d, "portrait").top = 999;
    expect(d.safeArea.portrait.top).toBe(47);
  });

  it("Dynamic Island devices need more top clearance than the notch", () => {
    expect(getSafeArea(getDevice("iphone-18-pro"), "portrait").top).toBeGreaterThan(getSafeArea(getDevice("iphone-12"), "portrait").top);
  });

  it("insets are only reported when the page uses viewport-fit=cover", () => {
    const insets = getSafeArea(getDevice("iphone-12"), "portrait");
    expect(effectiveInsets(insets, false)).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
    expect(effectiveInsets(insets, true)).toEqual(insets);
  });

  it("emits CSS variables in px", () => {
    expect(safeAreaCssVars({ top: 47, right: 0, bottom: 34, left: 0 })).toEqual({
      "--pdi-sai-top": "47px",
      "--pdi-sai-right": "0px",
      "--pdi-sai-bottom": "34px",
      "--pdi-sai-left": "0px",
    });
  });

  it("safe-area rectangles sit inside the viewport", () => {
    const l = layoutFrame(getDevice("iphone-18-pro"), "portrait");
    expect(l.safeAreaRects.top).toEqual({ x: 0, y: 0, w: 402, h: 62 });
    expect(l.safeAreaRects.bottom).toEqual({ x: 0, y: 874 - 34, w: 402, h: 34 });
  });
});

describe("zoom", () => {
  it("fits the chassis into the available area without exceeding the cap", () => {
    expect(fitScale({ width: 400, height: 900 }, { width: 800, height: 600 }, 0)).toBeCloseTo(600 / 900, 5);
    expect(fitScale({ width: 100, height: 100 }, { width: 5000, height: 5000 }, 0)).toBe(1.5);
    expect(fitScale({ width: 400, height: 900 }, { width: 0, height: 0 })).toBe(0.5);
  });

  it("resolves fit vs fixed zoom and clamps custom zoom", () => {
    expect(resolveScale("fit", 0.63)).toBe(0.63);
    expect(resolveScale(0.75, 0.63)).toBe(0.75);
    expect(resolveScale(10, 0.63)).toBe(2);
    expect(clampZoom(0.01)).toBe(0.25);
  });

  it("steps by 5%", () => {
    expect(stepZoom(1, 1)).toBe(1.05);
    expect(stepZoom(0.25, -1)).toBe(0.25);
  });
});

describe("screenshot file names", () => {
  it("includes project, device and timestamp", () => {
    const name = screenshotFilename("PDI", getDevice("iphone-12"), new Date(2026, 10, 30, 9, 16, 12));
    expect(name).toBe("PDI_iPhone12_2026-11-30_091612.png");
  });

  it("sanitises awkward project names and supports a suffix", () => {
    const name = screenshotFilename("my app/v2 ✨", getDevice("ipad-mini"), new Date(2026, 0, 2, 3, 4, 5), "_landscape");
    expect(name).toBe("my_app_v2_iPadMini_landscape_2026-01-02_030405.png");
    expect(screenshotFilename("", getDevice("ipad-mini"), new Date(2026, 0, 2)).startsWith("Preview_")).toBe(true);
  });
});

describe("custom / concept profiles", () => {
  it("are always flagged as concept, never verified", () => {
    const c = makeCustomProfile({ width: 393, height: 852, dpr: 3 });
    expect(c.status).toBe("concept");
    expect(c.display.provenance).toEqual({ resolution: "user", viewport: "user" });
    expect(c.sources).toEqual([]);
    expect(c.note).toMatch(/not an Apple specification/);
    expect(getViewport(c, "portrait")).toEqual({ width: 393, height: 852 });
    expect(getPixelSize(c, "portrait")).toEqual({ width: 1179, height: 2556 });
  });

  it("clamps absurd values and still produces a valid layout", () => {
    const c = makeCustomProfile({ width: 5, height: 99999, dpr: 99 });
    expect(c.display.widthPt).toBe(200);
    expect(c.display.heightPt).toBe(3000);
    expect(c.display.dpr).toBe(4);
    const l = layoutFrame(c, "landscape");
    expect(l.outer.width).toBeGreaterThan(l.viewport.width);
  });
});

describe("MacBook Pro 16-inch", () => {
  const d = getDevice("macbook-pro-16");
  it("uses Apple's native resolution and the default scaled viewport", () => {
    expect(d.display.pixelWidth).toBe(3456);
    expect(d.display.pixelHeight).toBe(2234);
    expect(d.display.widthPt * d.display.dpr).toBe(3456);
    expect(d.display.heightPt * d.display.dpr).toBe(2234);
    expect(d.display.provenance.viewport).toBe("derived");
  });
  it("ignores orientation: always the landscape viewport", () => {
    expect(getViewport(d, "landscape")).toEqual({ width: 1728, height: 1117 });
    expect(getViewport(d, "portrait")).toEqual({ width: 1728, height: 1117 });
  });
  it("draws a base below the lid and counts it in the padded size", () => {
    const l = layoutFrame(d, "landscape");
    expect(l.base).not.toBeNull();
    expect(paddedOuter(l).height).toBeGreaterThan(l.outer.height + 2 * BUTTON_PROTRUSION);
    expect(l.cutout?.kind).toBe("notch");
  });
  it("keyboard deck overhangs the lid on both sides and fits in the padded box", () => {
    const l = layoutFrame(d, "landscape");
    const over = d.frame.base!.overhang;
    expect(l.base!.x).toBe(-over);
    expect(l.base!.w).toBe(l.outer.width + 2 * over);
    expect(paddedOuter(l).width).toBe(l.base!.w);
  });
  it("never enables touch emulation", () => {
    expect(buildPreviewConfig(d, "portrait", true)).toMatchObject({ touch: false, maxTouchPoints: 0, platform: "MacIntel" });
  });
});
