import { describe, expect, it } from "vitest";
import { cluster, groupSignature } from "../../src/core/grouping";

const H0 = "0000000000000000";
const H3 = "0000000000000007"; // 3 bits from H0
const H6 = "000000000000003f"; // 3 bits from H3, 6 from H0
const FAR = "ffffffffffff0000";

describe("cluster", () => {
  it("groups same-day look-alikes transitively", () => {
    const groups = cluster(
      [
        { relPath: "a", day: "2024-05-01", kind: "photo", hashes: [H0] },
        { relPath: "b", day: "2024-05-01", kind: "photo", hashes: [H3] },
        { relPath: "c", day: "2024-05-01", kind: "live", hashes: [H6] },
        { relPath: "d", day: "2024-05-01", kind: "photo", hashes: [FAR] },
      ],
      4,
    );
    expect(groups).toEqual([["a", "b", "c"]]);
  });

  it("never merges different days or photos with videos", () => {
    const groups = cluster(
      [
        { relPath: "a", day: "2024-05-01", kind: "photo", hashes: [H0] },
        { relPath: "b", day: "2024-05-02", kind: "photo", hashes: [H0] },
        { relPath: "v", day: "2024-05-01", kind: "video", hashes: [H0, H0, H0] },
      ],
      8,
    );
    expect(groups).toEqual([]);
  });

  it("compares video frames by position, not by closest pair", () => {
    const groups = cluster(
      [
        { relPath: "v1", day: "d", kind: "video", hashes: [H0, FAR, FAR] },
        { relPath: "v2", day: "d", kind: "video", hashes: [H0, H0, H0] },
      ],
      8,
    );
    expect(groups).toEqual([]);
  });

  it("signs membership independent of order", () => {
    expect(groupSignature(["b", "a"])).toBe(groupSignature(["a", "b"]));
    expect(groupSignature(["a", "b"])).not.toBe(groupSignature(["a", "c"]));
  });
});
