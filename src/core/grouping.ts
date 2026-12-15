import { type HashWords, hammingWords, hashWords } from "./features";
import type { AssetRecord, Kind } from "./types";

export interface GroupItem {
  relPath: string;
  day: string;
  kind: Kind;
  /** One pHash for photos, one per sampled frame for videos. */
  hashes: string[];
}

/** The hashes an asset is compared by: its pHash, or every sampled frame for a video. */
export function groupItemOf(r: Pick<AssetRecord, "relPath" | "day" | "kind" | "phash" | "frameHashes">): GroupItem {
  return { relPath: r.relPath, day: r.day, kind: r.kind, hashes: r.kind === "video" ? (r.frameHashes ?? []) : r.phash ? [r.phash] : [] };
}

/**
 * Groups of relPaths (size > 1) that were taken on the same day and look alike. Linking is
 * transitive (union-find), so a slow pan can chain A~B~C even when A and C differ; that is
 * the burst the user wants to thin out. Photos and videos are never compared.
 */
export function cluster(items: GroupItem[], maxDistance: number): string[][] {
  const groups: string[][] = [];
  for (const bucket of buckets(items)) {
    const uf = unionFind(bucket.length);
    const words = bucket.map((it) => it.hashes.map(hashWords));
    for (let i = 0; i < bucket.length; i++)
      for (let j = i + 1; j < bucket.length; j++)
        if (distance(words[i], words[j]) <= maxDistance) uf.union(i, j);
    const members = new Map<number, string[]>();
    bucket.forEach((it, i) => {
      const r = uf.find(i);
      let m = members.get(r);
      if (!m) members.set(r, (m = []));
      m.push(it.relPath);
    });
    for (const m of members.values()) if (m.length > 1) groups.push(m.sort());
  }
  return groups.sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

export interface LinkPair {
  a: string;
  b: string;
  /** Exact distance; videos average over frames, so it can be fractional. */
  distance: number;
}

export interface Linkage {
  groups: number;
  items: number;
  /** Examples of links that first join two groups at this level: the shots this distance pulls together. */
  pairs: LinkPair[];
}

/** Examples kept per level; enough to show, small enough to hold for every level. */
export const PAIRS_PER_LEVEL = 4;

/**
 * What `cluster(items, d)` would produce, counted, for every integer d in 0..maxDistance, from one
 * pass: pair links are sorted by distance and merged in order (Kruskal), and the totals are read off
 * after each level. Lets the settings slider preview every position without re-clustering.
 */
export function linkageByDistance(items: GroupItem[], maxDistance: number): Linkage[] {
  const out: Linkage[] = Array.from({ length: maxDistance + 1 }, () => ({ groups: 0, items: 0, pairs: [] }));
  for (const bucket of buckets(items)) {
    const words = bucket.map((it) => it.hashes.map(hashWords));
    const edges: [number, number, number, number][] = [];
    for (let i = 0; i < bucket.length; i++)
      for (let j = i + 1; j < bucket.length; j++) {
        // `cluster` links on distance <= d with integer d, i.e. ceil(distance) <= d.
        const dist = distance(words[i], words[j]);
        const level = Math.ceil(dist);
        if (level <= maxDistance) edges.push([level, i, j, dist]);
      }
    edges.sort((a, b) => a[0] - b[0] || a[3] - b[3]);
    const uf = unionFind(bucket.length);
    let groups = 0;
    let grouped = 0;
    let e = 0;
    for (let d = 0; d <= maxDistance; d++) {
      for (; e < edges.length && edges[e][0] === d; e++) {
        const a = uf.find(edges[e][1]);
        const b = uf.find(edges[e][2]);
        if (a === b) continue;
        const sa = uf.size[a];
        const sb = uf.size[b];
        // Each side was either a group (size > 1) or a lone item; the merge leaves one group.
        groups += 1 - (sa > 1 ? 1 : 0) - (sb > 1 ? 1 : 0);
        grouped += (sa > 1 ? 0 : 1) + (sb > 1 ? 0 : 1);
        uf.union(a, b);
        if (out[d].pairs.length < PAIRS_PER_LEVEL)
          out[d].pairs.push({ a: bucket[edges[e][1]].relPath, b: bucket[edges[e][2]].relPath, distance: edges[e][3] });
      }
      out[d].groups += groups;
      out[d].items += grouped;
    }
  }
  return out;
}

/** Items that can be compared at all: same day, and photos never against videos. */
function buckets(items: GroupItem[]): GroupItem[][] {
  const out = new Map<string, GroupItem[]>();
  for (const it of items) {
    if (!it.day || !it.hashes.length) continue;
    const k = `${it.day}|${it.kind === "video" ? "video" : "photo"}`;
    let b = out.get(k);
    if (!b) out.set(k, (b = []));
    b.push(it);
  }
  return [...out.values()];
}

function unionFind(n: number) {
  const parent = Array.from({ length: n }, (_, i) => i);
  const size = new Array<number>(n).fill(1);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (i: number, j: number): void => {
    const a = find(i);
    const b = find(j);
    if (a === b) return;
    parent[a] = b;
    size[b] += size[a];
  };
  return { find, union, size };
}

/** Videos compare frame-by-position and average: matching on the closest single pair would
 * merge any two clips that both open on a black or blurry frame. */
function distance(a: HashWords[], b: HashWords[]): number {
  if (a.length === b.length) {
    let s = 0;
    for (let i = 0; i < a.length; i++) s += hammingWords(a[i], b[i]);
    return s / a.length;
  }
  let best = Infinity;
  for (const x of a) for (const y of b) best = Math.min(best, hammingWords(x, y));
  return best;
}

/** Identity of a group's membership, so a verdict made against one set of look-alikes is
 * not reused after a rescan changes the set. Synchronous (cyrb53 ×2), not cryptographic. */
export function groupSignature(relPaths: string[]): string {
  const text = [...relPaths].sort().join("|");
  return cyrb53(text, 1).toString(16).padStart(14, "0") + cyrb53(text, 7).toString(16).padStart(14, "0");
}

function cyrb53(str: string, seed: number): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
