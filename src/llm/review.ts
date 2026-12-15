/**
 * Provider-agnostic review loop: groups go one request each (keeper choice needs every
 * look-alike in view), singles are batched. One failed request skips its unit; a fatal
 * provider error (bad key) stops the run. Results are handed back as they arrive so a
 * stopped or crashed run keeps everything already paid for.
 */
import type { Unit } from "../core/effective";
import { type AssetRecord, type Verdict, nameOf } from "../core/types";
import { limitWords, verdict as makeVerdict } from "../core/verdict";
import { MAX_GROUP_IMAGES, SINGLES_PER_REQUEST } from "./estimate";
import { describe, groupInstruction, singlesInstruction, systemPrompt } from "./prompt";
import { type ImagePart, ProviderError, type Reviewer } from "./provider";
import { type RetryOptions, withRetry } from "./retry";

export interface Judged {
  relPath: string;
  groupSig: string;
  verdict: Verdict;
}

export interface RunStats {
  requests: number;
  judged: number;
  failedUnits: number;
  inputTokens: number;
  outputTokens: number;
  errors: string[];
}

export interface ReviewOptions {
  reviewer: Reviewer;
  language: string;
  image: (row: AssetRecord) => Promise<Blob>;
  onResults: (results: Judged[]) => Promise<void>;
  onProgress?: (doneUnits: number, totalUnits: number) => void;
  signal: AbortSignal;
  concurrency?: number;
  retry?: Partial<Omit<RetryOptions, "signal">>;
}

export async function runReview(units: Unit[], options: ReviewOptions): Promise<RunStats> {
  // A fatal error (bad key) aborts requests still in flight or retrying, so nothing more is sent.
  const stop = new AbortController();
  const signal = AbortSignal.any([options.signal, stop.signal]);
  const o = { ...options, signal };
  const stats: RunStats = { requests: 0, judged: 0, failedUnits: 0, inputTokens: 0, outputTokens: 0, errors: [] };
  const system = systemPrompt(o.language);
  const singles = units.filter((u) => u.kind === "single");
  const jobs: { units: Unit[]; run: () => Promise<Judged[]> }[] = [
    ...units.filter((u) => u.kind === "group").map((u) => ({ units: [u], run: () => judgeGroup(u) })),
  ];
  for (let i = 0; i < singles.length; i += SINGLES_PER_REQUEST) {
    const batch = singles.slice(i, i + SINGLES_PER_REQUEST);
    jobs.push({ units: batch, run: () => judgeSingles(batch) });
  }

  async function ask(instruction: string, rows: AssetRecord[], hints: Map<string, string[]>) {
    const parts: ImagePart[] = [];
    for (let i = 0; i < rows.length; i++) parts.push({ description: describe(i, rows[i], hints.get(rows[i].relPath) ?? []), jpeg: await o.image(rows[i]) });
    const result = await withRetry(
      () => {
        stats.requests++;
        return o.reviewer.judge(system, instruction, parts, o.signal);
      },
      { attempts: 6, baseMs: 2000, maxMs: 60_000, ...o.retry, signal: o.signal },
    );
    stats.inputTokens += result.inputTokens;
    stats.outputTokens += result.outputTokens;
    return result.verdict.items.map((it) => ({ ...it, reason: limitWords(it.reason)[0] }));
  }

  async function judgeGroup(unit: Unit): Promise<Judged[]> {
    const ranked = [...unit.rows].sort((a, b) => (b.sharpness ?? 0) - (a.sharpness ?? 0));
    const shown = ranked.slice(0, MAX_GROUP_IMAGES);
    const overflow = ranked.slice(MAX_GROUP_IMAGES);
    const items = await ask(groupInstruction(shown.length), shown, unit.hints);
    const byIndex = new Map(items.filter((v) => v.index >= 0 && v.index < shown.length).map((v) => [v.index, v]));
    const keeperIndex = [...byIndex.keys()].sort((a, b) => a - b).find((i) => byIndex.get(i)!.action === "keep") ?? 0;
    const keeperName = nameOf(shown[keeperIndex].relPath);
    const out: Judged[] = shown.map((row, i) => {
      const v = byIndex.get(i);
      const verdict: Verdict =
        i === keeperIndex
          ? makeVerdict("keep", v?.category ?? "good", v?.action === "keep" ? v.reason : "Chosen as the best of the similar shots.")
          : makeVerdict("delete", "duplicate", v?.action === "delete" ? v.reason : `Similar to ${keeperName}, which was judged the better shot.`);
      return { relPath: row.relPath, groupSig: unit.sig, verdict };
    });
    for (const row of overflow)
      out.push({
        relPath: row.relPath,
        groupSig: unit.sig,
        verdict: makeVerdict("delete", "duplicate", `One of many similar shots; less sharp than the six compared, keeper ${keeperName}.`),
      });
    return out;
  }

  async function judgeSingles(batch: Unit[]): Promise<Judged[]> {
    const rows = batch.map((u) => u.rows[0]);
    const hints = new Map(batch.flatMap((u) => [...u.hints]));
    const items = await ask(singlesInstruction(rows.length), rows, hints);
    return items
      .filter((v) => v.index >= 0 && v.index < rows.length)
      .map((v) => ({ relPath: rows[v.index].relPath, groupSig: "", verdict: makeVerdict(v.action, v.category, v.reason) }));
  }

  let next = 0;
  let doneUnits = 0;
  let fatal: unknown;
  const lane = async () => {
    while (next < jobs.length && !fatal && !o.signal.aborted) {
      const job = jobs[next++];
      try {
        const results = await job.run();
        stats.judged += results.length;
        if (results.length) await o.onResults(results);
      } catch (e) {
        if (e instanceof ProviderError && e.kind === "fatal") {
          fatal ??= e;
          stop.abort(e);
          return;
        }
        if (o.signal.aborted) return;
        stats.failedUnits += job.units.length;
        stats.errors.push(String(e instanceof Error ? e.message : e).slice(0, 300));
      }
      doneUnits += job.units.length;
      o.onProgress?.(doneUnits, units.length);
    }
  };
  await Promise.all(Array.from({ length: o.concurrency ?? 3 }, lane));
  if (fatal) throw fatal;
  return stats;
}
