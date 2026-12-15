import { describe, expect, it } from "vitest";
import { brightness, hamming, isScreenshot, phash, screenshotSignals, sharpness } from "../../src/core/features";

const pattern = (seed: number) =>
  Float32Array.from({ length: 1024 }, (_, i) => {
    const x = i % 32, y = Math.floor(i / 32);
    return (x * 7 + y * 13 + seed * 31 + ((x * y) % 17) * seed) % 256;
  });

describe("features", () => {
  it("matches Python imagehash.phash bit for bit", () => {
    // Reference values from imagehash 4.x on the same 32×32 arrays.
    expect([1, 2, 3].map((s) => phash(pattern(s)))).toEqual(["c39cc2953778a52d", "e8cb68c59e2f18b2", "f3c26ac096378f1a"]);
  });

  it("counts differing bits", () => {
    expect(hamming("0000000000000000", "ffffffffffffffff")).toBe(64);
    expect(hamming("c39cc2953778a52d", "c39cc2953778a52c")).toBe(1);
  });

  it("scores a flat image as unsharp and a checkerboard as sharp", () => {
    const flat = new Float32Array(100).fill(128);
    const checker = Float32Array.from({ length: 100 }, (_, i) => ((i % 10) + Math.floor(i / 10)) % 2 ? 255 : 0);
    expect(sharpness(flat, 10, 10)).toBe(0);
    expect(sharpness(checker, 10, 10)).toBeGreaterThan(1000);
    expect(brightness(flat)).toBe(128);
  });

  it("needs a name, or png + screen aspect together, to call a screenshot", () => {
    expect(isScreenshot(screenshotSignals("Screenshot_2024.jpg", ".jpg", 4000, 3000, true))).toBe(true);
    expect(isScreenshot(screenshotSignals("螢幕截圖 2024.png", ".png", 100, 100, false))).toBe(true);
    expect(isScreenshot(screenshotSignals("export.png", ".png", 1000, 800, false))).toBe(false);
    expect(isScreenshot(screenshotSignals("IMG.png", ".png", 1170, 2532, false))).toBe(true);
    expect(isScreenshot(screenshotSignals("IMG.png", ".png", 1170, 2532, true))).toBe(false);
  });
});
