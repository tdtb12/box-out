import { type DiscoveredAsset, type FileEntry, type Kind, PHOTO_EXTS, VIDEO_EXTS, extOf, stemOf } from "./types";

const SUPPLEMENTAL = "supplemental-metadata";
const LIVE_IMAGE_EXTS = new Set([".heic", ".heif", ".jpg", ".jpeg"]);
const LIVE_VIDEO_EXTS = new Set([".mov", ".mp4"]);
// Takeout truncates long media names in sidecar file names; below this length a prefix
// match is too ambiguous to trust.
const MIN_TRUNCATED_PREFIX = 20;

const DUP_SUFFIX = /^(.*?)\((\d+)\)$/;
const EDITED_SUFFIX = /-edited$/i;

/**
 * Bundle a flat file listing into assets. Hidden files and folders are skipped. Pure: the
 * caller supplies the listing, so the same code serves every LibrarySource.
 */
export function discover(entries: Iterable<FileEntry>): DiscoveredAsset[] {
  const byDir = new Map<string, Map<string, FileEntry>>();
  for (const e of entries) {
    const parts = e.relPath.split("/");
    if (parts.some((p) => p.startsWith("."))) continue;
    const slash = e.relPath.lastIndexOf("/");
    const dir = slash < 0 ? "" : e.relPath.slice(0, slash);
    let files = byDir.get(dir);
    if (!files) byDir.set(dir, (files = new Map()));
    files.set(e.relPath.slice(slash + 1), e);
  }
  const assets: DiscoveredAsset[] = [];
  for (const [dir, files] of byDir) {
    const names = [...files.keys()].sort();
    for (const a of assembleDir(dir, names)) {
      const entry = files.get(a.relPath.slice(dir ? dir.length + 1 : 0))!;
      a.size = entry.size;
      a.lastModified = entry.lastModified;
      assets.push(a);
    }
  }
  return assets.sort((a, b) => (a.relPath < b.relPath ? -1 : a.relPath > b.relPath ? 1 : 0));
}

function assembleDir(dir: string, names: string[]): DiscoveredAsset[] {
  const rel = (name: string) => (dir ? `${dir}/${name}` : name);
  const photos = names.filter((n) => PHOTO_EXTS.has(extOf(n)));
  const videos = names.filter((n) => VIDEO_EXTS.has(extOf(n)));
  const sidecars = names.filter((n) => n.toLowerCase().endsWith(".json"));

  const livePartner = pairLivePhotos(photos, videos);
  const pairedVideos = new Set(livePartner.values());
  const primaries: [string, Kind][] = photos.map((n) => [n, livePartner.has(n) ? "live" : "photo"]);
  for (const v of videos) if (!pairedVideos.has(v)) primaries.push([v, "video"]);

  const claims = matchSidecars([...primaries.map(([n]) => n), ...[...pairedVideos].sort()], sidecars);

  return primaries.map(([name, kind]) => {
    const companions: string[] = [];
    const clip = livePartner.get(name);
    if (clip) companions.push(rel(clip));
    const sidecar = claims.get(name);
    if (sidecar) companions.push(rel(sidecar));
    const clipSidecar = clip ? claims.get(clip) : undefined;
    if (clipSidecar) companions.push(rel(clipSidecar));
    const metadata = sidecar ?? clipSidecar ?? editedOriginalSidecar(name, claims);
    return {
      relPath: rel(name),
      kind,
      companions,
      metadataSidecar: metadata ? rel(metadata) : null,
      size: 0,
      lastModified: 0,
    };
  });
}

/** An image and a short clip sharing a stem are one Live Photo (iPhone and Takeout both
 * export them this way), so deleting the picture must take the clip too. */
function pairLivePhotos(photos: string[], videos: string[]): Map<string, string> {
  const videoByStem = new Map<string, string>();
  for (const v of videos) if (LIVE_VIDEO_EXTS.has(extOf(v))) videoByStem.set(stemOf(v).toLowerCase(), v);
  const pairs = new Map<string, string>();
  const used = new Set<string>();
  for (const p of photos) {
    if (!LIVE_IMAGE_EXTS.has(extOf(p))) continue;
    const v = videoByStem.get(stemOf(p).toLowerCase());
    if (v && !used.has(v)) {
      pairs.set(p, v);
      used.add(v);
    }
  }
  return pairs;
}

/**
 * [media name or truncated prefix of it, duplicate number] for a Takeout sidecar.
 *
 * Shapes Takeout produces: `IMG.jpg.json`, `IMG.jpg.supplemental-metadata.json`, the suffix
 * cut short to fit the 51-character limit (`IMG.jpg.supplemental-met.json`, `IMG.jpg.s.json`),
 * and the duplicate counter landing after the extension (`IMG.jpg(1).json` belongs to `IMG(1).jpg`).
 */
export function parseSidecarName(sidecar: string): [string, number] {
  let base = sidecar.slice(0, -".json".length);
  let n = 0;
  let m = DUP_SUFFIX.exec(base);
  if (m) {
    base = m[1];
    n = Number(m[2]);
  }
  const dot = base.lastIndexOf(".");
  const tail = dot >= 0 ? base.slice(dot + 1) : "";
  if (dot >= 0 && tail && SUPPLEMENTAL.startsWith(tail.toLowerCase())) {
    base = base.slice(0, dot);
    m = DUP_SUFFIX.exec(base);
    if (m && n === 0) {
      base = m[1];
      n = Number(m[2]);
    }
  }
  return [base, n];
}

/** `IMG(1).jpg` -> [`IMG.jpg`, 1]: the form a sidecar name refers to. */
function mediaDupKey(media: string): [string, number] {
  const ext = media.slice(stemOf(media).length);
  const m = DUP_SUFFIX.exec(stemOf(media));
  return m ? [m[1] + ext, Number(m[2])] : [media, 0];
}

function matchSidecars(mediaNames: string[], sidecars: string[]): Map<string, string> {
  const parsed = new Map(sidecars.map((s) => [s, parseSidecarName(s)] as const));
  const exact = new Map<string, string>();
  for (const [s, [base, n]] of parsed) {
    const k = `${base}\u0000${n}`;
    if (!exact.has(k)) exact.set(k, s);
  }
  const claims = new Map<string, string>();
  const taken = new Set<string>();

  for (const media of mediaNames) {
    const [base, n] = mediaDupKey(media);
    const s = exact.get(`${base}\u0000${n}`) ?? exact.get(`${media}\u00000`);
    if (s && !taken.has(s)) {
      claims.set(media, s);
      taken.add(s);
    }
  }
  for (const media of mediaNames) {
    if (claims.has(media)) continue;
    const [base, n] = mediaDupKey(media);
    let best: string | undefined;
    for (const [s, [prefix, sn]] of parsed) {
      if (taken.has(s) || sn !== n || prefix.length < MIN_TRUNCATED_PREFIX || !base.startsWith(prefix)) continue;
      if (!best || prefix.length > parsed.get(best)![0].length) best = s;
    }
    if (best) {
      claims.set(media, best);
      taken.add(best);
    }
  }
  return claims;
}

/** Takeout writes no sidecar for `IMG-edited.jpg`; its capture time lives in the original's
 * sidecar, which stays a companion of the original only. */
function editedOriginalSidecar(media: string, claims: Map<string, string>): string | undefined {
  const stem = stemOf(media);
  if (!EDITED_SUFFIX.test(stem)) return undefined;
  const originalStem = stem.replace(EDITED_SUFFIX, "");
  for (const [candidate, sidecar] of claims) if (stemOf(candidate) === originalStem) return sidecar;
  return undefined;
}
