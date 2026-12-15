import { expect, test } from "@playwright/test";
import { listDir, readOpfs, seedLibrary, treeDigest } from "./fixtures";

test("local run → review → apply → manifests → restore leaves the library byte-identical", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto("/?source=opfs");
  await page.evaluate(async () => {
    const dbs = await indexedDB.databases();
    await Promise.all(dbs.map((d) => new Promise((r) => { const q = indexedDB.deleteDatabase(d.name!); q.onsuccess = q.onerror = q.onblocked = r; })));
  });
  await page.reload();
  await page.evaluate(seedLibrary, { bulk: 0 });
  const before = await page.evaluate(treeDigest);
  expect(Object.keys(before).length).toBe(15); // 6 photos + 6 sidecars + screenshot + 2 videos

  await page.getByRole("button", { name: "Open test library (OPFS)" }).click();
  await page.getByRole("button", { name: "Run locally" }).click();
  await expect(page.getByRole("tab", { name: /Look-alikes/ })).toBeVisible({ timeout: 60_000 });

  // IMG_0001-0003 are one same-day group; IMG_0011 is the same scene on another day.
  await expect(page.getByRole("tab", { name: "Look-alikes (1)" })).toBeVisible();
  const group = page.locator(".grouprow").first();
  await expect(group.locator(".card")).toHaveCount(3);
  await expect(group.getByRole("article", { name: "IMG_0011.jpg" })).toHaveCount(0);

  // Choose a keeper other than the suggested one.
  const second = group.getByRole("article", { name: "IMG_0002.jpg", exact: true });
  await second.getByRole("button", { name: "Only this" }).click();
  await expect(second.locator(".badge")).toHaveText(/KEEP · you/);
  await expect(group.getByRole("article", { name: "IMG_0001.jpg", exact: true }).locator(".badge")).toHaveText(/DELETE · you/);

  // On a narrow window the group overflows its row: wheel, wind buttons and ←/→ all reach the last frame.
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: 720, height: viewport.height });
  const row = group.locator(".cards");
  const scrollLeft = () => row.evaluate((el) => el.scrollLeft);
  const fullyInRow = (name: string) =>
    row.evaluate((el, n) => {
      const r = el.getBoundingClientRect();
      const c = el.querySelector(`[aria-label="${n}"]`)!.getBoundingClientRect();
      return c.left >= r.left - 1 && c.right <= r.right + 1;
    }, name);
  await expect(row).toHaveClass(/can-right/);
  await row.hover();
  await page.mouse.wheel(0, 2000);
  await expect.poll(scrollLeft).toBeGreaterThan(0);
  await expect(row).not.toHaveClass(/can-right/);
  expect(await fullyInRow("IMG_0003.jpg")).toBe(true);
  await group.getByRole("button", { name: "Wind back" }).click();
  await expect.poll(scrollLeft).toBe(0);
  const names = await group.locator(".card").evaluateAll((cs) => cs.map((c) => c.getAttribute("aria-label")!));
  // "Only this" left the cursor on IMG_0002; step back to the first frame, then to the last.
  await page.keyboard.press("ArrowLeft");
  await expect(group.getByRole("article", { name: names[0], exact: true })).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(group.getByRole("article", { name: names[2], exact: true })).toHaveAttribute("aria-current", "true");
  await expect.poll(() => fullyInRow(names[2])).toBe(true);
  await page.setViewportSize(viewport);

  // Local verdicts on singles.
  await page.getByRole("tab", { name: /All photos & videos/ }).click();
  await page.getByLabel("Show").selectOption("delete");
  await expect(page.getByRole("article", { name: "Screenshot_20240501-101500.png", exact: true })).toContainText("screenshot");
  await expect(page.getByRole("article", { name: "IMG_0012.jpg", exact: true })).toContainText("dark");
  await expect(page.getByRole("article", { name: "VID_pocket.webm", exact: true })).toContainText("accidental");
  // Override one suggestion: keep the screenshot.
  await page.getByRole("article", { name: "Screenshot_20240501-101500.png", exact: true }).getByRole("button", { name: "Keep" }).click();
  await expect(page.getByRole("article", { name: "Screenshot_20240501-101500.png", exact: true })).toHaveCount(0);

  // Lightbox opens the original and takes keyboard decisions.
  await page.getByRole("article", { name: "IMG_0012.jpg", exact: true }).locator(".thumbwrap").click();
  await expect(page.locator(".lightbox img")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".lightbox")).toHaveCount(0);

  const deleteCount = Number((await page.locator(".reviewbar strong").textContent())!.replace(/,/g, ""));
  expect(deleteCount).toBe(4); // IMG_0001, IMG_0003, dark IMG_0012, VID_pocket
  await page.getByRole("button", { name: /^Move \d+ to deleted…$/ }).click();
  await page.getByRole("button", { name: "Move files" }).click();
  await expect(page.getByRole("heading", { name: "History" })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".toast", { hasText: "Moved 4 items" })).toBeVisible();

  const batches = await page.evaluate(listDir, "_box-out-deleted");
  expect(batches).toHaveLength(1);
  const batch = batches[0];
  expect(await page.evaluate(listDir, `_box-out-deleted/${batch}`)).toEqual([
    "delete-list.txt", "deleted-manifest.csv", "deleted-manifest.json", "files", "google-photos-urls.txt",
  ]);
  const list = (await page.evaluate(readOpfs, `_box-out-deleted/${batch}/delete-list.txt`))!.trim().split("\n").sort();
  expect(list).toEqual([
    "Takeout/Google Photos/Trip/IMG_0001.jpg",
    "Takeout/Google Photos/Trip/IMG_0001.jpg.supplemental-metadata.json",
    "Takeout/Google Photos/Trip/IMG_0003.jpg",
    "Takeout/Google Photos/Trip/IMG_0003.jpg.supplemental-metadata.json",
    "Takeout/Google Photos/Trip/IMG_0012.jpg",
    "Takeout/Google Photos/Trip/IMG_0012.jpg.supplemental-metadata.json",
    "Videos/VID_pocket.webm",
  ]);
  const manifest = JSON.parse((await page.evaluate(readOpfs, `_box-out-deleted/${batch}/deleted-manifest.json`))!);
  const first = manifest.assets.find((a: { name: string }) => a.name === "IMG_0001.jpg");
  expect(first).toMatchObject({ decided_by: "you", takeout_url: "https://photos.google.com/photo/IMG_0001.jpg" });
  expect(first.files[0].sha256).toMatch(/^[0-9a-f]{64}$/);
  const urls = await page.evaluate(readOpfs, `_box-out-deleted/${batch}/google-photos-urls.txt`);
  expect(urls!.trim().split("\n")).toHaveLength(3);
  const afterApply = await page.evaluate(treeDigest);
  expect(Object.keys(afterApply)).toHaveLength(15 - 7);

  // Manifests can be downloaded again from History.
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "CSV" }).click();
  expect((await download).suggestedFilename()).toBe(`${batch}-deleted-manifest.csv`);

  await page.getByRole("button", { name: "Restore" }).click();
  await expect(page.locator(".toast", { hasText: "Restored 7 files" })).toBeVisible();
  expect(await page.evaluate(treeDigest)).toEqual(before);
  expect(await page.evaluate(listDir, `_box-out-deleted/${batch}`)).not.toContain("files");

  // A second local run re-analyses nothing.
  await page.getByRole("button", { name: "02 Run" }).click();
  await page.getByRole("button", { name: "Run locally" }).click();
  await expect(page.locator(".toast", { hasText: "0 analysed, 9 unchanged" })).toBeVisible({ timeout: 30_000 });

  expect(errors).toEqual([]);
});

