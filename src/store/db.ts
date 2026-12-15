import { type DBSchema, type IDBPDatabase, openDB } from "idb";
import { considerVerdict } from "../core/effective";
import type { ManifestEntry } from "../core/manifest";
import { type Action, type AssetRecord, DEFAULT_SETTINGS, type GroupRecord, type Settings, type VerdictRecord } from "../core/types";

export type SourceKind = "fsa" | "opfs" | "input";

export interface LibraryRecord {
  id: string;
  name: string;
  sourceKind: SourceKind;
  /** Structured-cloneable handles survive reloads; access must be re-granted by a click. */
  root?: FileSystemDirectoryHandle;
  /** Where Apply moves files. Absent = `_box-out-deleted` inside the library root. */
  deletedRoot?: FileSystemDirectoryHandle;
  settings: Settings;
  createdAt: string;
  openedAt: string;
}

interface RegistrySchema extends DBSchema {
  libraries: { key: string; value: LibraryRecord };
}

export interface DecisionRecord {
  relPath: string;
  action: Action;
  decidedAt: string;
}

export interface BatchRecord {
  id: string;
  createdAt: string;
  mode: "moved" | "exported";
  assetCount: number;
  fileCount: number;
  bytes: number;
  restoredAt: string | null;
  /** Kept so History can re-download manifests without touching the deleted folder. */
  entries: ManifestEntry[];
}

export interface MoveRecord {
  id?: number;
  batchId: string;
  relPath: string; // asset it belongs to
  file: string; // library-relative path of the moved file
  dest: string; // path relative to the deleted root
  sha256: string; // verifies a copy-based move back on restore
  restoredAt: string | null;
}

interface LibrarySchema extends DBSchema {
  assets: { key: string; value: AssetRecord; indexes: { day: string; state: string; sharpness: number; brightness: number; duration: number } };
  thumbs: { key: string; value: Blob };
  groups: { key: string; value: GroupRecord; indexes: { day: string } };
  verdicts: { key: number; value: VerdictRecord; indexes: { relPath: string } };
  decisions: { key: string; value: DecisionRecord };
  batches: { key: string; value: BatchRecord };
  moves: { key: number; value: MoveRecord; indexes: { batchId: string } };
}

export type LibraryDB = IDBPDatabase<LibrarySchema>;

let registry: Promise<IDBPDatabase<RegistrySchema>> | undefined;

function openRegistry() {
  registry ??= openDB<RegistrySchema>("box-out", 1, {
    upgrade(db) {
      db.createObjectStore("libraries", { keyPath: "id" });
    },
  });
  return registry;
}

export async function listLibraries(): Promise<LibraryRecord[]> {
  const all = await (await openRegistry()).getAll("libraries");
  return all.sort((a, b) => (a.openedAt < b.openedAt ? 1 : -1));
}

export async function saveLibrary(lib: LibraryRecord): Promise<void> {
  await (await openRegistry()).put("libraries", lib);
}

export async function forgetLibrary(id: string): Promise<void> {
  await (await openRegistry()).delete("libraries", id);
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(`box-out:${id}`);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}

export function newLibrary(name: string, sourceKind: SourceKind, root?: FileSystemDirectoryHandle): LibraryRecord {
  const now = new Date().toISOString();
  return { id: crypto.randomUUID(), name, sourceKind, root, settings: { ...DEFAULT_SETTINGS }, createdAt: now, openedAt: now };
}

/** One database per library, so libraries never share or collide on relPaths. */
export function openLibraryDb(id: string): Promise<LibraryDB> {
  return openDB<LibrarySchema>(`box-out:${id}`, 2, {
    upgrade(db, oldVersion, _newVersion, tx) {
      if (oldVersion < 1) {
        const assets = db.createObjectStore("assets", { keyPath: "relPath" });
        assets.createIndex("day", "day");
        assets.createIndex("state", "state");
        db.createObjectStore("thumbs");
        db.createObjectStore("groups", { keyPath: "sig" }).createIndex("day", "day");
        db.createObjectStore("verdicts", { keyPath: "id", autoIncrement: true }).createIndex("relPath", "relPath");
        db.createObjectStore("decisions", { keyPath: "relPath" });
        db.createObjectStore("batches", { keyPath: "id" });
        db.createObjectStore("moves", { keyPath: "id", autoIncrement: true }).createIndex("batchId", "batchId");
      }
      if (oldVersion < 2) {
        // Score indexes for the settings preview: fetch the photos at a cut-off without loading the library.
        // Rows with a null score are not valid keys, so they stay out of the index.
        const assets = tx.objectStore("assets");
        assets.createIndex("sharpness", "sharpness");
        assets.createIndex("brightness", "brightness");
        assets.createIndex("duration", "duration");
      }
    },
  });
}

/** relPath → signature of the group it is in. */
export async function groupSigs(db: LibraryDB): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const g of await db.getAll("groups")) for (const m of g.members) out.set(m, g.sig);
  return out;
}

/** Walks the verdict history with a cursor so only the winners stay in memory. */
export async function shownVerdicts(db: LibraryDB, sigOf?: Map<string, string>): Promise<Map<string, VerdictRecord>> {
  const sigs = sigOf ?? (await groupSigs(db));
  const best = new Map<string, VerdictRecord>();
  let cursor = await db.transaction("verdicts").store.openCursor();
  while (cursor) {
    considerVerdict(best, cursor.value, sigs.get(cursor.value.relPath) ?? "");
    cursor = await cursor.continue();
  }
  return best;
}

export async function decisions(db: LibraryDB): Promise<Map<string, Action>> {
  return new Map((await db.getAll("decisions")).map((d) => [d.relPath, d.action]));
}

/** Writes manual decisions in one transaction; null clears one. A bulk mark costs one commit, not one per item. */
export async function setDecisions(db: LibraryDB, changes: ReadonlyMap<string, Action | null>): Promise<void> {
  const tx = db.transaction("decisions", "readwrite");
  const decidedAt = new Date().toISOString();
  for (const [relPath, action] of changes) {
    if (action === null) void tx.store.delete(relPath);
    else void tx.store.put({ relPath, action, decidedAt });
  }
  await tx.done;
}

export async function activeAssets(db: LibraryDB): Promise<AssetRecord[]> {
  return db.getAllFromIndex("assets", "state", "active");
}

export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  if (!navigator.storage?.estimate) return null;
  const e = await navigator.storage.estimate();
  return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
}
