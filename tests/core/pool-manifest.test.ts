import { describe, expect, it } from "vitest";
import { ByteSemaphore, mapLimit } from "../../src/core/pool";
import { deleteList, manifestCsv, manifestEntry, moveScriptSh, photosUrls } from "../../src/core/manifest";
import { asset } from "./helpers";

describe("ByteSemaphore", () => {
  it("never exceeds its budget except for a lone oversized item", async () => {
    const sem = new ByteSemaphore(100);
    let seed = 7;
    const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % 1000) / 1000;
    const sizes = Array.from({ length: 300 }, () => Math.ceil(rand() * 140));
    let violations = 0;
    await mapLimit(sizes, 8, async (n) => {
      const release = await sem.acquire(n);
      if (sem.used > 100 && sem.used !== n) violations++;
      await new Promise((r) => setTimeout(r, rand() * 2));
      release();
    });
    expect(violations).toBe(0);
    expect(sem.used).toBe(0);
  });
});

describe("manifests", () => {
  const a = asset("相簿/IMG, \"1\".jpg", { companions: ["相簿/IMG.jpg.json"], takeoutUrl: "https://photos.google.com/x", title: "IMG" });
  const entry = manifestEntry(a, { relPath: a.relPath, source: "gemini", model: "m", action: "delete", category: "blurry", reason: "Out of focus.", groupSig: "", createdAt: "" }, "suggestion", [
    { relPath: a.relPath, role: "primary", size: 10, sha256: "abc" },
    { relPath: "相簿/IMG.jpg.json", role: "companion", size: 2, sha256: "def" },
  ]);

  it("lists every file, quotes CSV and keeps a BOM", () => {
    expect(entry.size_bytes).toBe(12);
    expect(entry.suggested_by).toBe("gemini:m");
    expect(deleteList([entry])).toBe('相簿/IMG, "1".jpg\n相簿/IMG.jpg.json\n');
    expect(photosUrls([entry])).toBe("https://photos.google.com/x\n");
    const csv = manifestCsv([entry]);
    expect(csv.startsWith("﻿name,")).toBe(true);
    expect(csv).toContain('"IMG, ""1"".jpg"');
    expect(csv).toContain(",abc,相簿/IMG.jpg.json,");
  });

  it("writes a move script that quotes paths and never overwrites", () => {
    const sh = moveScriptSh("B1", [asset("it's.jpg")].map((x) => manifestEntry(x, undefined, "you", [{ relPath: x.relPath, role: "primary", size: 1, sha256: null }])));
    expect(sh).toContain("move 'it'\\''s.jpg'");
    expect(sh).toContain("mv -n");
  });
});
