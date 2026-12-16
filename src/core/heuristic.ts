/** Free local verdicts. They always run first and stay the fallback wherever no AI verdict
 * exists, so every asset always has a suggestion. */
import { isScreenshot, screenshotSignals } from "./features";
import { type AssetRecord, type Category, type ReasonCode, type Settings, type Verdict, extOf, nameOf } from "./types";
import { verdict } from "./verdict";

export type HeuristicRow = Pick<
  AssetRecord,
  "relPath" | "kind" | "error" | "duration" | "width" | "height" | "hasCameraExif" | "brightness" | "sharpness"
>;

/** [category, English reason, reason code] for each local problem, most decisive first. */
export function problems(row: HeuristicRow, s: Settings): [Category, string, ReasonCode][] {
  const found: [Category, string, ReasonCode][] = [];
  if (row.error) return found;
  if (row.kind === "video" && row.duration != null && row.duration < s.minVideoSeconds) {
    const seconds = row.duration.toFixed(1);
    found.push(["accidental", `Very short clip (${seconds}s); probably recorded by accident.`, { key: "shortClip", params: { seconds } }]);
  }
  const signals = screenshotSignals(nameOf(row.relPath), extOf(row.relPath), row.width ?? 0, row.height ?? 0, row.hasCameraExif);
  if (isScreenshot(signals))
    found.push(["screenshot", "Looks like a screenshot: screenshot name or screen-shaped image without camera data.", { key: "screenshot" }]);
  if (row.brightness != null && row.brightness < s.darkThreshold) {
    const brightness = row.brightness.toFixed(0);
    found.push(["dark", `Almost completely dark (brightness ${brightness}/255); likely a pocket or covered-lens shot.`, { key: "dark", params: { brightness } }]);
  }
  if (row.sharpness != null && row.sharpness < s.blurThreshold) {
    const sharpness = row.sharpness.toFixed(0);
    found.push(["blurry", `Very little fine detail (sharpness ${sharpness}); likely out of focus or shaken.`, { key: "blurry", params: { sharpness } }]);
  }
  return found;
}

/** Plain-language local measurements handed to AI reviewers as context. */
export function hints(row: HeuristicRow, s: Settings): string[] {
  const out = problems(row, s).map(([c, r]) => `${c}: ${r}`);
  if (row.sharpness != null) out.push(`sharpness=${row.sharpness.toFixed(0)} (blur threshold ${s.blurThreshold.toFixed(0)})`);
  if (row.brightness != null) out.push(`brightness=${row.brightness.toFixed(0)}/255`);
  return out;
}

export function singleVerdict(row: HeuristicRow, s: Settings): Verdict {
  if (row.error) return verdict("keep", "other", "Could not be decoded here; check it by hand before deciding.", { key: "undecodable" });
  const found = problems(row, s);
  if (found.length) return verdict("delete", found[0][0], found[0][1], found[0][2]);
  return verdict("keep", "good", "No local problems found: sharp enough and well exposed.", { key: "good" });
}

export function keeperScore(row: HeuristicRow, s: Settings): number {
  const score = row.sharpness ?? 0;
  return problems(row, s).length ? score * 0.1 : score;
}

export function groupVerdicts(rows: HeuristicRow[], s: Settings): Map<string, Verdict> {
  let keeper = rows[0];
  for (const r of rows.slice(1)) {
    const a = keeperScore(r, s);
    const b = keeperScore(keeper, s);
    if (a > b || (a === b && r.relPath < keeper.relPath)) keeper = r;
  }
  const out = new Map<string, Verdict>();
  out.set(keeper.relPath, verdict("keep", "good", `Best of ${rows.length} similar shots from this day: the sharpest and cleanest.`, {
    key: "groupKeeper",
    params: { count: rows.length },
  }));
  for (const r of rows)
    if (r.relPath !== keeper.relPath)
      out.set(r.relPath, verdict("delete", "duplicate", `Near-duplicate of ${nameOf(keeper.relPath)} from the same day, which is sharper.`, {
          key: "groupDuplicate",
          params: { keeper: nameOf(keeper.relPath) },
        }));
  return out;
}
