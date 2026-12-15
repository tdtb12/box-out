import { describe, expect, it } from "vitest";
import { type GroupItem, PAIRS_PER_LEVEL, cluster, linkageByDistance } from "../../src/core/grouping";
import { problems } from "../../src/core/heuristic";
import { MAX_SIMILARITY, SnapshotBuilder, countBelow, impact, pairPreview } from "../../src/core/impact";
import { DEFAULT_SETTINGS } from "../../src/core/types";
import { asset } from "./helpers";

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

function hex16(r: () => number, base: bigint, flips: number): string {
  let h = base;
  for (let i = 0; i < flips; i++) h ^= 1n << BigInt(Math.floor(r() * 64));
  return h.toString(16).padStart(16, "0");
}

function randomItems(seed: number, n: number): GroupItem[] {
  const r = rng(seed);
  const bases = [0n, 0xffffffff00000000n, 0x0f0f0f0f0f0f0f0fn];
  const items: GroupItem[] = [];
  for (let i = 0; i < n; i++) {
    const base = bases[Math.floor(r() * bases.length)];
    const day = `2024-05-0${1 + Math.floor(r() * 2)}`;
    if (r() < 0.3) {
      // Videos: three frames, so averaged distances are fractional.
      items.push({ relPath: `v${i}`, day, kind: "video", hashes: [0, 1, 2].map(() => hex16(r, base, Math.floor(r() * 12))) });
    } else {
      items.push({ relPath: `p${i}`, day, kind: r() < 0.2 ? "live" : "photo", hashes: [hex16(r, base, Math.floor(r() * 14))] });
    }
  }
  return items;
}

describe("linkageByDistance", () => {
  it("matches cluster() at every distance", () => {
    for (const seed of [1, 2, 3, 42]) {
      const items = randomItems(seed, 60);
      const levels = linkageByDistance(items, MAX_SIMILARITY);
      expect(levels).toHaveLength(MAX_SIMILARITY + 1);
      // The fixture must exercise merging, not compare zeros.
      expect(levels[MAX_SIMILARITY].items).toBeGreaterThan(levels[2].items);
      expect(levels[8].groups).toBeGreaterThan(1);
      for (let d = 0; d <= MAX_SIMILARITY; d++) {
        const groups = cluster(items, d);
        expect({ groups: levels[d].groups, items: levels[d].items }, `seed ${seed}, d ${d}`).toEqual({ groups: groups.length, items: groups.reduce((s, g) => s + g.length, 0) });
      }
    }
  });

  it("keeps example pairs that first join at their level", () => {
    for (const seed of [1, 2, 3, 42]) {
      const items = randomItems(seed, 60);
      const levels = linkageByDistance(items, MAX_SIMILARITY);
      const together = (d: number, a: string, b: string) => cluster(items, d).some((g) => g.includes(a) && g.includes(b));
      let seen = 0;
      levels.forEach((l, d) => {
        expect(l.pairs.length).toBeLessThanOrEqual(PAIRS_PER_LEVEL);
        for (const p of l.pairs) {
          seen++;
          expect(Math.ceil(p.distance)).toBe(d);
          expect(together(d, p.a, p.b), `${p.a}~${p.b} at ${d}`).toBe(true);
          if (d > 0) expect(together(d - 1, p.a, p.b), `${p.a}~${p.b} before ${d}`).toBe(false);
        }
      });
      expect(seen).toBeGreaterThan(4);
    }
  });

  it("is monotone: a looser distance never groups fewer items", () => {
    const levels = linkageByDistance(randomItems(7, 80), MAX_SIMILARITY);
    for (let d = 1; d <= MAX_SIMILARITY; d++) expect(levels[d].items).toBeGreaterThanOrEqual(levels[d - 1].items);
  });
});

describe("countBelow", () => {
  it("counts strictly below the threshold", () => {
    const xs = Float64Array.from([1, 2, 2, 3, 5]);
    expect(countBelow(xs, 0)).toBe(0);
    expect(countBelow(xs, 2)).toBe(1);
    expect(countBelow(xs, 2.5)).toBe(3);
    expect(countBelow(xs, 99)).toBe(5);
  });
});

describe("impact", () => {
  it("agrees with problems() per category", () => {
    const rows = [
      asset("a.jpg", { sharpness: 59, brightness: 21 }),
      asset("b.jpg", { sharpness: 60, brightness: 22 }), // exactly at default thresholds: not flagged
      asset("c.jpg", { sharpness: 10, brightness: null }),
      asset("d.jpg", { sharpness: 5, brightness: 5, error: "decode" }), // errors are never flagged
      asset("v.mp4", { kind: "video", duration: 1.2, sharpness: 200, brightness: 100 }),
      asset("w.mp4", { kind: "video", duration: 1.5, sharpness: 200, brightness: 100 }),
    ];
    const b = new SnapshotBuilder();
    rows.forEach((r) => b.add(r));
    const snap = b.build();
    for (const s of [DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, blurThreshold: 300, darkThreshold: 150, minVideoSeconds: 2 }]) {
      const count = (c: string) => rows.filter((r) => problems(r, s).some(([cat]) => cat === c)).length;
      const got = impact(snap, s);
      expect(got.blurry).toBe(count("blurry"));
      expect(got.dark).toBe(count("dark"));
      expect(got.shortVideos).toBe(count("accidental"));
    }
    expect(snap.total).toBe(5);
    expect(snap.videos).toBe(2);
  });
});

describe("pairPreview", () => {
  const b = new SnapshotBuilder();
  b.addLinkage(linkageByDistance(randomItems(3, 80), MAX_SIMILARITY));
  const snap = b.build();
  const levelOf = (p: { pair: { distance: number } }) => Math.ceil(p.pair.distance);

  it("raising shows links that join in (saved, draft], nearest the new value first", () => {
    const got = pairPreview(snap, 4, 12, 50);
    expect(got.length).toBeGreaterThan(0);
    expect(got.every((p) => p.change === "join" && levelOf(p) > 4 && levelOf(p) <= 12)).toBe(true);
    const lv = got.map(levelOf);
    expect(lv).toEqual([...lv].sort((x, y) => y - x));
  });

  it("lowering shows links that split in (draft, saved], nearest the new value first", () => {
    const got = pairPreview(snap, 12, 4, 50);
    expect(got.length).toBeGreaterThan(0);
    expect(got.every((p) => p.change === "split" && levelOf(p) > 4 && levelOf(p) <= 12)).toBe(true);
    const lv = got.map(levelOf);
    expect(lv).toEqual([...lv].sort((x, y) => x - y));
  });

  it("unchanged shows the loosest links in and the tightest just out", () => {
    const got = pairPreview(snap, 8, 8);
    const ins = got.filter((p) => p.change === "in").map(levelOf);
    const outs = got.filter((p) => p.change === "out").map(levelOf);
    expect(ins.length && outs.length).toBeTruthy();
    expect(Math.max(...ins)).toBeLessThanOrEqual(8);
    expect(Math.min(...outs)).toBeGreaterThan(8);
    expect(got.length).toBeLessThanOrEqual(6);
  });
});