test("with no look-alikes, Review opens on every item by day and marks from the keyboard", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto("/?source=opfs");
  await page.evaluate(async () => {
    const dbs = await indexedDB.databases();
    await Promise.all(dbs.map((d) => new Promise((r) => { const q = indexedDB.deleteDatabase(d.name!); q.onsuccess = q.onerror = q.onblocked = r; })));
  });
  await page.reload();
  await page.evaluate(seedLibrary, { bulk: 0, lookalikes: false });
  await page.getByRole("button", { name: "Open test library (OPFS)" }).click();
  await page.getByRole("button", { name: "Run locally" }).click();

  await expect(page.getByRole("tab", { name: "Look-alikes (0)" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("tab", { name: "All photos & videos (7)" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("Show")).toHaveValue("all");
  await expect(page.locator(".gridrow .card")).toHaveCount(7);
  // Oldest day first, like Look-alikes; the videos carry today's mtime.
  const days = await page.getByRole("heading", { level: 3 }).evaluateAll((hs) => hs.map((h) => h.getAttribute("data-day")));
  expect(days).toHaveLength(3);
  expect(days.slice(0, 2)).toEqual(["2024-05-01", "2024-05-04"]);
  const names = await page.locator(".gridrow .card").evaluateAll((cs) => cs.map((c) => c.getAttribute("aria-label")));
  expect(names).toEqual([
    "IMG_0001.jpg", "IMG_0010.jpg", // day 1
    "IMG_0011.jpg", "IMG_0012.jpg", // day 2
    "Screenshot_20240501-101500.png", "VID_pocket.webm", "VID_walk.webm",
  ]);
  const deleteCount = page.locator(".reviewbar strong");
  await expect(deleteCount).toHaveText("3"); // screenshot, dark IMG_0012, VID_pocket

  const card = (name: string) => page.getByRole("article", { name, exact: true });
  const day1 = page.locator('[role="heading"][data-day="2024-05-01"]');
  await expect(card("IMG_0001.jpg")).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("ArrowRight");
  await expect(card("IMG_0010.jpg")).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("d");
  await expect(card("IMG_0010.jpg").locator(".badge")).toHaveText("DELETE · you");
  await expect(deleteCount).toHaveText("4");
  await expect(day1).toContainText("delete 1");
  await expect(day1).toContainText("1 marked by you");

  // The viewer walks the whole list: past IMG_0010, the last of day 1, into day 2.
  await page.keyboard.press("Enter");
  const viewer = page.locator(".lightbox");
  await expect(viewer).toHaveAttribute("aria-label", "IMG_0010.jpg");
  await expect(viewer.locator(".pill")).toHaveText("DELETE · you");
  await page.keyboard.press("ArrowRight");
  await expect(viewer).toHaveAttribute("aria-label", "IMG_0011.jpg");
  await expect(viewer.locator("img")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);
  await expect(card("IMG_0011.jpg")).toHaveAttribute("aria-current", "true");

  // Up keeps the column across the day header; u drops the manual mark back to the suggestion.
  await page.keyboard.press("ArrowUp");
  await expect(card("IMG_0001.jpg")).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("u");
  await expect(card("IMG_0010.jpg").locator(".badge")).toHaveText("KEEP");
  await expect(deleteCount).toHaveText("3");

  // Single line: one filmstrip with a splice per day; the cursor carries over, up/down jump by day.
  await page.getByRole("button", { name: "Single line" }).click();
  await expect(page.locator(".gridrow")).toHaveCount(0);
  const strip = page.getByRole("region", { name: "Filmstrip" });
  await expect(strip.locator('[role="heading"][data-day="2024-05-04"]')).toBeVisible();
  await expect(card("IMG_0010.jpg")).toHaveAttribute("aria-current", "true");
  const inspector = page.getByRole("region", { name: "Selected frame" });
  await expect(inspector).toContainText("IMG_0010.jpg");
  await page.keyboard.press("ArrowDown");
  await expect(card("IMG_0011.jpg")).toHaveAttribute("aria-current", "true");
  await expect(inspector).toContainText("IMG_0011.jpg");
  await page.keyboard.press("d");
  await expect(deleteCount).toHaveText("4");
  await inspector.getByRole("button", { name: /Undo mark/ }).click();
  await expect(deleteCount).toHaveText("3");
  await page.keyboard.press("ArrowUp");
  await expect(card("IMG_0001.jpg")).toHaveAttribute("aria-current", "true");
  expect(await page.evaluate(() => localStorage.getItem("box-out:reel"))).toBe("single");

  await page.getByRole("button", { name: "Multi line" }).click();
  await expect(page.locator(".gridrow .card")).toHaveCount(7);
  await expect(card("IMG_0001.jpg")).toHaveAttribute("aria-current", "true");

  // Multi-select: tick two frames and mark them together; the selection clears after.
  const selectBar = page.getByRole("group", { name: "Selection" });
  const tick = (name: string) => card(name).getByRole("checkbox", { name: `Select ${name}` }).click();
  await tick("IMG_0001.jpg");
  await tick("IMG_0010.jpg");
  await expect(card("IMG_0010.jpg").getByRole("checkbox")).toHaveAttribute("aria-checked", "true");
  await expect(selectBar).toContainText("2 selected");
  await selectBar.getByRole("button", { name: "Delete" }).click();
  await expect(card("IMG_0001.jpg").locator(".badge")).toHaveText("DELETE · you");
  await expect(card("IMG_0010.jpg").locator(".badge")).toHaveText("DELETE · you");
  await expect(deleteCount).toHaveText("5");
  await expect(selectBar).toHaveCount(0);
  await expect(page.locator(".card.selected")).toHaveCount(0);
  // Clear mark hands both back to the suggestion.
  await tick("IMG_0001.jpg");
  await tick("IMG_0010.jpg");
  await selectBar.getByRole("button", { name: "Clear mark" }).click();
  await expect(card("IMG_0001.jpg").locator(".badge")).toHaveText("KEEP");
  await expect(deleteCount).toHaveText("3");
  // Esc deselects without marking anything.
  await tick("IMG_0011.jpg");
  await expect(selectBar).toContainText("1 selected");
  await page.keyboard.press("Escape");
  await expect(selectBar).toHaveCount(0);
  await expect(deleteCount).toHaveText("3");

  expect(errors).toEqual([]);
});

test("a stopped scan resumes without redoing finished work", async ({ page }) => {
  await page.goto("/?source=opfs");
  await page.evaluate(async () => {
    const dbs = await indexedDB.databases();
    await Promise.all(dbs.map((d) => new Promise((r) => { const q = indexedDB.deleteDatabase(d.name!); q.onsuccess = q.onerror = q.onblocked = r; })));
  });
  await page.reload();
  await page.evaluate(seedLibrary, { bulk: 160 });
  await page.getByRole("button", { name: "Open test library (OPFS)" }).click();
  await page.getByRole("button", { name: "Run locally" }).click();
  // Stop once at least one checkpoint (50 assets) has been written.
  await expect(page.locator(".jobbar")).toContainText(/Analysing (5[1-9]|[6-9]\d|1[0-5]\d) \//, { timeout: 60_000 });
  await page.locator(".jobbar").getByRole("button", { name: "Stop" }).click();
  await expect(page.locator(".toast", { hasText: "stopped" })).toBeVisible();
  await page.getByRole("button", { name: "Run locally" }).click();
  const toast = page.locator(".toast", { hasText: "Scanned" });
  await expect(toast).toBeVisible({ timeout: 60_000 });
  const m = /(\d+) analysed, (\d+) unchanged/.exec((await toast.textContent())!)!;
  expect(Number(m[2])).toBeGreaterThanOrEqual(50);
  expect(Number(m[1]) + Number(m[2])).toBe(169);
});

test("the CSP blocks requests to any origin other than the two AI providers", async ({ page }) => {
  await page.goto("/");
  const blocked = await page.evaluate(async () => {
    try {
      await fetch("https://example.com/collect", { method: "POST", body: "photo" });
      return false;
    } catch {
      return true;
    }
  });
  expect(blocked).toBe(true);
  const csp = (await page.request.get("/")).headers()["content-security-policy"];
  expect(csp).toContain("connect-src 'self' https://generativelanguage.googleapis.com https://api.anthropic.com");
});
