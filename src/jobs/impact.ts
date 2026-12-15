import { groupItemOf, linkageByDistance } from "../core/grouping";
import { type ImpactSnapshot, MAX_SIMILARITY, SnapshotBuilder } from "../core/impact";
import type { AssetRecord, Kind } from "../core/types";
import type { LibraryDB } from "../store/db";

/**
 * Read-only pass over the library for the settings preview. One calendar day at a time, like
 * `regroup`, keeping only numbers, so memory is bounded by the busiest day. Uses the stored day,
 * i.e. the time zone as last applied.
 */
export async function buildImpactSnapshot(db: LibraryDB, signal: AbortSignal): Promise<ImpactSnapshot> {
  const days: string[] = [];
  let dc = await db.transaction("assets").store.index("day").openKeyCursor(null, "nextunique");
  while (dc) {
    days.push(dc.key as string);
    dc = await dc.continue();
  }
  const b = new SnapshotBuilder();
  for (const day of days) {
    signal.throwIfAborted();
    const rows = (await db.getAllFromIndex("assets", "day", day)).filter((a) => a.state === "active" && !a.error);
    for (const r of rows) b.add(r);
    b.addLinkage(linkageByDistance(rows.map(groupItemOf), MAX_SIMILARITY));
  }
  return b.build();
}

export type ScoreIndex = "sharpness" | "brightness" | "duration";

export interface EdgeRow {
  relPath: string;
  kind: Kind;
  value: number;
}

export interface EdgeRows {
  /** Flagged under both values, nearest the cut. */
  below: EdgeRow[];
  /** Score between the saved and the new value: these switch verdict. */
  changed: EdgeRow[];
  /** Kept under both values, nearest the cut. */
  above: EdgeRow[];
}

/**
 * The photos around a threshold change, read off a score index so only these few rows are loaded.
 * A score `< t` is flagged (as in `problems()`), so the rows that switch are those in [lo, hi).
 * All three lists are ascending by score.
 */
export async function edgeRows(
  db: LibraryDB,
  index: ScoreIndex,
  saved: number,
  draft: number,
  { context = 4, changedCap = 12 }: { context?: number; changedCap?: number } = {},
): Promise<EdgeRows> {
  const lo = Math.min(saved, draft);
  const hi = Math.max(saved, draft);
  const counts = (r: AssetRecord) => r.state === "active" && !r.error && (index !== "duration" || r.kind === "video");
  const walk = async (range: IDBKeyRange, dir: IDBCursorDirection, limit: number): Promise<EdgeRow[]> => {
    const out: EdgeRow[] = [];
    let c = await db.transaction("assets").store.index(index).openCursor(range, dir);
    while (c && out.length < limit) {
      const r = c.value;
      if (counts(r)) out.push({ relPath: r.relPath, kind: r.kind, value: r[index] as number });
      c = await c.continue();
    }
    return dir === "prev" ? out.reverse() : out;
  };
  const [below, changed, above] = await Promise.all([
    walk(IDBKeyRange.upperBound(lo, true), "prev", context),
    // Walk from the new value's side, so a cap keeps the ones nearest the new cut.
    lo < hi ? walk(IDBKeyRange.bound(lo, hi, false, true), draft > saved ? "prev" : "next", changedCap) : Promise.resolve([]),
    walk(IDBKeyRange.lowerBound(hi), "next", context),
  ]);
  return { below, changed, above };
}
