import { describe, expect, it } from "vitest";
import { discover, parseSidecarName } from "../../src/core/discover";
import type { FileEntry } from "../../src/core/types";

const files = (...names: string[]): FileEntry[] => names.map((relPath) => ({ relPath, size: 1, lastModified: 0 }));
const byPath = (names: string[]) => new Map(discover(files(...names)).map((a) => [a.relPath, a]));

describe("parseSidecarName", () => {
  it.each([
    ["IMG_1.jpg.json", ["IMG_1.jpg", 0]],
    ["IMG_1.jpg.supplemental-metadata.json", ["IMG_1.jpg", 0]],
    ["IMG_1.jpg.supplemental-met.json", ["IMG_1.jpg", 0]],
    ["IMG_1.jpg.s.json", ["IMG_1.jpg", 0]],
    ["IMG_1.jpg(1).json", ["IMG_1.jpg", 1]],
    ["IMG_1.jpg.supplemental-metadata(2).json", ["IMG_1.jpg", 2]],
    ["metadata.json", ["metadata", 0]],
  ])("%s", (sidecar, expected) => {
    expect(parseSidecarName(sidecar)).toEqual(expected);
  });
});

describe("discover", () => {
  it("makes sidecars companions, including the (1) numbering swap", () => {
    const a = byPath([
      "a/IMG_1.jpg", "a/IMG_1.jpg.supplemental-metadata.json",
      "a/IMG_2.jpg", "a/IMG_2.jpg.json",
      "a/IMG_1(1).jpg", "a/IMG_1.jpg.supplemental-metadata(1).json",
      "a/metadata.json",
    ]);
    expect(a.get("a/IMG_1.jpg")!.companions).toEqual(["a/IMG_1.jpg.supplemental-metadata.json"]);
    expect(a.get("a/IMG_2.jpg")!.companions).toEqual(["a/IMG_2.jpg.json"]);
    expect(a.get("a/IMG_1(1).jpg")!.companions).toEqual(["a/IMG_1.jpg.supplemental-metadata(1).json"]);
    expect(a.size).toBe(3);
  });

  it("matches a truncated long name by prefix", () => {
    const long = "PXL_20240501_101500123.NIGHT.PORTRAIT-01.COVER.jpg";
    const sidecar = long.slice(0, 46) + ".json";
    const [asset] = discover(files(long, sidecar));
    expect(asset.companions).toEqual([sidecar]);
  });

  it("pairs a Live Photo clip and both sidecars", () => {
    const [asset, ...rest] = discover(
      files("IMG_9.HEIC", "IMG_9.MP4", "IMG_9.HEIC.supplemental-metadata.json", "IMG_9.MP4.supplemental-metadata.json"),
    );
    expect(rest).toEqual([]);
    expect(asset.kind).toBe("live");
    expect(asset.relPath).toBe("IMG_9.HEIC");
    expect([...asset.companions].sort()).toEqual([
      "IMG_9.HEIC.supplemental-metadata.json", "IMG_9.MP4", "IMG_9.MP4.supplemental-metadata.json",
    ]);
  });

  it("lets an -edited copy read the original's sidecar without owning it", () => {
    const a = byPath(["IMG_3.jpg", "IMG_3-edited.jpg", "IMG_3.jpg.json"]);
    expect(a.get("IMG_3.jpg")!.companions).toEqual(["IMG_3.jpg.json"]);
    expect(a.get("IMG_3-edited.jpg")!.companions).toEqual([]);
    expect(a.get("IMG_3-edited.jpg")!.metadataSidecar).toBe("IMG_3.jpg.json");
  });

  it("skips hidden entries and non-media, keeps standalone videos", () => {
    const assets = discover(files("VID.mp4", ".hidden/IMG.jpg", ".DS_Store", "notes.txt"));
    expect(assets.map((a) => [a.relPath, a.kind])).toEqual([["VID.mp4", "video"]]);
  });

  it("ignores a localized album metadata file (Takeout zh-TW)", () => {
    const a = byPath(["Google 相簿/底片/000403720002.jpg", "Google 相簿/底片/000403720002.jpg.supplemental-metadata.json", "Google 相簿/底片/中繼資料.json"]);
    expect(a.size).toBe(1);
    expect(a.get("Google 相簿/底片/000403720002.jpg")!.companions).toEqual(["Google 相簿/底片/000403720002.jpg.supplemental-metadata.json"]);
  });

  it("carries size and lastModified from the listing", () => {
    const [a] = discover([{ relPath: "x/IMG.jpg", size: 42, lastModified: 7 }]);
    expect([a.size, a.lastModified]).toEqual([42, 7]);
  });
});
