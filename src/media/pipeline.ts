/** Decoded pixels → features and thumbnail. Uses OffscreenCanvas only, so it runs both in a
 * Worker (images) and on the main thread (video frames). */
import { HASH_SIDE, brightness, lumaFromRgba, phash, sharpness } from "../core/features";

export const ANALYSIS_SIDE = 512;
export const THUMB_SIDE = 256;

export function fit(width: number, height: number, side: number): [number, number] {
  const s = Math.min(1, side / Math.max(width, height));
  return [Math.max(1, Math.round(width * s)), Math.max(1, Math.round(height * s))];
}

function ctx2d(c: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("2D canvas unavailable");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  return ctx;
}

/** Draw `src` into a canvas whose long side is at most `side`. */
export function scaled(src: CanvasImageSource & { width: number; height: number }, width: number, height: number, side: number): OffscreenCanvas {
  const [w, h] = fit(width, height, side);
  const c = new OffscreenCanvas(w, h);
  ctx2d(c).drawImage(src, 0, 0, w, h);
  return c;
}

export interface Features {
  phash: string;
  sharpness: number;
  brightness: number;
}

/** Features from the analysis canvas. The 32×32 hash image is drawn from the already-reduced
 * canvas rather than the full decode, which averages instead of aliasing. */
export function features(analysis: OffscreenCanvas): Features {
  const ctx = ctx2d(analysis);
  const gray = lumaFromRgba(ctx.getImageData(0, 0, analysis.width, analysis.height).data);
  const small = new OffscreenCanvas(HASH_SIDE, HASH_SIDE);
  ctx2d(small).drawImage(analysis, 0, 0, HASH_SIDE, HASH_SIDE);
  const g32 = lumaFromRgba(ctx2d(small).getImageData(0, 0, HASH_SIDE, HASH_SIDE).data);
  return { phash: phash(g32), sharpness: sharpness(gray, analysis.width, analysis.height), brightness: brightness(gray) };
}

export function jpeg(c: OffscreenCanvas, side: number, quality: number): Promise<Blob> {
  const out = c.width <= side && c.height <= side ? c : scaled(c, c.width, c.height, side);
  return out.convertToBlob({ type: "image/jpeg", quality });
}
