/**
 * Local run: list → discover → analyse new/changed assets → per-day grouping and heuristic
 * verdicts. Never writes to the library. Resumable: results are flushed every FLUSH_EVERY
 * assets, and an asset whose (relPath, size, lastModified) is unchanged is not re-analysed.
 */
import { discover } from "../core/discover";
import { cluster, groupItemOf, groupSignature } from "../core/grouping";
import { groupVerdicts, singleVerdict } from "../core/heuristic";
import { dayOf, resolveTakenAt, sidecarFields } from "../core/metadata";
import { mapLimit } from "../core/pool";
import type { Analysis, AssetRecord, DiscoveredAsset, GroupRecord, Settings, Verdict, VerdictRecord } from "../core/types";
import { ImagePool } from "../media/images";
import { VideoDecodeError, analyzeVideo } from "../media/video";
import type { LibrarySource } from "../platform/files";
import type { LibraryDB } from "../store/db";
import type { JobContext } from "./job";

const FLUSH_EVERY = 50;

export interface ScanResult {
  files: number;
  assets: number;
  analyzed: number;
  unchanged: number;
  missing: number;
  errors: number;
  groups: number;
}

type Light = { size: number; lastModified: number; state: AssetRecord["state"]; companions: string };

export async function scan(db: LibraryDB, source: LibrarySource, settings: Settings, job: JobContext, excludeDir?: string): Promise<ScanResult> {
  job.progress("listing", 0, 0);
  const entries = await source.walk(job.signal, (n) => job.progress("listing", n, 0), excludeDir);
  const discovered = discover(entries);

  // Only the resume key per asset is held, not whole records.
  const known = new Map<string, Light>();
  let cursor = await db.transaction("assets").store.openCursor();
  while (cursor) {
    const a = cursor.value;
    known.set(a.relPath, { size: a.size, lastModified: a.lastModified, state: a.state, companions: JSON.stringify([a.companions, a.metadataSidecar]) });
    cursor = await cursor.continue();
  }

  const present = new Set(discovered.map((a) => a.relPath));
  const toAnalyze: DiscoveredAsset[] = [];
  const reactivate: string[] = [];
  for (const a of discovered) {
    const k = known.get(a.relPath);
    const same = k && k.size === a.size && k.lastModified === a.lastModified && k.companions === JSON.stringify([a.companions, a.metadataSidecar]);
    if (!same) toAnalyze.push(a);
    else if (k.state !== "active") reactivate.push(a.relPath);
  }
  const missing = [...known].filter(([p, k]) => !present.has(p) && k.state === "active").map(([p]) => p);
  known.clear();
  await setState(db, missing, "missing");
  await setState(db, reactivate, "active");

  const result: ScanResult = {
    files: entries.length,
    assets: discovered.length,
    analyzed: 0,
    unchanged: discovered.length - toAnalyze.length,
    missing: missing.length,
    errors: 0,
    groups: 0,
  };

  const pool = new ImagePool();
  const buffer: { record: AssetRecord; thumb: Blob | null }[] = [];
  const flush = async () => {
    if (!buffer.length) return;
    const batch = buffer.splice(0);
    const tx = db.transaction(["assets", "thumbs"], "readwrite");
    for (const { record, thumb } of batch) {
      tx.objectStore("assets").put(record);
      if (thumb) tx.objectStore("thumbs").put(thumb, record.relPath);
      else tx.objectStore("thumbs").delete(record.relPath);
    }
    await tx.done;
  };
  let done = 0;
  const total = toAnalyze.length;
  const finishOne = async (record: AssetRecord, thumb: Blob | null) => {
    buffer.push({ record, thumb });
    result.analyzed++;
    if (record.error) result.errors++;
    job.progress("analysing", ++done, total, record.relPath, pool.lastHeapBytes);
    if (buffer.length >= FLUSH_EVERY) await flush();
  };
  const analyzeOne = async (a: DiscoveredAsset) => {
    job.signal.throwIfAborted();
    const [record, thumb] = await analyzeAsset(a, source, pool, settings);
    await finishOne(record, thumb);
  };

  try {
    const videos = toAnalyze.filter((a) => a.kind === "video");
    const images = toAnalyze.filter((a) => a.kind !== "video");
    // Videos decode on the main thread one at a time, alongside the image workers.
    await Promise.all([mapLimit(images, pool.size + 1, analyzeOne, job.signal), mapLimit(videos, 1, analyzeOne, job.signal)]);
  } finally {
    await flush();
    pool.close();
  }
  job.signal.throwIfAborted();

  result.groups = await regroup(db, settings, job);
  return result;
}

async function setState(db: LibraryDB, paths: string[], state: AssetRecord["state"]): Promise<void> {
  for (let i = 0; i < paths.length; i += 500) {
    const tx = db.transaction("assets", "readwrite");
    for (const p of paths.slice(i, i + 500)) {
      const a = await tx.store.get(p);
      if (a) await tx.store.put({ ...a, state });
    }
    await tx.done;
  }
}

async function readSidecar(source: LibrarySource, relPath: string | null) {
  if (!relPath) return sidecarFields(null);
  try {
    return sidecarFields(JSON.parse(await (await source.getFile(relPath)).text()));
  } catch {
    return sidecarFields(null);
  }
}

const EMPTY: Analysis = {
  width: null, height: null, duration: null, phash: null, frameHashes: null, sharpness: null, brightness: null,
  hasCameraExif: false, exifTakenAt: null, videoTakenAt: null, error: null,
};

