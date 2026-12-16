import { describe, expect, it } from "vitest";
import { groupVerdicts, singleVerdict } from "../../src/core/heuristic";
import { DEFAULT_SETTINGS, type ReasonKey, type Verdict } from "../../src/core/types";
import { MAX_REASON_WORDS, limitWords } from "../../src/core/verdict";
import { LOCALES, detectLocale } from "../../src/ui/i18n/locales";
import { reasonText } from "../../src/ui/i18n/reason";
import { asset } from "./helpers";

const s = DEFAULT_SETTINGS;

/** One verdict per reason key, as a local run would make them. */
function everyReason(): Verdict[] {
  const group = groupVerdicts([asset("a.jpg", { sharpness: 300 }), asset("b.jpg", { sharpness: 900 })], s);
  return [
    singleVerdict(asset("v.mp4", { kind: "video", duration: 0.6 }), s),
    singleVerdict(asset("Screenshot_1.png", { hasCameraExif: false }), s),
    singleVerdict(asset("a.jpg", { brightness: 5 }), s),
    singleVerdict(asset("a.jpg", { sharpness: 10 }), s),
    singleVerdict(asset("bad.heic", { error: "decode failed" }), s),
    singleVerdict(asset("ok.jpg"), s),
    ...group.values(),
  ];
}

describe("heuristic reason codes", () => {
  it("covers every reason key", () => {
    const keys = new Set(everyReason().map((v) => v.code?.key));
    expect([...keys].sort()).toEqual(Object.keys(LOCALES.en.reason).sort() as ReasonKey[]);
  });

  it("the English dictionary words each reason exactly as it is stored", () => {
    for (const v of everyReason()) expect(reasonText(LOCALES.en, v)).toBe(v.reason);
  });

  it("carries the numbers the stored text shows", () => {
    expect(singleVerdict(asset("v.mp4", { kind: "video", duration: 0.6 }), s).code).toEqual({ key: "shortClip", params: { seconds: "0.6" } });
    const g = groupVerdicts([asset("a.jpg", { sharpness: 300 }), asset("b.jpg", { sharpness: 900 })], s);
    expect(g.get("a.jpg")!.code).toEqual({ key: "groupDuplicate", params: { keeper: "b.jpg" } });
  });

  it("every translated reason fits the 20-word cap", () => {
    for (const m of Object.values(LOCALES))
      for (const v of everyReason()) {
        const text = reasonText(m, v);
        expect(limitWords(text, MAX_REASON_WORDS)[1], text).toBe(false);
      }
  });
});

describe("reasonText", () => {
  it("shows the stored text when there is no code (AI verdicts, rows from before codes)", () => {
    expect(reasonText(LOCALES["zh-TW"], { reason: "Blurry and dark." })).toBe("Blurry and dark.");
  });

  it("words a coded reason in the given language", () => {
    expect(reasonText(LOCALES["zh-TW"], { reason: "x", code: { key: "blurry", params: { sharpness: 12 } } })).toContain("12");
    expect(reasonText(LOCALES["zh-TW"], { reason: "x", code: { key: "blurry", params: { sharpness: 12 } } })).not.toBe("x");
  });
});

describe("detectLocale", () => {
  it("prefers a saved choice", () => {
    expect(detectLocale("en", ["zh-TW"])).toBe("en");
    expect(detectLocale("zh-TW", ["en-US"])).toBe("zh-TW");
  });

  it("picks zh-TW when the preferred browser language is Chinese, English otherwise", () => {
    expect(detectLocale(null, ["zh-HK", "en"])).toBe("zh-TW");
    expect(detectLocale(null, ["en-US", "zh-TW"])).toBe("en");
    expect(detectLocale(null, ["ja-JP"])).toBe("en");
    expect(detectLocale("fr", [])).toBe("en");
  });
});
