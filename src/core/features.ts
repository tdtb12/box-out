/** Cheap local signals: look-alike hashes, focus, exposure, screenshot hints. All work on
 * luma arrays so they run unchanged in Node tests and in a Worker. */

export const HASH_SIDE = 32;
const LOW = 8;

const COS = (() => {
  const t = new Float64Array(LOW * HASH_SIDE);
  for (let k = 0; k < LOW; k++)
    for (let n = 0; n < HASH_SIDE; n++) t[k * HASH_SIDE + n] = Math.cos((Math.PI * k * (2 * n + 1)) / (2 * HASH_SIDE));
  return t;
})();

/**
 * Perceptual hash of a 32×32 luma image, computed the way Python's `imagehash.phash` does
 * (DCT-II, top-left 8×8, above-median bits, MSB first) so hashes stay comparable with the
 * same thresholds. Returns 16 hex chars.
 */
export function phash(gray32: ArrayLike<number>): string {
  if (gray32.length !== HASH_SIDE * HASH_SIDE) throw new Error("phash needs a 32×32 luma image");
  const cols = new Float64Array(LOW * HASH_SIDE); // DCT along axis 0, first 8 rows
  for (let k = 0; k < LOW; k++)
    for (let x = 0; x < HASH_SIDE; x++) {
      let s = 0;
      for (let y = 0; y < HASH_SIDE; y++) s += gray32[y * HASH_SIDE + x] * COS[k * HASH_SIDE + y];
      cols[k * HASH_SIDE + x] = s;
    }
  const low = new Float64Array(LOW * LOW);
  for (let r = 0; r < LOW; r++)
    for (let k = 0; k < LOW; k++) {
      let s = 0;
      for (let x = 0; x < HASH_SIDE; x++) s += cols[r * HASH_SIDE + x] * COS[k * HASH_SIDE + x];
      low[r * LOW + k] = s;
    }
  const sorted = [...low].sort((a, b) => a - b);
  const median = (sorted[31] + sorted[32]) / 2;
  let hex = "";
  for (let i = 0; i < 64; i += 4) {
    let nibble = 0;
    for (let b = 0; b < 4; b++) nibble = (nibble << 1) | (low[i + b] > median ? 1 : 0);
    hex += nibble.toString(16);
  }
  return hex;
}

function popcount32(v: number): number {
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

export type HashWords = [number, number];

export function hashWords(hex: string): HashWords {
  return [parseInt(hex.slice(0, 8), 16) >>> 0, parseInt(hex.slice(8, 16), 16) >>> 0];
}

export function hammingWords(a: HashWords, b: HashWords): number {
  return popcount32((a[0] ^ b[0]) >>> 0) + popcount32((a[1] ^ b[1]) >>> 0);
}

export function hamming(a: string, b: string): number {
  return hammingWords(hashWords(a), hashWords(b));
}

/** Variance of the 4-neighbour Laplacian. Scale-dependent, so only comparable between
 * images analysed at the same size (the 512px analysis image). */
export function sharpness(gray: ArrayLike<number>, width: number, height: number): number {
  if (width < 3 || height < 3) return 0;
  let sum = 0;
  let sumSq = 0;
  const n = (width - 2) * (height - 2);
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const i = row + x;
      const lap = gray[i - width] + gray[i + width] + gray[i - 1] + gray[i + 1] - 4 * gray[i];
      sum += lap;
      sumSq += lap * lap;
    }
  }
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

export function brightness(gray: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < gray.length; i++) s += gray[i];
  return gray.length ? s / gray.length : 0;
}

/** ITU-R BT.601 luma, as PIL's convert("L") computes it. */
export function lumaFromRgba(rgba: ArrayLike<number>): Float32Array {
  const out = new Float32Array(rgba.length / 4);
  for (let i = 0, j = 0; j < out.length; i += 4, j++) out[j] = (rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114) / 1000;
  return out;
}

const SCREENSHOT_NAME =
  /screenshot|screen[ _-]?shot|screen[ _-]?recording|螢幕截圖|螢幕快照|截圖|截屏|屏幕截图|スクリーンショット|스크린샷/i;
// Phones are ~19.5:9 and up; camera sensors top out near 16:9.
const SCREEN_ASPECT = 1.95;

export type ScreenshotSignal = "name" | "png-no-camera" | "screen-aspect";

export function screenshotSignals(
  name: string,
  ext: string,
  width: number,
  height: number,
  hasCameraExif: boolean,
): ScreenshotSignal[] {
  const signals: ScreenshotSignal[] = [];
  if (SCREENSHOT_NAME.test(name)) signals.push("name");
  if (!hasCameraExif) {
    if (ext.toLowerCase() === ".png") signals.push("png-no-camera");
    const long = Math.max(width, height);
    const short = Math.max(1, Math.min(width, height));
    if (long / short >= SCREEN_ASPECT) signals.push("screen-aspect");
  }
  return signals;
}

/** A name match alone is enough; the format hints only count together, because plenty of
 * camera-less PNGs (exports, edits) are real photos. */
export function isScreenshot(signals: ScreenshotSignal[]): boolean {
  return signals.includes("name") || (signals.includes("png-no-camera") && signals.includes("screen-aspect"));
}
