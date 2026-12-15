/// <reference lib="webworker" />
/**
 * Decodes one image per message and returns features plus a thumbnail. Everything decoded is
 * released before the reply (`bitmap.close()`, canvases dropped), so a worker's footprint is
 * one image at a time. The same script runs as the HEIC worker, which the pool recycles
 * because WASM memory grows and never shrinks.
 */
import { extOf } from "../core/types";
import { readExif } from "./exif";
import { ANALYSIS_SIDE, THUMB_SIDE, features, jpeg, scaled } from "./pipeline";
import type { WorkerReply, WorkerRequest } from "./protocol";

declare const self: DedicatedWorkerGlobalScope;

const HEIC_EXTS = new Set([".heic", ".heif"]);
let nativeHeic: boolean | undefined;

type Decoded = { source: ImageBitmap; width: number; height: number };

async function decode(file: File, orientation: number, size: { width: number; height: number } | null): Promise<Decoded> {
  const isHeic = HEIC_EXTS.has(extOf(file.name));
  if (!isHeic || nativeHeic !== false) {
    try {
      // With no rotation, asking the decoder for the target size lets it skip a full-size
      // intermediate. Rotated files decode full-size: resize-before-orientation differs
      // between engines, so we would risk a squashed image.
      let bitmap: ImageBitmap;
      if (size && orientation <= 1 && Math.max(size.width, size.height) > ANALYSIS_SIDE) {
        const s = ANALYSIS_SIDE / Math.max(size.width, size.height);
        bitmap = await createImageBitmap(file, {
          resizeWidth: Math.max(1, Math.round(size.width * s)),
          resizeHeight: Math.max(1, Math.round(size.height * s)),
          resizeQuality: "high",
        });
        if (isHeic) nativeHeic = true;
        return { source: bitmap, width: size.width, height: size.height };
      }
      bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      if (isHeic) nativeHeic = true;
      return { source: bitmap, width: bitmap.width, height: bitmap.height };
    } catch (e) {
      if (!isHeic) throw e;
      nativeHeic = false;
    }
  }
  return decodeHeic(file);
}

async function decodeHeic(file: File): Promise<Decoded> {
  const { default: libheif } = await import("libheif-js/wasm-bundle");
  const decoder = new libheif.HeifDecoder();
  const images = decoder.decode(new Uint8Array(await file.arrayBuffer()));
  if (!images.length) throw new Error("HEIC has no images");
  const image = images[0];
  try {
    const width = image.get_width();
    const height = image.get_height();
    const data = new ImageData(width, height);
    await new Promise<void>((resolve, reject) =>
      image.display(data, (out: ImageData | null) => (out ? resolve() : reject(new Error("HEIC decode failed")))),
    );
    return { source: await createImageBitmap(data), width, height };
  } finally {
    for (const img of images) img.free?.();
  }
}

function heapBytes(): number {
  return (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0;
}

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const req = ev.data;
  let decoded: Decoded | undefined;
  try {
    const exif = await readExif(req.file);
    decoded = await decode(req.file, exif.orientation, req.size);
    const analysis = scaled(decoded.source, decoded.source.width, decoded.source.height, ANALYSIS_SIDE);
    decoded.source.close();
    // Every decode path reports post-orientation dimensions: the resize path only runs when
    // there is no rotation, createImageBitmap applies EXIF orientation, libheif applies irot.
    const { width, height } = decoded;
    let reply: WorkerReply;
    if (req.op === "render") {
      reply = { id: req.id, ok: true, op: "render", jpeg: await jpeg(analysis, req.side, 0.8), heapBytes: heapBytes() };
    } else {
      const f = features(analysis);
      reply = {
        id: req.id,
        ok: true,
        op: "analyze",
        width,
        height,
        ...f,
        hasCameraExif: exif.hasCamera,
        exifTakenAt: exif.takenAt,
        thumb: await jpeg(analysis, THUMB_SIDE, 0.7),
        heapBytes: heapBytes(),
      };
    }
    self.postMessage(reply);
  } catch (e) {
    decoded?.source.close();
    self.postMessage({ id: req.id, ok: false, error: e instanceof Error ? e.message : String(e), heapBytes: heapBytes() } satisfies WorkerReply);
  }
};
