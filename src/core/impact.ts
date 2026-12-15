/** What a settings value means for this library: counts of the items each threshold would flag,
 * computed from a compact numeric snapshot so a slider can re-count on every tick. */
import type { HeuristicRow } from "./heuristic";
import { type LinkPair, type Linkage, PAIRS_PER_LEVEL } from "./grouping";
import type { Settings } from "./types";

export const MAX_SIMILARITY = 20;

export interface ImpactSnapshot {
  /** Analysed active items (no decode error). */
  total: number;
  videos: number;
  /** Ascending. Only rows where the measurement exists, as `problems()` skips the rest. */
  sharpness: Float64Array;
  brightness: Float64Array;
  videoDurations: Float64Array;
  /** Index d: what look-alike distance d produces. Length MAX_SIMILARITY + 1. */
  lookalike: Linkage[];
}

export interface Impact {
  blurry: number;
  dark: number;
  shortVideos: number;
  groups: number;
  groupedItems: number;
}

/** Collects numbers one row at a time, so no asset records have to be kept around. */
export class SnapshotBuilder {
  private sharp: number[] = [];
  private bright: number[] = [];
  private durations: number[] = [];
  private total = 0;
  private videos = 0;
  private lookalike: Linkage[] = Array.from({ length: MAX_SIMILARITY + 1 }, () => ({ groups: 0, items: 0, pairs: [] }));

  add(row: Pick<HeuristicRow, "kind" | "error" | "duration" | "brightness" | "sharpness">): void {
    if (row.error) return;
    this.total++;
    if (row.sharpness != null) this.sharp.push(row.sharpness);
    if (row.brightness != null) this.bright.push(row.brightness);
    if (row.kind === "video") {
      this.videos++;
      if (row.duration != null) this.durations.push(row.duration);
    }
  }

  addLinkage(levels: Linkage[]): void {
    levels.forEach((l, d) => {
      this.lookalike[d].groups += l.groups;
      this.lookalike[d].items += l.items;
      const room = PAIRS_PER_LEVEL - this.lookalike[d].pairs.length;
      if (room > 0) this.lookalike[d].pairs.push(...l.pairs.slice(0, room));
    });
  }

  build(): ImpactSnapshot {
    const sorted = (xs: number[]) => Float64Array.from(xs).sort();
    return {
      total: this.total,
      videos: this.videos,
      sharpness: sorted(this.sharp),
      brightness: sorted(this.bright),
      videoDurations: sorted(this.durations),
      lookalike: this.lookalike,
    };
  }
}

/** Number of values strictly below `t` in an ascending array (binary search). */
export function countBelow(sorted: Float64Array, t: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sorted[mid] < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function impact(snap: ImpactSnapshot, s: Pick<Settings, "similarity" | "blurThreshold" | "darkThreshold" | "minVideoSeconds">): Impact {
  const d = Math.max(0, Math.min(MAX_SIMILARITY, Math.floor(s.similarity)));
  const link = snap.lookalike[d] ?? { groups: 0, items: 0, pairs: [] };
  return {
    blurry: countBelow(snap.sharpness, s.blurThreshold),
    dark: countBelow(snap.brightness, s.darkThreshold),
    shortVideos: countBelow(snap.videoDurations, s.minVideoSeconds),
    groups: link.groups,
    groupedItems: link.items,
  };
}

export interface PairPreview {
  /** "join": these become look-alikes at the new distance; "split": they stop being look-alikes;
   * "in"/"out": unchanged distance, the links that only just made it, and the nearest that just missed. */
  change: "join" | "split" | "in" | "out";
  pair: LinkPair;
}

/** Example look-alike links around a distance change, nearest the new value first. */
export function pairPreview(snap: ImpactSnapshot, saved: number, draft: number, cap = 6): PairPreview[] {
  const at = (d: number) => snap.lookalike[d]?.pairs ?? [];
  const out: PairPreview[] = [];
  const take = (d: number, change: PairPreview["change"]) => {
    for (const pair of at(d)) if (out.length < cap) out.push({ change, pair });
  };
  if (draft > saved) for (let d = draft; d > saved; d--) take(d, "join");
  else if (draft < saved) for (let d = draft + 1; d <= saved; d++) take(d, "split");
  else {
    // The nearest levels that have links at all: the loosest that made it, the tightest that missed.
    let inside = saved;
    while (inside >= 0 && !at(inside).length) inside--;
    let outside = saved + 1;
    while (outside <= MAX_SIMILARITY && !at(outside).length) outside++;
    const half = Math.ceil(cap / 2);
    if (inside >= 0) for (const pair of at(inside).slice(0, half)) out.push({ change: "in", pair });
    if (outside <= MAX_SIMILARITY) take(outside, "out");
  }
  return out;
}
