export type Orientation = "portrait" | "landscape";
export type DeviceFamily = "iphone" | "ipad" | "mac";

/**
 * `verified`: display resolution published by Apple.
 * `concept`: user-defined or estimated; never presented as an Apple spec.
 */
export type SpecStatus = "verified" | "concept";
/** Where a group of numbers comes from. */
export type Provenance = "apple" | "derived" | "approximate" | "user";

export interface Size {
  width: number;
  height: number;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface ButtonSpec {
  kind: "mute" | "action" | "volume" | "power" | "camera-control";
  /** Edge of the device (portrait orientation) the button sits on. */
  side: "left" | "right" | "top";
  /** Distance from the top (left/right sides) or from the left (top side), in pt. */
  offset: number;
  length: number;
}

export interface CutoutSpec {
  kind: "notch" | "island";
  width: number;
  height: number;
  /** Distance from the top of the screen, in pt. */
  top: number;
  /** Corner radius (bottom corners for a notch). */
  radius: number;
}

export interface CameraSpec {
  /** Bezel edge (portrait orientation) that carries the front camera. */
  edge: "top" | "right" | "left";
  diameter: number;
}

export interface DeviceProfile {
  id: string;
  name: string;
  /** Short token used in screenshot file names. */
  fileToken: string;
  family: DeviceFamily;
  /** Laptops have a single fixed orientation; the stored layout is already landscape-shaped. */
  fixedOrientation?: boolean;
  status: SpecStatus;
  year: number;
  /** Human-readable explanation of what is verified and what is approximated. */
  note: string;
  sources: { label: string; url: string }[];
  display: {
    /** Logical CSS viewport in portrait, in CSS pixels (points). */
    widthPt: number;
    heightPt: number;
    /** Physical pixels in portrait. */
    pixelWidth: number;
    pixelHeight: number;
    dpr: number;
    provenance: { resolution: Provenance; viewport: Provenance };
  };
  physical: {
    widthMm: number;
    heightMm: number;
    depthMm: number;
    /** Diagonal of the display measured as a rectangle, in inches. */
    screenDiagonalIn: number;
  };
  safeArea: {
    portrait: Insets;
    landscape: Insets;
    provenance: Provenance;
  };
  frame: {
    screenRadius: number;
    /** Which way the device turns when going to landscape. */
    landscapeRotation: "ccw" | "cw";
    finish: { edge: string; edgeShade: string; bezel: string };
    cutout: CutoutSpec | null;
    camera: CameraSpec | null;
    buttons: ButtonSpec[];
    homeIndicator: { width: number; height: number; bottom: number } | null;
    statusBarHeight: number;
    /** Override of the bezel width in pt (otherwise derived from the physical size). */
    bezel?: number;
    /** Override of the chassis corner radius in pt. */
    bodyRadius?: number;
    /** Laptop keyboard base drawn below the lid. */
    base?: { height: number; /** How far the deck sticks out past each side of the lid. */ overhang: number };
    provenance: Provenance;
  };
  userAgent: { ua: string; platform: string; maxTouchPoints: number };
}

export interface FrameLayout {
  orientation: Orientation;
  /** Outer chassis box. Everything in `outer` coordinates unless noted. */
  outer: Size;
  /** The CSS viewport box inside the chassis. */
  screen: Rect;
  viewport: Size;
  bezel: number;
  rim: number;
  screenRadius: number;
  bodyRadius: number;
  cutout: { kind: "notch" | "island"; rect: Rect; radius: number } | null;
  camera: { rect: Rect } | null;
  /** Laptop base below the lid, in chassis coordinates. */
  base: Rect | null;
  buttons: { kind: ButtonSpec["kind"]; rect: Rect }[];
  /** Software overlays, in *screen* coordinates. */
  homeIndicator: Rect | null;
  statusBar: Rect | null;
  safeArea: Insets;
  safeAreaRects: { top: Rect; right: Rect; bottom: Rect; left: Rect };
}

export type Zoom = "fit" | number;
