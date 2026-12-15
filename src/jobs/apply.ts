/**
 * Apply and restore: the only code that changes the library, and only by moving files.
 * Layout under the deleted root: `<batch>/files/<relPath>` plus the manifests in `<batch>/`.
 */
import { finalAction } from "../core/effective";
import {
  DELETE_LIST, MANIFEST_CSV, MANIFEST_JSON, MOVE_PS1, MOVE_SH, PHOTOS_URLS, type ManifestEntry, type MovedFile,
  deleteList, manifestCsv, manifestEntry, manifestJson, moveScriptPs1, moveScriptSh, photosUrls,
} from "../core/manifest";
import type { AssetRecord, VerdictRecord } from "../core/types";
import { DELETED_DIR_NAME, type HandleSource, exists, moveFile, pruneEmptyDirs, writeText } from "../platform/files";
import { sha256OfFile } from "../platform/hash";
import { type BatchRecord, type LibraryDB, type MoveRecord, activeAssets, decisions, shownVerdicts } from "../store/db";
import type { JobContext } from "./job";

export interface Chosen {
  asset: AssetRecord;
  shown: VerdictRecord | undefined;
  decidedBy: "you" | "suggestion";
}

export async function chosenForDeletion(db: LibraryDB): Promise<Chosen[]> {
  const [assets, shown, decided] = await Promise.all([activeAssets(db), shownVerdicts(db), decisions(db)]);
  const out: Chosen[] = [];
  for (const asset of assets) {
    const s = shown.get(asset.relPath);
    const f = finalAction(decided.get(asset.relPath), s);
    if (f.action === "delete") out.push({ asset, shown: s, decidedBy: f.decidedBy });
  }
  return out;
}

export interface ApplyPreview {
  assets: number;
  files: number;
  bytes: number;
  byYou: number;
  bySuggestion: number;
}

export async function previewApply(db: LibraryDB): Promise<ApplyPreview> {
  const chosen = await chosenForDeletion(db);
  return {
    assets: chosen.length,
    files: chosen.reduce((n, c) => n + 1 + c.asset.companions.length, 0),
    bytes: chosen.reduce((n, c) => n + c.asset.size, 0),
    byYou: chosen.filter((c) => c.decidedBy === "you").length,
    bySuggestion: chosen.filter((c) => c.decidedBy === "suggestion").length,
  };
}

/** The deleted root: a folder the user chose, else `_box-out-deleted` inside the library. */
export async function deletedRoot(source: HandleSource, chosen?: FileSystemDirectoryHandle): Promise<FileSystemDirectoryHandle> {
  return chosen ?? source.root.getDirectoryHandle(DELETED_DIR_NAME, { create: true });
}

function newBatchId(existing: Set<string>): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  const base = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  let id = base;
  for (let n = 2; existing.has(id); n++) id = `${base}-${n}`;
  return id;
}

export interface ApplyResult {
  batchId: string | null;
  moved: number;
  skipped: { relPath: string; reason: string }[];
  cancelled: boolean;
}

export async function apply(db: LibraryDB, libraryName: string, source: HandleSource, deleted: FileSystemDirectoryHandle, job: JobContext): Promise<ApplyResult> {
  const chosen = await chosenForDeletion(db);
  if (!chosen.length) return { batchId: null, moved: 0, skipped: [], cancelled: false };
  const batchId = newBatchId(new Set(await db.getAllKeys("batches")));
  const batch: BatchRecord = { id: batchId, createdAt: new Date().toISOString(), mode: "moved", assetCount: 0, fileCount: 0, bytes: 0, restoredAt: null, entries: [] };
  await db.put("batches", batch);

  const skipped: ApplyResult["skipped"] = [];
  for (let i = 0; i < chosen.length; i++) {
    if (job.signal.aborted) break;
    const c = chosen[i];
    job.progress("Moving to the deleted folder", i, chosen.length, c.asset.relPath);
    try {
      const files = await moveAsset(db, source, deleted, batchId, c.asset);
      batch.entries.push(manifestEntry(c.asset, c.shown, c.decidedBy, files));
    } catch (e) {
      skipped.push({ relPath: c.asset.relPath, reason: e instanceof Error ? e.message : String(e) });
    }
  }
  job.progress("Writing manifests", chosen.length, chosen.length);
  batch.assetCount = batch.entries.length;
  batch.fileCount = batch.entries.reduce((n, e) => n + e.files.length, 0);
  batch.bytes = batch.entries.reduce((n, e) => n + e.size_bytes, 0);
  await db.put("batches", batch);
  await writeManifests(deleted, batchId, libraryName, batch.entries);
  return { batchId, moved: batch.entries.length, skipped, cancelled: job.signal.aborted };
}

