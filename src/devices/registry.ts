import type { DeviceProfile } from "./types";

/**
 * Device registry. Profiles are plain data: adding a device means appending an
 * entry here, with no change to any UI component.
 *
 * What "verified" means here: the display resolution (physical pixels) is
 * published in Apple's Tech Specs for that model (checked 2026-11-30). The CSS
 * viewport is derived as pixels ÷ device-pixel-ratio, which matches Apple's
 * published point sizes for earlier models of the same class. Safe-area insets,
 * bezel/corner geometry and button positions are visual approximations, flagged
 * as such in `provenance` and in the UI.
 */

const IOS_PHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1";
// iPadOS requests the desktop site by default and identifies as a Mac.
const IPADOS_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15";

const MACOS_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15";
const macSafari = { ua: MACOS_UA, platform: "MacIntel", maxTouchPoints: 0 };

const phone = { ua: IOS_PHONE_UA, platform: "iPhone", maxTouchPoints: 5 };
const tablet = { ua: IPADOS_UA, platform: "MacIntel", maxTouchPoints: 5 };

const NOTE_SHARED =
  "Display resolution is published by Apple. The CSS viewport is derived (pixels ÷ DPR). Safe-area insets and frame geometry are visual approximations.";

const proIsland = { kind: "island", width: 126, height: 37, top: 11, radius: 18.5 } as const;
const proButtons = [
  { kind: "action", side: "left", offset: 118, length: 30 },
  { kind: "volume", side: "left", offset: 172, length: 46 },
  { kind: "volume", side: "left", offset: 232, length: 46 },
  { kind: "power", side: "right", offset: 196, length: 84 },
  { kind: "camera-control", side: "right", offset: 520, length: 44 },
] as const;

