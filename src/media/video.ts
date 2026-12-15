/**
 * Videos: duration and creation time from the MP4/QuickTime `mvhd` box (read from slices),
 * frames from one <video> element (main thread only). The browser streams the file from disk
 * for seeking, so memory stays at a few decoded frames regardless of file size.
 */
import { parseMp4Time } from "../core/metadata";
import { ANALYSIS_SIDE, THUMB_SIDE, features, jpeg, scaled } from "./pipeline";

const FRAME_POSITIONS = [0.1, 0.5, 0.9];
const STEP_TIMEOUT_MS = 10_000;

async function bytes(file: Blob, start: number, length: number): Promise<DataView> {
  return new DataView(await file.slice(start, start + length).arrayBuffer());
}

async function* boxes(file: Blob, start: number, end: number): AsyncGenerator<{ type: string; start: number; body: number; end: number }> {
  let pos = start;
  while (pos + 8 <= end) {
    const h = await bytes(file, pos, 16);
    let size = h.getUint32(0);
    const type = String.fromCharCode(h.getUint8(4), h.getUint8(5), h.getUint8(6), h.getUint8(7));
    let body = pos + 8;
    if (size === 1) {
      if (h.byteLength < 16) return;
      size = Number(h.getBigUint64(8));
      body = pos + 16;
    } else if (size === 0) size = end - pos;
    if (size < 8) return;
    yield { type, start: pos, body, end: Math.min(end, pos + size) };
    pos += size;
  }
}

/** {duration seconds, creation time ISO} from mvhd, or nulls for non-ISO-BMFF files. */
export async function readMvhd(file: Blob): Promise<{ duration: number | null; createdAt: string | null }> {
  try {
    for await (const top of boxes(file, 0, file.size)) {
      if (top.type !== "moov") continue;
      for await (const child of boxes(file, top.body, top.end)) {
        if (child.type !== "mvhd") continue;
        const v = await bytes(file, child.body, 32);
        const version = v.getUint8(0);
        const created = version === 1 ? Number(v.getBigUint64(4)) : v.getUint32(4);
        const timescale = version === 1 ? v.getUint32(20) : v.getUint32(12);
        const duration = version === 1 ? Number(v.getBigUint64(24)) : v.getUint32(16);
        return { duration: timescale ? duration / timescale : null, createdAt: parseMp4Time(created) };
      }
    }
  } catch {
    /* not an ISO-BMFF file (avi, mkv, webm) */
  }
  return { duration: null, createdAt: null };
}

function once(el: HTMLVideoElement, ok: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => done(new Error(`video ${ok} timed out`)), STEP_TIMEOUT_MS);
    const onOk = () => done();
    const onErr = () => done(new Error(el.error?.message || "this browser cannot decode the video"));
    function done(err?: Error) {
      clearTimeout(timer);
      el.removeEventListener(ok, onOk);
      el.removeEventListener("error", onErr);
      if (err) reject(err);
      else resolve();
    }
    el.addEventListener(ok, onOk);
    el.addEventListener("error", onErr);
  });
}

export interface VideoAnalysis {
  width: number;
  height: number;
  duration: number | null;
  videoTakenAt: string | null;
  frameHashes: string[];
  sharpness: number;
  brightness: number;
  thumb: Blob;
}

/** Container metadata survives even when frames cannot be decoded; it is returned with the error. */
export class VideoDecodeError extends Error {
  constructor(
    message: string,
    readonly duration: number | null,
    readonly videoTakenAt: string | null,
  ) {
    super(message);
  }
}

export async function analyzeVideo(file: File): Promise<VideoAnalysis> {
  const meta = await readMvhd(file);
  const url = URL.createObjectURL(file);
  const el = document.createElement("video");
  el.muted = true;
  el.preload = "auto";
  el.playsInline = true;
  try {
    const loaded = once(el, "loadeddata");
    el.src = url;
    await loaded;
    if (!Number.isFinite(el.duration)) {
      // WebM from MediaRecorder and many screen recorders has no duration in its header;
      // seeking past the end makes the browser scan for it.
      const known = once(el, "seeked");
      el.currentTime = 1e9;
      await known;
    }
    const duration = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : meta.duration;
    const width = el.videoWidth;
    const height = el.videoHeight;
    if (!width || !height) throw new Error("video has no picture track");
    const frames: { phash: string; sharpness: number; brightness: number }[] = [];
    let thumb: Blob | null = null;
    for (const pos of FRAME_POSITIONS) {
      if (duration) {
        const seeked = once(el, "seeked");
        el.currentTime = Math.min(duration * pos, Math.max(0, duration - 0.05));
        await seeked;
      }
      const canvas = scaled(el, width, height, ANALYSIS_SIDE);
      frames.push(features(canvas));
      if (pos === 0.5) thumb = await jpeg(canvas, THUMB_SIDE, 0.7);
    }
    return {
      width,
      height,
      duration,
      videoTakenAt: meta.createdAt,
      frameHashes: frames.map((f) => f.phash),
      sharpness: frames.reduce((s, f) => s + f.sharpness, 0) / frames.length,
      brightness: frames.reduce((s, f) => s + f.brightness, 0) / frames.length,
      thumb: thumb!,
    };
  } catch (e) {
    throw new VideoDecodeError(e instanceof Error ? e.message : String(e), meta.duration, meta.createdAt);
  } finally {
    el.removeAttribute("src");
    el.load(); // releases the decoder and its buffers
    URL.revokeObjectURL(url);
  }
}

/** The middle frame as a JPEG for an LLM request. */
export async function renderVideoFrame(file: File, side: number): Promise<Blob> {
  const url = URL.createObjectURL(file);
  const el = document.createElement("video");
  el.muted = true;
  try {
    const loaded = once(el, "loadeddata");
    el.src = url;
    await loaded;
    if (Number.isFinite(el.duration) && el.duration > 0) {
      const seeked = once(el, "seeked");
      el.currentTime = el.duration / 2;
      await seeked;
    }
    return await jpeg(scaled(el, el.videoWidth, el.videoHeight, side), side, 0.8);
  } finally {
    el.removeAttribute("src");
    el.load();
    URL.revokeObjectURL(url);
  }
}
