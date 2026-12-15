import { describe, expect, it } from "vitest";
import { effectiveVerdicts, finalAction, pendingUnits, doneKey } from "../../src/core/effective";
import { groupVerdicts, singleVerdict } from "../../src/core/heuristic";
import { DEFAULT_SETTINGS, type VerdictRecord } from "../../src/core/types";
import { asset } from "./helpers";
import { limitWords } from "../../src/core/verdict";


const s = DEFAULT_SETTINGS;

describe("limitWords", () => {
  it("keeps short text and cuts long text at 20 words", () => {
    expect(limitWords("one two")).toEqual(["one two", false]);
    const [cut, wasCut] = limitWords(Array.from({ length: 25 }, (_, i) => `w${i}`).join(" "));
    expect(wasCut).toBe(true);
    expect(cut.split(" ")).toHaveLength(20);
    expect(cut.endsWith("w19…")).toBe(true);
  });

  it("counts each CJK character as a word", () => {
    const [cut, wasCut] = limitWords("這張照片對焦模糊而且曝光不足建議刪除保留另一張比較清楚的");
    expect(wasCut).toBe(true);
    expect(cut).toBe("這張照片對焦模糊而且曝光不足建議刪除保留…");
  });
});

describe("heuristics", () => {
  it("flags blur, darkness, short clips and screenshots", () => {
    expect(singleVerdict(asset("a.jpg", { sharpness: 10 }), s).category).toBe("blurry");
    expect(singleVerdict(asset("a.jpg", { brightness: 5 }), s).category).toBe("dark");
    expect(singleVerdict(asset("v.mp4", { kind: "video", duration: 0.6 }), s).category).toBe("accidental");
    expect(singleVerdict(asset("Screenshot_1.png", { hasCameraExif: false }), s).category).toBe("screenshot");
    expect(singleVerdict(asset("ok.jpg"), s)).toMatchObject({ action: "keep", category: "good" });
    expect(singleVerdict(asset("bad.heic", { error: "decode failed" }), s)).toMatchObject({ action: "keep", category: "other" });
  });

  it("keeps the sharpest clean member of a group", () => {
    const v = groupVerdicts([asset("a.jpg", { sharpness: 300 }), asset("b.jpg", { sharpness: 900 }), asset("c.jpg", { sharpness: 2000, brightness: 3 })], s);
    expect(v.get("b.jpg")!.action).toBe("keep");
    expect(v.get("a.jpg")).toMatchObject({ action: "delete", category: "duplicate" });
    expect(v.get("c.jpg")!.action).toBe("delete");
  });
});

const rec = (relPath: string, source: VerdictRecord["source"], action: VerdictRecord["action"], groupSig = ""): VerdictRecord =>
  ({ relPath, source, action, category: "good", reason: "r", model: "", groupSig, createdAt: "" });

describe("verdict precedence", () => {
  it("lets AI beat heuristics, newer beat older, and ignores stale group signatures", () => {
    const best = effectiveVerdicts(
      [rec("a", "heuristic", "delete"), rec("a", "gemini", "keep"), rec("a", "heuristic", "delete"),
       rec("b", "claude", "keep", "OLD"), rec("b", "heuristic", "delete", "NEW")],
      (p) => (p === "b" ? "NEW" : ""),
    );
    expect(best.get("a")).toMatchObject({ source: "gemini", action: "keep" });
    expect(best.get("b")).toMatchObject({ source: "heuristic", action: "delete" });
  });

  it("lets your decision win over the suggestion", () => {
    expect(finalAction("keep", rec("a", "gemini", "delete"))).toEqual({ action: "keep", decidedBy: "you" });
    expect(finalAction(undefined, rec("a", "gemini", "delete"))).toEqual({ action: "delete", decidedBy: "suggestion" });
    expect(finalAction(undefined, undefined).action).toBe("keep");
  });
});

describe("pendingUnits", () => {
  const assets = [asset("g1.jpg"), asset("g2.jpg"), asset("ok.jpg"), asset("blur.jpg", { sharpness: 1 })];
  const groups = [{ sig: "S", day: "2024-05-01", kind: "photo" as const, members: ["g1.jpg", "g2.jpg"] }];

  it("re-sends a whole group when one member is pending, and respects scope", () => {
    const units = pendingUnits(assets, groups, new Set([doneKey("g1.jpg", "S")]), s, "all");
    expect(units.map((u) => [u.kind, u.rows.map((r) => r.relPath)])).toEqual([
      ["group", ["g1.jpg", "g2.jpg"]], ["single", ["ok.jpg"]], ["single", ["blur.jpg"]],
    ]);
    const flagged = pendingUnits(assets, groups, new Set(), s, "flagged");
    expect(flagged.filter((u) => u.kind === "single").map((u) => u.rows[0].relPath)).toEqual(["blur.jpg"]);
  });

  it("returns nothing once everything is done", () => {
    const done = new Set([doneKey("g1.jpg", "S"), doneKey("g2.jpg", "S"), doneKey("ok.jpg", ""), doneKey("blur.jpg", "")]);
    expect(pendingUnits(assets, groups, done, s, "all")).toEqual([]);
  });
});
