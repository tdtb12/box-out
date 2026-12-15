import { hints, problems, type HeuristicRow } from "./heuristic";
import type { Action, AssetRecord, GroupRecord, Settings, Source, VerdictRecord } from "./types";

/**
 * The verdict shown for each asset. A verdict made against a different set of look-alikes
 * is stale and ignored. Among the rest, AI verdicts outrank heuristic ones, and newer
 * outranks older within a rank: heuristics re-run on every scan and must not bury an AI
 * verdict. `records` must be in insertion order.
 */
export function effectiveVerdicts(records: Iterable<VerdictRecord>, sigOf: (relPath: string) => string): Map<string, VerdictRecord> {
  const best = new Map<string, VerdictRecord>();
  for (const r of records) considerVerdict(best, r, sigOf(r.relPath));
  return best;
}

/** One step of effectiveVerdicts, for callers that stream records from storage. */
export function considerVerdict(best: Map<string, VerdictRecord>, r: VerdictRecord, currentSig: string): void {
  if (r.groupSig !== currentSig) return;
  const cur = best.get(r.relPath);
  if (!cur || r.source !== "heuristic" || cur.source === "heuristic") best.set(r.relPath, r);
}

export interface FinalAction {
  action: Action;
  decidedBy: "you" | "suggestion";
}

/** What Apply would do: your decision when you made one, else the shown suggestion, else keep. */
export function finalAction(decision: Action | undefined, shown: VerdictRecord | undefined): FinalAction {
  if (decision) return { action: decision, decidedBy: "you" };
  return { action: shown?.action ?? "keep", decidedBy: "suggestion" };
}

/** What a reviewer judges at once: a look-alike group, or a single asset. */
export interface Unit {
  kind: "group" | "single";
  rows: AssetRecord[];
  sig: string;
  hints: Map<string, string[]>;
}

/**
 * Units with at least one asset lacking a current verdict from (source, model). A whole
 * group is re-sent when any member is pending, because the keeper choice only makes sense
 * with every look-alike in view.
 */
export function pendingUnits(
  assets: AssetRecord[],
  groups: GroupRecord[],
  done: Set<string>, // `${relPath}\0${groupSig}` judged by this (source, model)
  s: Settings,
  scope: "all" | "flagged",
): Unit[] {
  const byPath = new Map(assets.map((a) => [a.relPath, a]));
  const sigOf = new Map<string, string>();
  for (const g of groups) for (const m of g.members) sigOf.set(m, g.sig);
  const pending = (p: string) => !done.has(`${p}\u0000${sigOf.get(p) ?? ""}`);
  const hintsFor = (rows: HeuristicRow[]) => new Map(rows.map((r) => [r.relPath, hints(r, s)]));

  const units: Unit[] = [];
  const grouped = new Set<string>();
  for (const g of groups) {
    g.members.forEach((m) => grouped.add(m));
    const rows = g.members.map((m) => byPath.get(m)).filter((r): r is AssetRecord => !!r && !r.error && r.state === "active");
    if (rows.length > 1 && rows.some((r) => pending(r.relPath))) units.push({ kind: "group", rows, sig: g.sig, hints: hintsFor(rows) });
  }
  for (const a of assets) {
    if (grouped.has(a.relPath) || a.error || a.state !== "active" || !pending(a.relPath)) continue;
    if (scope === "flagged" && !problems(a, s).length) continue;
    units.push({ kind: "single", rows: [a], sig: "", hints: hintsFor([a]) });
  }
  return units;
}

export function doneKey(relPath: string, groupSig: string): string {
  return `${relPath}\u0000${groupSig}`;
}

export function isAiSource(source: Source): boolean {
  return source !== "heuristic";
}