export const DEVICES: readonly DeviceProfile[] = [
  {
    id: "iphone-12",
    name: "iPhone 12",
    fileToken: "iPhone12",
    family: "iphone",
    status: "verified",
    year: 2020,
    note: NOTE_SHARED,
    sources: [{ label: "Apple Tech Specs – iPhone 12", url: "https://support.apple.com/en-us/111876" }],
    display: {
      widthPt: 390,
      heightPt: 844,
      pixelWidth: 1170,
      pixelHeight: 2532,
      dpr: 3,
      provenance: { resolution: "apple", viewport: "derived" },
    },
    physical: { widthMm: 71.5, heightMm: 146.7, depthMm: 7.4, screenDiagonalIn: 6.06 },
    safeArea: {
      portrait: { top: 47, right: 0, bottom: 34, left: 0 },
      landscape: { top: 0, right: 47, bottom: 21, left: 47 },
      provenance: "approximate",
    },
    frame: {
      screenRadius: 47.33,
      landscapeRotation: "ccw",
      finish: { edge: "#8d929c", edgeShade: "#3b3e46", bezel: "#050506" },
      cutout: { kind: "notch", width: 209, height: 30, top: 0, radius: 20 },
      camera: null,
      buttons: [
        { kind: "mute", side: "left", offset: 108, length: 24 },
        { kind: "volume", side: "left", offset: 160, length: 46 },
        { kind: "volume", side: "left", offset: 220, length: 46 },
        { kind: "power", side: "right", offset: 188, length: 78 },
      ],
      homeIndicator: { width: 134, height: 5, bottom: 8 },
      statusBarHeight: 47,
      provenance: "approximate",
    },
    userAgent: phone,
  },
  {
    id: "iphone-18-pro",
    name: "iPhone 18 Pro",
    fileToken: "iPhone18Pro",
    family: "iphone",
    status: "verified",
    year: 2026,
    note: NOTE_SHARED + " Safe-area insets are carried over from the previous Pro generation.",
    sources: [{ label: "Apple – iPhone 18 Pro Technical Specifications", url: "https://www.apple.com/ie/iphone-18-pro/specs/" }],
    display: {
      widthPt: 402,
      heightPt: 874,
      pixelWidth: 1206,
      pixelHeight: 2622,
      dpr: 3,
      provenance: { resolution: "apple", viewport: "derived" },
    },
    physical: { widthMm: 71.9, heightMm: 150.0, depthMm: 8.75, screenDiagonalIn: 6.27 },
    safeArea: {
      portrait: { top: 62, right: 0, bottom: 34, left: 0 },
      landscape: { top: 0, right: 62, bottom: 21, left: 62 },
      provenance: "approximate",
    },
    frame: {
      screenRadius: 55,
      landscapeRotation: "ccw",
      finish: { edge: "#c4c7cf", edgeShade: "#6b6f79", bezel: "#050506" },
      cutout: proIsland,
      camera: null,
      buttons: [...proButtons],
      homeIndicator: { width: 139, height: 5, bottom: 8 },
      statusBarHeight: 62,
      provenance: "approximate",
    },
    userAgent: phone,
  },
  {
    id: "iphone-18-pro-max",
    name: "iPhone 18 Pro Max",
    fileToken: "iPhone18ProMax",
    family: "iphone",
    status: "verified",
    year: 2026,
    note: NOTE_SHARED + " Safe-area insets are carried over from the previous Pro Max generation.",
    sources: [
      { label: "Apple – iPhone 18 Pro Max Tech Specs", url: "https://support.apple.com/en-us/148591" },
      { label: "Apple – iPhone 18 Pro and 18 Pro Max Technical Specifications", url: "https://www.apple.com/ie/iphone-18-pro/specs/" },
    ],
    display: {
      widthPt: 440,
      heightPt: 956,
      pixelWidth: 1320,
      pixelHeight: 2868,
      dpr: 3,
      provenance: { resolution: "apple", viewport: "derived" },
    },
    physical: { widthMm: 77.6, heightMm: 163.4, depthMm: 8.75, screenDiagonalIn: 6.86 },
    safeArea: {
      portrait: { top: 62, right: 0, bottom: 34, left: 0 },
      landscape: { top: 0, right: 62, bottom: 21, left: 62 },
      provenance: "approximate",
    },
    frame: {
      screenRadius: 55,
      landscapeRotation: "ccw",
      finish: { edge: "#c4c7cf", edgeShade: "#6b6f79", bezel: "#050506" },
      cutout: proIsland,
      camera: null,
      buttons: proButtons.map((b) => ({ ...b, offset: b.offset + 10 })),
      homeIndicator: { width: 139, height: 5, bottom: 8 },
      statusBarHeight: 62,
      provenance: "approximate",
    },
    userAgent: phone,
  },
  {
    id: "ipad-mini",
    name: "iPad mini",
    fileToken: "iPadMini",
    family: "ipad",
    status: "verified",
    year: 2024,
    note: NOTE_SHARED + " 8.3-inch iPad mini (A17 Pro).",
    sources: [{ label: "Apple Tech Specs – iPad mini (A17 Pro)", url: "https://support.apple.com/121456" }],
    display: {
      widthPt: 744,
      heightPt: 1133,
      pixelWidth: 1488,
      pixelHeight: 2266,
      dpr: 2,
      provenance: { resolution: "apple", viewport: "derived" },
    },
    physical: { widthMm: 134.8, heightMm: 195.4, depthMm: 6.3, screenDiagonalIn: 8.3 },
    safeArea: {
      portrait: { top: 24, right: 0, bottom: 20, left: 0 },
      landscape: { top: 24, right: 0, bottom: 20, left: 0 },
      provenance: "approximate",
    },
    frame: {
      screenRadius: 21.5,
      landscapeRotation: "ccw",
      finish: { edge: "#b7b3d8", edgeShade: "#6d6a8c", bezel: "#060607" },
      cutout: null,
      camera: { edge: "top", diameter: 7 },
      buttons: [
        { kind: "power", side: "top", offset: 95, length: 46 },
        { kind: "volume", side: "right", offset: 64, length: 70 },
      ],
      homeIndicator: { width: 220, height: 5, bottom: 8 },
      statusBarHeight: 24,
      provenance: "approximate",
    },
    userAgent: tablet,
  },
  {
    id: "ipad-pro-11",
    name: "iPad Pro 11-inch",
    fileToken: "iPadPro11",
    family: "ipad",
    status: "verified",
    year: 2024,
    note: NOTE_SHARED + " 11-inch iPad Pro (M4 / M5, same display).",
    sources: [{ label: "Apple – iPad Pro Technical Specifications", url: "https://www.apple.com/ipad-pro/specs/" }],
    display: {
      widthPt: 834,
      heightPt: 1210,
      pixelWidth: 1668,
      pixelHeight: 2420,
      dpr: 2,
      provenance: { resolution: "apple", viewport: "derived" },
    },
    physical: { widthMm: 177.5, heightMm: 249.7, depthMm: 5.3, screenDiagonalIn: 11.1 },
    safeArea: {
      portrait: { top: 24, right: 0, bottom: 20, left: 0 },
      landscape: { top: 24, right: 0, bottom: 20, left: 0 },
      provenance: "approximate",
    },
    frame: {
      screenRadius: 18,
      landscapeRotation: "ccw",
      finish: { edge: "#2f3136", edgeShade: "#17181b", bezel: "#030304" },
      // The Pro's camera sits on the long edge, which is the top in landscape.
      cutout: null,
      camera: { edge: "right", diameter: 8 },
      buttons: [
        { kind: "power", side: "top", offset: 130, length: 56 },
        { kind: "volume", side: "right", offset: 60, length: 84 },
      ],
      homeIndicator: { width: 240, height: 5, bottom: 8 },
      statusBarHeight: 24,
      provenance: "approximate",
    },
    userAgent: tablet,
  },
  {
    id: "ipad-pro-13",
    name: "iPad Pro 13-inch",
    fileToken: "iPadPro13",
    family: "ipad",
    status: "verified",
    year: 2024,
    note: NOTE_SHARED + " 13-inch iPad Pro (M4 / M5, same display).",
    sources: [{ label: "Apple – iPad Pro Technical Specifications", url: "https://www.apple.com/ipad-pro/specs/" }],
    display: {
      widthPt: 1032,
      heightPt: 1376,
      pixelWidth: 2064,
      pixelHeight: 2752,
      dpr: 2,
      provenance: { resolution: "apple", viewport: "derived" },
    },
    physical: { widthMm: 215.5, heightMm: 281.6, depthMm: 5.1, screenDiagonalIn: 13.0 },
    safeArea: {
      portrait: { top: 24, right: 0, bottom: 20, left: 0 },
      landscape: { top: 24, right: 0, bottom: 20, left: 0 },
      provenance: "approximate",
    },
    frame: {
      screenRadius: 18,
      landscapeRotation: "ccw",
      finish: { edge: "#2f3136", edgeShade: "#17181b", bezel: "#030304" },
      cutout: null,
      camera: { edge: "right", diameter: 8 },
      buttons: [
        { kind: "power", side: "top", offset: 150, length: 60 },
        { kind: "volume", side: "right", offset: 60, length: 90 },
      ],
      homeIndicator: { width: 260, height: 5, bottom: 8 },
      statusBarHeight: 24,
      provenance: "approximate",
    },
    userAgent: tablet,
  },
  {
    id: "macbook-pro-16",
    name: "MacBook Pro 16-inch",
    fileToken: "MacBookPro16",
    family: "mac",
    fixedOrientation: true,
    status: "verified",
    year: 2024,
    note:
      "Native 3456×2234 at 254 ppi is published by Apple (16-inch MacBook Pro, M4 / M5 generations). The CSS viewport uses macOS's default scaled mode (1728×1117 @2x), which is derived and can be changed by the user in System Settings. Shown as a full-screen app: the menu bar, window title bar and Dock are not drawn, so a normal window has less room. Notch size and bezel are visual approximations.",
    sources: [
      { label: "Apple – MacBook Pro (16-inch, 2024) Tech Specs", url: "https://support.apple.com/en-gb/121554" },
      { label: "Apple – MacBook Pro (16-inch, M5 Pro or M5 Max) Tech Specs", url: "https://support.apple.com/en-bn/126319" },
    ],
    display: {
      widthPt: 1728,
      heightPt: 1117,
      pixelWidth: 3456,
      pixelHeight: 2234,
      dpr: 2,
      provenance: { resolution: "apple", viewport: "derived" },
    },
    physical: { widthMm: 355.7, heightMm: 248.1, depthMm: 16.8, screenDiagonalIn: 16.2 },
    safeArea: {
      portrait: { top: 0, right: 0, bottom: 0, left: 0 },
      landscape: { top: 0, right: 0, bottom: 0, left: 0 },
      provenance: "approximate",
    },
    frame: {
      screenRadius: 10,
      landscapeRotation: "ccw",
      finish: { edge: "#8d9096", edgeShade: "#5d6066", bezel: "#050506" },
      cutout: { kind: "notch", width: 200, height: 32, top: 0, radius: 9 },
      camera: null,
      buttons: [],
      homeIndicator: null,
      statusBarHeight: 0,
      bezel: 17,
      bodyRadius: 16,
      base: { height: 120, overhang: 84 },
      provenance: "approximate",
    },
    userAgent: macSafari,
  },
];

