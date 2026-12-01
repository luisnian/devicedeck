/**
 * Pixel comparison for visual regression.
 *
 * A pixel counts as changed only when its colour differs (perceptual YIQ
 * distance, as in pixelmatch) from EVERY pixel in the 3×3 neighbourhood of the
 * same position in the other image, checked in both directions. That tolerates
 * anti-aliasing noise and a one-pixel shift of an edge. It does NOT tolerate:
 * shifts of two pixels or more, different fonts or widths, animations caught
 * mid-frame, or dynamic content (dates, ads, carousels). See
 * docs/VISUAL_REGRESSION.md for the limits.
 */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface DiffOptions {
  /** 0..1, share of the maximum YIQ distance below which two colours are the same. */
  threshold?: number;
}

export interface DiffResult {
  sizeMismatch: boolean;
  width: number;
  height: number;
  /** Number of changed pixels. */
  changed: number;
  /** changed / total pixels (0 when sizes differ: nothing comparable). */
  ratio: number;
  /** RGBA image: changed pixels red over a faded copy of the baseline. Empty when sizes differ. */
  diff: Uint8ClampedArray;
}

const MAX_DELTA = 35215; // maximum possible YIQ distance (pixelmatch constant)

function blend(c: number, a: number) {
  return 255 + (c - 255) * (a / 255);
}

function delta(a: Uint8ClampedArray, i: number, b: Uint8ClampedArray, j: number): number {
  const aa = a[i + 3];
  const ba = b[j + 3];
  const r1 = blend(a[i], aa), g1 = blend(a[i + 1], aa), b1 = blend(a[i + 2], aa);
  const r2 = blend(b[j], ba), g2 = blend(b[j + 1], ba), b2 = blend(b[j + 2], ba);
  const y = (0.29889531 * (r1 - r2)) + (0.58662247 * (g1 - g2)) + (0.11448223 * (b1 - b2));
  const iq = (0.59597799 * (r1 - r2)) - (0.2741761 * (g1 - g2)) - (0.32180189 * (b1 - b2));
  const q = (0.21147017 * (r1 - r2)) - (0.52261711 * (g1 - g2)) + (0.31114694 * (b1 - b2));
  return 0.5053 * y * y + 0.299 * iq * iq + 0.1957 * q * q;
}

function unmatched(a: Pixels, b: Pixels, x: number, y: number, limit: number): boolean {
  const i = (y * a.width + x) * 4;
  if (delta(a.data, i, b.data, i) <= limit) return false;
  for (let dy = -1; dy <= 1; dy++) {
    const ny = y + dy;
    if (ny < 0 || ny >= a.height) continue;
    for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx;
      if ((dx === 0 && dy === 0) || nx < 0 || nx >= a.width) continue;
      if (delta(a.data, i, b.data, (ny * a.width + nx) * 4) <= limit) return false;
    }
  }
  return true;
}

export function diffImages(base: Pixels, current: Pixels, opts: DiffOptions = {}): DiffResult {
  if (base.width !== current.width || base.height !== current.height) {
    return { sizeMismatch: true, width: base.width, height: base.height, changed: 0, ratio: 0, diff: new Uint8ClampedArray(0) };
  }
  const { width, height } = base;
  const t = opts.threshold ?? 0.1;
  const limit = MAX_DELTA * t * t;
  const diff = new Uint8ClampedArray(width * height * 4);
  let changed = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (unmatched(base, current, x, y, limit) || unmatched(current, base, x, y, limit)) {
        changed++;
        diff[i] = 255; diff[i + 1] = 40; diff[i + 2] = 60; diff[i + 3] = 255;
      } else {
        const grey = 0.3 * base.data[i] + 0.59 * base.data[i + 1] + 0.11 * base.data[i + 2];
        const v = 255 + (grey - 255) * 0.25;
        diff[i] = v; diff[i + 1] = v; diff[i + 2] = v; diff[i + 3] = 255;
      }
    }
  }
  return { sizeMismatch: false, width, height, changed, ratio: changed / (width * height), diff };
}

/** Share of changed pixels (0.1 % by default) below which a comparison counts as unchanged. */
export const DEFAULT_TOLERANCE = 0.001;
