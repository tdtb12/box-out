import { chromium, expect, test } from "@playwright/test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Memory check on a large generated library (slow; run with BOX_OUT_MEMORY=1):
 * 5,000 photos across many days, one 75-megapixel panorama, and a 300 MB undecodable
 * "video". Samples the page's total memory (main thread + workers) while scanning.
 */
test.skip(!process.env.BOX_OUT_MEMORY, "set BOX_OUT_MEMORY=1 to run");
test.setTimeout(30 * 60_000);

test("scanning 5,000 photos keeps memory bounded", async () => {
  // A real profile on disk: the default test context is ephemeral and its storage quota
  // is far below the few GB this library needs.
  const profile = mkdtempSync(join(tmpdir(), "box-out-memory-"));
  const context = await chromium.launchPersistentContext(profile, { channel: "chrome", headless: true });
  test.info().attach("profile", { body: profile });
  await context.addInitScript(() => localStorage.setItem("box-out.info-seen", "1"));
  try {
    await runMemoryCheck(await context.newPage());
  } finally {
    await context.close();
    rmSync(profile, { recursive: true, force: true });
  }
});

async function runMemoryCheck(page: import("@playwright/test").Page) {
  await page.goto("http://127.0.0.1:4173/?source=opfs");
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  const quota = await page.evaluate(async () => (await navigator.storage.estimate()).quota ?? 0);
  console.log(`storage quota ${Math.round(quota / 2 ** 30)} GB`);

  await page.evaluate(async (count) => {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry("library", { recursive: true }).catch(() => {});
    const lib = await root.getDirectoryHandle("library", { create: true });
    const write = async (dir: FileSystemDirectoryHandle, name: string, data: Blob | string) => {
      const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
      await w.write(data);
      await w.close();
    };
    const scene = async (seed: number, w: number, h: number) => {
      const c = new OffscreenCanvas(w, h);
      const ctx = c.getContext("2d")!;
      let s = seed * 7919;
      const r = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
      ctx.fillStyle = `hsl(${seed % 360} 40% 50%)`;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 80; i++) {
        ctx.fillStyle = `hsl(${r() * 360} 70% ${25 + r() * 55}%)`;
        ctx.fillRect(r() * w, r() * h, 30 + r() * w * 0.2, 30 + r() * h * 0.2);
      }
      return c.convertToBlob({ type: "image/jpeg", quality: 0.85 });
    };
    // 250 distinct scenes reused across 5,000 files: same-day repeats form look-alike groups.
    const scenes: Blob[] = [];
    for (let i = 0; i < 250; i++) scenes.push(await scene(i, 3000, 2000));
    const base = 1704067200; // 2024-01-01
    for (let d = 0; d < count / 50; d++) {
      const dir = await lib.getDirectoryHandle(`day-${String(d).padStart(3, "0")}`, { create: true });
      for (let i = 0; i < 50; i++) {
        const n = d * 50 + i;
        const name = `IMG_${String(n).padStart(5, "0")}.jpg`;
        await write(dir, name, scenes[(d * 7 + (i % 25)) % scenes.length]);
        await write(dir, `${name}.json`, JSON.stringify({ title: name, photoTakenTime: { timestamp: String(base + d * 86400 + i * 60) } }));
      }
    }
    const big = await lib.getDirectoryHandle("big", { create: true });
    await write(big, "PANO_75MP.jpg", await scene(9999, 10000, 7500));
    const chunk = new Uint8Array(1 << 20).map((_, i) => (i * 31) & 255);
    const parts: BlobPart[] = Array.from({ length: 300 }, () => chunk);
    await write(big, "VID_huge.mp4", new Blob(parts, { type: "video/mp4" }));
  }, 5000);

  await page.getByRole("button", { name: "Open test library (OPFS)" }).click();
  const started = Date.now();
  await page.getByRole("button", { name: "Run locally" }).click();
  await expect(page.locator(".jobbar")).toBeVisible();
  // Toasts auto-dismiss, and one memory sample can outlast it: watch from the start.
  const scanned = page.locator(".toast", { hasText: "Scanned 5,002 items" }).waitFor({ timeout: 30 * 60_000 });

  // measureUserAgentSpecificMemory waits for a GC, so samples are 10-20 s apart.
  // `mb` is page + decoder workers; `page` is the main thread alone.
  const samples: { t: number; done: number; mb: number; page: number }[] = [];
  for (;;) {
    const s = await page.evaluate(async () => {
      const m = await (performance as any).measureUserAgentSpecificMemory();
      const by: Record<string, number> = {};
      for (const b of m.breakdown) for (const a of b.attribution) by[a.scope] = (by[a.scope] ?? 0) + Math.round(b.bytes / 1048576);
      const page = by.Window ?? 0;
      const text = document.querySelector(".jobbar")?.textContent ?? "";
      return { mb: m.bytes / 1048576, page, running: !!document.querySelector(".jobbar"), done: Number(/Analysing ([\d,]+)/.exec(text)?.[1]?.replace(/,/g, "") ?? -1) };
    });
    samples.push({ t: Math.round((Date.now() - started) / 1000), done: s.done, mb: Math.round(s.mb), page: s.page });
    if (!s.running) break;
    await page.waitForTimeout(2000);
  }
  console.log("memory samples (s, analysed, total MB, page MB):", JSON.stringify(samples.map((x) => [x.t, x.done, x.mb, x.page])));
  await scanned;

  const peak = Math.max(...samples.map((x) => x.mb));
  console.log(`peak ${peak} MB`);
  expect(peak).toBeLessThan(600);
  // The page holds no per-asset state while scanning: its heap at the end matches the start.
  const scanning = samples.filter((x) => x.done > 0);
  expect(scanning.at(-1)!.page).toBeLessThanOrEqual(scanning[0].page + 8);

  // Review renders a bounded number of cards however large the library.
  await expect(page.getByRole("tab", { name: /Look-alikes/ })).toBeVisible();
  expect(await page.locator(".card").count()).toBeLessThan(200);
}