/** All files of one asset move, or none do. */
async function moveAsset(db: LibraryDB, source: HandleSource, deleted: FileSystemDirectoryHandle, batchId: string, asset: AssetRecord): Promise<MovedFile[]> {
  const primary = await source.getFile(asset.relPath);
  if (primary.size !== asset.size || primary.lastModified !== asset.lastModified) throw new Error("file changed since the last scan; scan again before applying");
  const plan: (MovedFile & { dest: string })[] = [];
  const roles: [MovedFile["role"], string][] = [["primary", asset.relPath], ...asset.companions.map((c): [MovedFile["role"], string] => ["companion", c])];
  for (const [role, rel] of roles) {
    if (!(await exists(source.root, rel))) continue;
    const dest = `${batchId}/files/${rel}`;
    if (await exists(deleted, dest)) throw new Error(`${dest} already exists; refusing to overwrite`);
    const file = await source.getFile(rel);
    plan.push({ relPath: rel, role, size: file.size, sha256: await sha256OfFile(file), dest });
  }
  const done: typeof plan = [];
  try {
    for (const f of plan) {
      await moveFile(source.root, f.relPath, deleted, f.dest, f.sha256!);
      done.push(f);
    }
  } catch (e) {
    for (const f of done.reverse()) await moveFile(deleted, f.dest, source.root, f.relPath, f.sha256!);
    throw e;
  }
  const tx = db.transaction(["moves", "assets"], "readwrite");
  for (const f of plan) {
    const m: MoveRecord = { batchId, relPath: asset.relPath, file: f.relPath, dest: f.dest, sha256: f.sha256!, restoredAt: null };
    tx.objectStore("moves").add(m);
  }
  tx.objectStore("assets").put({ ...asset, state: "moved" });
  await tx.done;
  return plan.map(({ dest: _dest, ...f }) => f);
}

async function writeManifests(deleted: FileSystemDirectoryHandle, batchId: string, library: string, entries: ManifestEntry[]): Promise<void> {
  for (const [name, text] of manifestFiles(batchId, library, entries, new Date().toISOString(), "moved")) await writeText(deleted, `${batchId}/${name}`, text);
}

/** Move scripts only make sense for an exported batch: a moved batch has nothing left to move. */
export function manifestFiles(batchId: string, library: string, entries: ManifestEntry[], createdAt: string, mode: BatchRecord["mode"]): [string, string][] {
  const files: [string, string][] = [
    [MANIFEST_JSON, manifestJson(batchId, library, entries, createdAt)],
    [MANIFEST_CSV, manifestCsv(entries)],
    [DELETE_LIST, deleteList(entries)],
    [PHOTOS_URLS, photosUrls(entries)],
  ];
  if (mode === "exported") files.push([MOVE_SH, moveScriptSh(batchId, entries)], [MOVE_PS1, moveScriptPs1(batchId, entries)]);
  return files;
}

/**
 * Read-only browsers cannot move files: record the batch and hand over the manifests plus
 * move scripts instead. Assets stay active because nothing on disk changed.
 */
export async function exportBatch(db: LibraryDB): Promise<BatchRecord | null> {
  const chosen = await chosenForDeletion(db);
  if (!chosen.length) return null;
  const batch: BatchRecord = {
    id: newBatchId(new Set(await db.getAllKeys("batches"))),
    createdAt: new Date().toISOString(),
    mode: "exported",
    assetCount: chosen.length,
    fileCount: 0,
    bytes: 0,
    restoredAt: null,
    entries: chosen.map((c) =>
      manifestEntry(c.asset, c.shown, c.decidedBy, [
        { relPath: c.asset.relPath, role: "primary", size: c.asset.size, sha256: null },
        ...c.asset.companions.map((rel) => ({ relPath: rel, role: "companion" as const, size: 0, sha256: null })),
      ]),
    ),
  };
  batch.fileCount = batch.entries.reduce((n, e) => n + e.files.length, 0);
  batch.bytes = batch.entries.reduce((n, e) => n + e.size_bytes, 0);
  await db.put("batches", batch);
  return batch;
}

export interface RestoreResult {
  restored: number;
  conflicts: { relPath: string; reason: string }[];
}

export async function restore(db: LibraryDB, source: HandleSource, deleted: FileSystemDirectoryHandle, batchId: string, job: JobContext): Promise<RestoreResult> {
  const moves = (await db.getAllFromIndex("moves", "batchId", batchId)).filter((m) => !m.restoredAt);
  const conflicts: RestoreResult["conflicts"] = [];
  let restored = 0;
  const touched = new Set<string>();
  for (let i = 0; i < moves.length; i++) {
    if (job.signal.aborted) break;
    const m = moves[i];
    job.progress("Restoring", i, moves.length, m.file);
    if (await exists(source.root, m.file)) {
      conflicts.push({ relPath: m.file, reason: "a file already exists at the original path" });
      continue;
    }
    try {
      await moveFile(deleted, m.dest, source.root, m.file, m.sha256);
    } catch (e) {
      conflicts.push({ relPath: m.file, reason: e instanceof Error ? e.message : String(e) });
      continue;
    }
    restored++;
    touched.add(m.relPath);
    await db.put("moves", { ...m, restoredAt: new Date().toISOString() });
  }
  const left = (await db.getAllFromIndex("moves", "batchId", batchId)).filter((m) => !m.restoredAt);
  const stillOut = new Set(left.map((m) => m.relPath));
  const tx = db.transaction(["assets", "batches"], "readwrite");
  for (const p of touched) {
    if (stillOut.has(p)) continue;
    const a = await tx.objectStore("assets").get(p);
    if (a) await tx.objectStore("assets").put({ ...a, state: "active" });
  }
  if (!left.length) {
    const b = await tx.objectStore("batches").get(batchId);
    if (b) await tx.objectStore("batches").put({ ...b, restoredAt: new Date().toISOString() });
  }
  await tx.done;
  await pruneEmptyDirs(deleted, `${batchId}/files`);
  return { restored, conflicts };
}