export const DEFAULT_DEVICE_ID = "iphone-12";

export function getDevice(id: string): DeviceProfile {
  return DEVICES.find((d) => d.id === id) ?? DEVICES[0];
}

export function devicesByFamily(): { iphone: DeviceProfile[]; ipad: DeviceProfile[]; mac: DeviceProfile[] } {
  return {
    mac: DEVICES.filter((d) => d.family === "mac") as DeviceProfile[],
    iphone: DEVICES.filter((d) => d.family === "iphone") as DeviceProfile[],
    ipad: DEVICES.filter((d) => d.family === "ipad") as DeviceProfile[],
  };
}

/**
 * Build a user-defined device. These are always `concept` profiles: the numbers
 * are whatever the user typed, never an Apple specification.
 */
export function makeCustomProfile(input: { width: number; height: number; dpr: number; name?: string }): DeviceProfile {
  const width = clampInt(input.width, 200, 3000);
  const height = clampInt(input.height, 200, 3000);
  const dpr = Math.min(4, Math.max(1, input.dpr || 1));
  const isTablet = Math.min(width, height) >= 600;
  const base = isTablet ? DEVICES.find((d) => d.id === "ipad-pro-11")! : DEVICES.find((d) => d.id === "iphone-18-pro")!;
  const ppi = isTablet ? 264 : 460;
  const diag = Math.hypot(width * dpr, height * dpr) / ppi;
  const scale = (width * dpr) / ppi / (base.display.pixelWidth / ppi);
  void scale;
  const mmPerPt = 25.4 / (ppi / dpr);
  const bezelMm = isTablet ? 9 : 3;
  return {
    ...base,
    id: "custom",
    name: input.name?.trim() || "Custom device",
    fileToken: "Custom",
    status: "concept",
    year: 0,
    note: "User-defined concept profile. These numbers are not an Apple specification.",
    sources: [],
    display: {
      widthPt: width,
      heightPt: height,
      pixelWidth: width * dpr,
      pixelHeight: height * dpr,
      dpr,
      provenance: { resolution: "user", viewport: "user" },
    },
    physical: {
      widthMm: width * mmPerPt + bezelMm * 2,
      heightMm: height * mmPerPt + bezelMm * 2,
      depthMm: 7,
      screenDiagonalIn: diag,
    },
    safeArea: { ...base.safeArea, provenance: "user" },
    frame: { ...base.frame, provenance: "approximate" },
  };
}

function clampInt(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, Math.round(Number.isFinite(n) ? n : lo)));
}
