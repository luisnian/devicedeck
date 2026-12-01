import { describe, expect, it } from "vitest";
import { diffImages, type Pixels } from "../src/lib/imageDiff";

function img(w: number, h: number, paint: (x: number, y: number) => [number, number, number]): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = paint(x, y);
      const i = (y * w + x) * 4;
      data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
    }
  return { width: w, height: h, data };
}
const white = () => [255, 255, 255] as [number, number, number];
const lineAt = (col: number) => (x: number) => (x === col ? ([0, 0, 0] as [number, number, number]) : white());

describe("diffImages", () => {
  it("identical images have no changes", () => {
    const a = img(20, 20, white);
    const r = diffImages(a, img(20, 20, white));
    expect(r).toMatchObject({ sizeMismatch: false, changed: 0, ratio: 0 });
  });

  it("counts a real change", () => {
    const a = img(20, 20, white);
    const b = img(20, 20, (x, y) => (x < 5 && y < 5 ? [0, 0, 255] : white()));
    const r = diffImages(a, b);
    expect(r.changed).toBe(25);
    expect(r.ratio).toBeCloseTo(25 / 400);
    expect(r.diff[3]).toBe(255);
    expect([r.diff[0], r.diff[1], r.diff[2]]).toEqual([255, 40, 60]);
  });

  it("tolerates a one-pixel shift of an edge but not three pixels", () => {
    const a = img(30, 10, lineAt(10));
    expect(diffImages(a, img(30, 10, lineAt(11))).changed).toBe(0);
    expect(diffImages(a, img(30, 10, lineAt(13))).changed).toBeGreaterThan(0);
  });

  it("ignores tiny colour noise but flags clearly different colours", () => {
    const a = img(10, 10, () => [200, 200, 200]);
    expect(diffImages(a, img(10, 10, () => [202, 201, 200])).changed).toBe(0);
    expect(diffImages(a, img(10, 10, () => [120, 200, 200])).changed).toBe(100);
  });

  it("reports a size mismatch instead of comparing", () => {
    const r = diffImages(img(10, 10, white), img(10, 12, white));
    expect(r.sizeMismatch).toBe(true);
    expect(r.diff.length).toBe(0);
  });
});
