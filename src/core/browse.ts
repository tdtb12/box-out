import type { Action } from "./types";

export interface Browsable {
  day: string;
  final: Action;
  decision: Action | null;
}

export interface DayRow {
  kind: "day";
  day: string;
  /** Index in `BrowseModel.items` of the day's first item. */
  start: number;
  count: number;
  keep: number;
  del: number;
  /** Items in the day with a manual decision. */
  marked: number;
}

export interface CardRow {
  kind: "cards";
  /** Half-open range into `BrowseModel.items`. */
  start: number;
  end: number;
  header: DayRow;
}

export type BrowseRow = DayRow | CardRow;

export interface BrowseModel<T> {
  /** The input regrouped by day; grid positions, focus and the viewer all index into this. */
  items: T[];
  rows: BrowseRow[];
  /** `rows.length + 1` pixel offsets: row `r` spans `[offsets[r], offsets[r + 1])`. */
  offsets: Float64Array;
  /** Row index of each item in `items`. */
  rowOf: Int32Array;
}

/**
 * Lays out a day-grouped card grid as fixed-height rows (a header row per day, then rows of
 * `cols` cards), so a 100k-item library virtualizes without measuring anything. Days keep
 * the order of their first item, so a list sorted by capture time stays oldest-first even if
 * a few items' day strings are out of sequence (e.g. time-zone edge cases).
 */
export function buildBrowse<T extends Browsable>(input: readonly T[], cols: number, headerHeight: number, rowHeight: number): BrowseModel<T> {
  const byDay = new Map<string, T[]>();
  for (const it of input) {
    let d = byDay.get(it.day);
    if (!d) byDay.set(it.day, (d = []));
    d.push(it);
  }
  const items: T[] = [];
  const rows: BrowseRow[] = [];
  const offsetList = [0];
  const rowOf = new Int32Array(input.length);
  for (const [day, members] of byDay) {
    const header: DayRow = { kind: "day", day, start: items.length, count: members.length, keep: 0, del: 0, marked: 0 };
    for (const m of members) {
      if (m.final === "delete") header.del++;
      else header.keep++;
      if (m.decision) header.marked++;
    }
    rows.push(header);
    offsetList.push(offsetList[offsetList.length - 1] + headerHeight);
    const base = items.length;
    // A loop, not push(...members): spreading 100k arguments overflows the call stack.
    for (const m of members) items.push(m);
    for (let s = 0; s < members.length; s += cols) {
      const start = base + s;
      const end = Math.min(base + members.length, start + cols);
      rowOf.fill(rows.length, start, end);
      rows.push({ kind: "cards", start, end, header });
      offsetList.push(offsetList[offsetList.length - 1] + rowHeight);
    }
  }
  return { items, rows, offsets: Float64Array.from(offsetList), rowOf };
}

export type Move = "left" | "right" | "up" | "down" | "home" | "end";

/** Next focused item. Left/right run through the whole list across days. In the grid, up/down
 * keep the column, landing on the last card when the target row is shorter; in the single-line
 * strip they jump by day (up first returns to the start of the current day). */
export function moveFocus(model: BrowseModel<unknown>, index: number, move: Move, layout: "grid" | "strip" = "grid"): number {
  const n = model.items.length;
  if (!n) return 0;
  const i = Math.min(Math.max(0, index), n - 1);
  if (move === "left") return Math.max(0, i - 1);
  if (move === "right") return Math.min(n - 1, i + 1);
  if (move === "home") return 0;
  if (move === "end") return n - 1;
  const r = model.rowOf[i];
  const row = model.rows[r] as CardRow;
  if (layout === "strip") {
    const day = row.header;
    if (move === "down") return day.start + day.count < n ? day.start + day.count : i;
    if (i > day.start) return day.start;
    return day.start > 0 ? (model.rows[model.rowOf[day.start - 1]] as CardRow).header.start : i;
  }
  const step = move === "up" ? -1 : 1;
  for (let t = r + step; t >= 0 && t < model.rows.length; t += step) {
    const target = model.rows[t];
    if (target.kind === "cards") return Math.min(target.start + (i - row.start), target.end - 1);
  }
  return i;
}

export interface StripModel {
  /** Left to right: a day's splice marker, then its frames as indexes into `BrowseModel.items`. */
  segments: (DayRow | number)[];
  /** `segments.length + 1` pixel offsets along the strip. */
  offsets: Float64Array;
  /** Segment of each item. */
  segOf: Int32Array;
  /** The day a segment belongs to, for the pinned day label. */
  dayAt(segment: number): DayRow;
}

/** Lays the same day-ordered items out as one horizontal filmstrip, for horizontal virtualization. */
export function buildStrip(model: BrowseModel<unknown>, spliceWidth: number, frameWidth: number): StripModel {
  const segments: (DayRow | number)[] = [];
  const offsetList = [0];
  const segOf = new Int32Array(model.items.length);
  for (const r of model.rows) {
    if (r.kind !== "day") continue;
    segments.push(r);
    offsetList.push(offsetList[offsetList.length - 1] + spliceWidth);
    for (let i = r.start; i < r.start + r.count; i++) {
      segOf[i] = segments.length;
      segments.push(i);
      offsetList.push(offsetList[offsetList.length - 1] + frameWidth);
    }
  }
  const dayAt = (s: number): DayRow => {
    const seg = segments[s];
    return typeof seg === "number" ? (model.rows[model.rowOf[seg]] as CardRow).header : seg;
  };
  return { segments, offsets: Float64Array.from(offsetList), segOf, dayAt };
}

/** A frame's number within its day, as printed on the card: 0 → "01". */
export function frameCode(indexInDay: number): string {
  return String(indexInDay + 1).padStart(2, "0");
}