export async function analyzeAsset(a: DiscoveredAsset, source: LibrarySource, pool: ImagePool, settings: Settings): Promise<[AssetRecord, Blob | null]> {
  const side = await readSidecar(source, a.metadataSidecar);
  let analysis: Analysis = { ...EMPTY };
  let thumb: Blob | null = null;
  try {
    const file = await source.getFile(a.relPath);
    if (a.kind === "video") {
      const v = await analyzeVideo(file);
      analysis = { ...analysis, width: v.width, height: v.height, duration: v.duration, videoTakenAt: v.videoTakenAt, frameHashes: v.frameHashes, sharpness: v.sharpness, brightness: v.brightness };
      thumb = v.thumb;
    } else {
      const r = await pool.analyze(file);
      analysis = { ...analysis, width: r.width, height: r.height, phash: r.phash, sharpness: r.sharpness, brightness: r.brightness, hasCameraExif: r.hasCameraExif, exifTakenAt: r.exifTakenAt };
      thumb = r.thumb;
    }
  } catch (e) {
    if (e instanceof VideoDecodeError) analysis = { ...analysis, duration: e.duration, videoTakenAt: e.videoTakenAt };
    analysis.error = e instanceof Error ? e.message : String(e);
  }
  const [takenAt, takenSource] = resolveTakenAt(analysis.exifTakenAt, side.takenAt, analysis.videoTakenAt, a.lastModified);
  const record: AssetRecord = {
    ...a,
    ...analysis,
    state: "active",
    takenAt,
    takenSource,
    day: dayOf(takenAt, settings.tz),
    title: side.title,
    takeoutUrl: side.url,
    analyzedAt: new Date().toISOString(),
  };
  return [record, thumb];
}

/**
 * Rebuild look-alike groups and heuristic verdicts one calendar day at a time, so memory is
 * bounded by the busiest day, not the library. A heuristic row is written only when the
 * verdict changed, so the history stays small across rescans.
 */
export async function regroup(db: LibraryDB, settings: Settings, job: JobContext): Promise<number> {
  // Day is derived from takenAt + timezone; recompute in case the timezone setting changed.
  await recomputeDays(db, settings);
  const lastHeuristic = new Map<string, string>();
  let vc = await db.transaction("verdicts").store.openCursor();
  while (vc) {
    if (vc.value.source === "heuristic") lastHeuristic.set(vc.value.relPath, heuristicKey(vc.value, vc.value.groupSig));
    vc = await vc.continue();
  }

  const days: string[] = [];
  let dc = await db.transaction("assets").store.index("day").openKeyCursor(null, "nextunique");
  while (dc) {
    days.push(dc.key as string);
    dc = await dc.continue();
  }
  // Drop groups whose day no longer has any assets.
  const daySet = new Set(days);
  const gtx = db.transaction("groups", "readwrite");
  let gc = await gtx.store.openCursor();
  while (gc) {
    if (!daySet.has(gc.value.day)) await gc.delete();
    gc = await gc.continue();
  }
  await gtx.done;

  let groupCount = 0;
  for (let i = 0; i < days.length; i++) {
    job.signal.throwIfAborted();
    job.progress("grouping", i + 1, days.length);
    const day = days[i];
    const rows = (await db.getAllFromIndex("assets", "day", day)).filter((a) => a.state === "active");
    const clusters = cluster(
      rows.filter((r) => !r.error).map(groupItemOf),
      settings.similarity,
    );
    const byPath = new Map(rows.map((r) => [r.relPath, r]));
    const groups: GroupRecord[] = clusters.map((members) => ({
      sig: groupSignature(members),
      day,
      kind: byPath.get(members[0])!.kind === "video" ? "video" : "photo",
      members,
    }));
    groupCount += groups.length;

    const verdicts = new Map<string, [Verdict, string]>();
    const grouped = new Set<string>();
    for (const g of groups) {
      for (const [p, v] of groupVerdicts(g.members.map((m) => byPath.get(m)!), settings)) verdicts.set(p, [v, g.sig]);
      g.members.forEach((m) => grouped.add(m));
    }
    for (const r of rows) if (!grouped.has(r.relPath)) verdicts.set(r.relPath, [singleVerdict(r, settings), ""]);

    const now = new Date().toISOString();
    const tx = db.transaction(["groups", "verdicts"], "readwrite");
    const groupStore = tx.objectStore("groups");
    for (const key of await groupStore.index("day").getAllKeys(day)) groupStore.delete(key);
    for (const g of groups) groupStore.put(g);
    for (const [relPath, [v, sig]] of verdicts) {
      if (lastHeuristic.get(relPath) === heuristicKey(v, sig)) continue;
      const rec: VerdictRecord = { ...v, relPath, source: "heuristic", model: "", groupSig: sig, createdAt: now };
      tx.objectStore("verdicts").add(rec);
    }
    await tx.done;
  }
  return groupCount;
}

function heuristicKey(v: Verdict, sig: string): string {
  // The code is part of the key so rows written before reason codes existed are rewritten once.
  return `${v.action}|${v.category}|${v.reason}|${sig}|${v.code ? JSON.stringify(v.code) : ""}`;
}

async function recomputeDays(db: LibraryDB, settings: Settings): Promise<void> {
  const tx = db.transaction("assets", "readwrite");
  let c = await tx.store.openCursor();
  while (c) {
    const day = dayOf(c.value.takenAt, settings.tz);
    if (day !== c.value.day) await c.update({ ...c.value, day });
    c = await c.continue();
  }
  await tx.done;
}
