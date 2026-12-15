import type { TakenSource } from "./types";

// Clocks that were never set report the epoch of their container format.
const MIN_PLAUSIBLE_YEAR = 1971;

/**
 * EXIF `DateTimeOriginal` ("2024:05:01 10:15:00") to ISO 8601. Without an OffsetTimeOriginal
 * the result has no offset: it is the camera's wall-clock time, which is what a calendar day
 * should be taken from.
 */
export function parseExifDatetime(raw: unknown, offset?: unknown): string | null {
  if (typeof raw !== "string") return null;
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(raw.trim());
  if (!m || Number(m[1]) < MIN_PLAUSIBLE_YEAR || m[2] === "00" || m[3] === "00") return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
  if (typeof offset === "string" && /^[+-]\d{2}:\d{2}$/.test(offset.trim())) return iso + offset.trim();
  return iso;
}

/** QuickTime/MP4 `mvhd` creation time: seconds since 1904-01-01 UTC. */
export function parseMp4Time(secondsSince1904: number): string | null {
  if (!secondsSince1904) return null;
  const ms = (secondsSince1904 - 2082844800) * 1000;
  const d = new Date(ms);
  return d.getUTCFullYear() >= MIN_PLAUSIBLE_YEAR && d.getUTCFullYear() < 2200 ? d.toISOString() : null;
}

export interface SidecarFields {
  takenAt: string | null; // UTC ISO
  title: string | null;
  url: string | null;
}

export function sidecarFields(data: unknown): SidecarFields {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, any>;
  let takenAt: string | null = null;
  const ts = Number(d.photoTakenTime?.timestamp);
  if (Number.isFinite(ts) && ts > 0) takenAt = new Date(ts * 1000).toISOString();
  return {
    takenAt,
    title: typeof d.title === "string" && d.title ? d.title : null,
    url: typeof d.url === "string" && d.url ? d.url : null,
  };
}

/** EXIF beats the sidecar because Takeout's photoTakenTime is sometimes the upload time for
 * files that came from messaging apps; mtime is last because copies reset it. */
export function resolveTakenAt(
  exif: string | null,
  sidecar: string | null,
  video: string | null,
  lastModified: number,
): [string, TakenSource] {
  if (exif) return [exif, "exif"];
  if (sidecar) return [sidecar, "sidecar"];
  if (video) return [video, "video"];
  return [new Date(lastModified).toISOString(), "mtime"];
}

const HAS_ZONE = /(Z|[+-]\d{2}:\d{2})$/;

/** Calendar day in `tz` ("" = this device's zone). Times without an offset are camera
 * wall-clock and are taken as already local. */
export function dayOf(iso: string, tz = ""): string {
  if (!HAS_ZONE.test(iso)) return iso.slice(0, 10);
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz || undefined,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return fmt.format(new Date(iso));
}

/** "YYYY-MM-DD HH:mm" as the user should read it: zoned times in `tz`, wall-clock times as-is. */
export function formatTaken(iso: string, tz = ""): string {
  if (!HAS_ZONE.test(iso)) return iso.slice(0, 16).replace("T", " ");
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz || undefined, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const p = (t: string) => parts.find((x) => x.type === t)?.value ?? "";
  return `${p("year")}-${p("month")}-${p("day")} ${p("hour")}:${p("minute")}`;
}
