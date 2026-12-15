/** Full run, LLM pass: everything pending for (provider, model), unit by unit, per day. */
import { doneKey, pendingUnits, type Unit } from "../core/effective";
import type { AssetRecord, Settings, VerdictRecord } from "../core/types";
import { ImagePool } from "../media/images";
import { renderVideoFrame } from "../media/video";
import { type Estimate, estimate, LLM_IMAGE_SIDE } from "../llm/estimate";
import type { Reviewer } from "../llm/provider";
import { type RunStats, runReview } from "../llm/review";
import type { LibrarySource } from "../platform/files";
import type { LibraryDB } from "../store/db";
import type { JobContext } from "./job";

async function doneSet(db: LibraryDB, source: string, model: string): Promise<Set<string>> {
  const done = new Set<string>();
  let c = await db.transaction("verdicts").store.openCursor();
  while (c) {
    if (c.value.source === source && c.value.model === model) done.add(doneKey(c.value.relPath, c.value.groupSig));
    c = await c.continue();
  }
  return done;
}

const CHUNK_UNITS = 200;

/**
 * Pending units, built one day at a time from the day index and yielded in chunks, so only a
 * chunk's asset records are in memory at once.
 */
async function* unitChunks(db: LibraryDB, settings: Settings, source: string, model: string): AsyncGenerator<Unit[]> {
  const done = await doneSet(db, source, model);
  const days: string[] = [];
  let dc = await db.transaction("assets").store.index("day").openKeyCursor(null, "nextunique");
  while (dc) {
    days.push(dc.key as string);
    dc = await dc.continue();
  }
  let chunk: Unit[] = [];
  for (const day of days) {
    const rows = (await db.getAllFromIndex("assets", "day", day)).filter((a) => a.state === "active");
    const groups = await db.getAllFromIndex("groups", "day", day);
    chunk.push(...pendingUnits(rows, groups, done, settings, settings.scope));
    if (chunk.length >= CHUNK_UNITS) {
      yield chunk;
      chunk = [];
    }
  }
  if (chunk.length) yield chunk;
}

/** Shape-only view of what a run would send: enough to price it without holding records. */
async function pendingShape(db: LibraryDB, settings: Settings, source: string, model: string): Promise<Pick<Unit, "kind" | "rows">[]> {
  const shape: Pick<Unit, "kind" | "rows">[] = [];
  for await (const chunk of unitChunks(db, settings, source, model))
    for (const u of chunk) shape.push({ kind: u.kind, rows: new Array<AssetRecord>(u.rows.length) });
  return shape;
}

export async function previewSuggest(db: LibraryDB, settings: Settings, provider: "gemini" | "claude", model: string): Promise<Estimate> {
  return estimate(await pendingShape(db, settings, provider, model), provider);
}

export async function suggest(db: LibraryDB, source: LibrarySource, settings: Settings, reviewer: Reviewer, job: JobContext): Promise<RunStats> {
  job.progress("Finding what still needs a verdict", 0, 0);
  const total = (await pendingShape(db, settings, reviewer.source, reviewer.model)).length;
  const thumbFallback = async (row: AssetRecord) => {
    const t = await db.get("thumbs", row.relPath);
    if (!t) throw new Error(`no image for ${row.relPath}`);
    return t;
  };
  const stats: RunStats = { requests: 0, judged: 0, failedUnits: 0, inputTokens: 0, outputTokens: 0, errors: [] };
  const label = `Asking ${reviewer.source === "gemini" ? "Gemini" : "Claude"}`;
  let before = 0;
  const pool = new ImagePool(2);
  try {
    for await (const units of unitChunks(db, settings, reviewer.source, reviewer.model)) {
      job.signal.throwIfAborted();
      const s = await runReview(units, {
        reviewer,
        language: settings.language,
        signal: job.signal,
        // Re-derived from the original for each request and dropped after it; never stored.
        image: async (row) => {
          try {
            const file = await source.getFile(row.relPath);
            return row.kind === "video" ? await renderVideoFrame(file, LLM_IMAGE_SIDE) : await pool.render(file, LLM_IMAGE_SIDE);
          } catch {
            return thumbFallback(row);
          }
        },
        onResults: async (results) => {
          const now = new Date().toISOString();
          const tx = db.transaction("verdicts", "readwrite");
          for (const r of results) {
            const rec: VerdictRecord = { ...r.verdict, relPath: r.relPath, groupSig: r.groupSig, source: reviewer.source, model: reviewer.model, createdAt: now };
            tx.store.add(rec);
          }
          await tx.done;
        },
        onProgress: (d) => job.progress(label, before + d, total),
      });
      before += units.length;
      stats.requests += s.requests;
      stats.judged += s.judged;
      stats.failedUnits += s.failedUnits;
      stats.inputTokens += s.inputTokens;
      stats.outputTokens += s.outputTokens;
      stats.errors.push(...s.errors.slice(0, 20 - stats.errors.length));
    }
  } finally {
    pool.close();
  }
  return stats;
}
