export const PHOTO_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif", ".gif", ".avif"]);
export const VIDEO_EXTS = new Set([".mp4", ".mov", ".m4v", ".3gp", ".avi", ".mkv", ".webm"]);

export type Kind = "photo" | "video" | "live";
export type Action = "keep" | "delete";
export const CATEGORIES = ["good", "blurry", "screenshot", "dark", "accidental", "duplicate", "document", "other"] as const;
export type Category = (typeof CATEGORIES)[number];
export type Source = "heuristic" | "gemini" | "claude";
export type TakenSource = "exif" | "sidecar" | "video" | "mtime";

/** One file as a library source lists it. `relPath` is POSIX-style, relative to the library root. */
export interface FileEntry {
  relPath: string;
  size: number;
  lastModified: number; // ms since epoch
}

/** A primary media file plus the files that must always move with it. */
export interface DiscoveredAsset {
  relPath: string;
  kind: Kind;
  companions: string[];
  /** May be shared: an -edited copy reads its original's sidecar without owning it. */
  metadataSidecar: string | null;
  size: number;
  lastModified: number;
}

export interface Analysis {
  width: number | null;
  height: number | null;
  duration: number | null; // seconds, videos only
  phash: string | null; // 16 hex chars
  frameHashes: string[] | null; // videos: one pHash per sampled frame
  sharpness: number | null;
  brightness: number | null;
  hasCameraExif: boolean;
  exifTakenAt: string | null;
  videoTakenAt: string | null;
  error: string | null;
}

export interface AssetRecord extends DiscoveredAsset, Analysis {
  state: "active" | "moved" | "missing";
  /** ISO 8601. A value without offset is camera wall-clock time. */
  takenAt: string;
  takenSource: TakenSource;
  day: string;
  title: string | null;
  takeoutUrl: string | null;
  analyzedAt: string;
}

/** Which local-run reason a heuristic verdict carries, so the UI can word it in any language. */
export type ReasonKey = "shortClip" | "screenshot" | "dark" | "blurry" | "undecodable" | "good" | "groupKeeper" | "groupDuplicate";

export interface ReasonCode {
  key: ReasonKey;
  params?: Record<string, string | number>;
}

export interface Verdict {
  action: Action;
  category: Category;
  /** English text: what manifests, search and AI hints use. */
  reason: string;
  /** Set on heuristic verdicts only; AI reasons are already in the language they were asked for. */
  code?: ReasonCode;
}

export interface VerdictRecord extends Verdict {
  id?: number;
  relPath: string;
  source: Source;
  model: string;
  /** Signature of the look-alike group the verdict was made in; "" for singles. */
  groupSig: string;
  createdAt: string;
}

export interface GroupRecord {
  sig: string;
  day: string;
  kind: "photo" | "video";
  members: string[];
}

export interface Settings {
  similarity: number; // max pHash Hamming distance (of 64 bits) for look-alikes
  blurThreshold: number; // Laplacian variance on the 512px analysis image
  darkThreshold: number; // mean luma 0-255
  minVideoSeconds: number;
  tz: string; // IANA zone for calendar days; "" = this device's zone
  language: string; // language the AI writes reasons in
  scope: "all" | "flagged";
}

export const DEFAULT_SETTINGS: Settings = {
  similarity: 8,
  blurThreshold: 60,
  darkThreshold: 22,
  minVideoSeconds: 1.5,
  tz: "",
  language: "English",
  scope: "all",
};

export function extOf(name: string): string {
  const base = name.slice(name.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot).toLowerCase() : "";
}

export function stemOf(name: string): string {
  const base = name.slice(name.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}

export function nameOf(relPath: string): string {
  return relPath.slice(relPath.lastIndexOf("/") + 1);
}

export function filesOf(asset: Pick<DiscoveredAsset, "relPath" | "companions">): string[] {
  return [asset.relPath, ...asset.companions];
}
