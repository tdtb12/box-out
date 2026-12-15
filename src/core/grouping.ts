import { type HashWords, hammingWords, hashWords } from "./features";
import type { Kind } from "./types";

export interface GroupItem {
  relPath: string;
  day: string;
  kind: Kind;
  /** One pHash for photos, one per sampled frame for videos. */
  hashes: string[];
}

/**
 * Groups of relPaths (size > 1) that were taken on the same day and look alike. Linking is
 * transitive (union-find), so a slow pan can chain A~B~C even when A and C differ; that is
 * the burst the user wants to thin out. Photos and videos are never compared.
 */
export function cluster(items: GroupItem[], maxDistance: number): string[][] {
  const buckets = new Map<string, GroupItem[]>();
  for (const it of items) {
    if (!it.day || !it.hashes.length) continue;
    const k = `${it.day}|${it.kind === "video" ? "video" : "photo"}`;
    let b = buckets.get(k);
    if (!b) buckets.set(k, (b = []));
    b.push(it);
  }
  const groups: string[][] = [];
  for (const bucket of buckets.values()) {
    const parent = bucket.map((_, i) => i);
    const find = (i: number): number => {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]];
        i = parent[i];
      }
      return i;
    };
    const words = bucket.map((it) => it.hashes.map(hashWords));
    for (let i = 0; i < bucket.length; i++)
      for (let j = i + 1; j < bucket.length; j++)
        if (distance(words[i], words[j]) <= maxDistance) parent[find(i)] = find(j);
    const members = new Map<number, string[]>();
    bucket.forEach((it, i) => {
      const r = find(i);
      let m = members.get(r);
      if (!m) members.set(r, (m = []));
      m.push(it.relPath);
    });
    for (const m of members.values()) if (m.length > 1) groups.push(m.sort());
  }
  return groups.sort((a, b) => (a[0] < b[0] ? -1 : 1));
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
