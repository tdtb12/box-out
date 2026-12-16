import { expect, test } from "@playwright/test";
import { seedLibrary } from "./fixtures";

// A first visit: no "Info seen" flag in storage.
test.use({ storageState: { cookies: [], origins: [] } });

test("Info opens on the first visit only and returns to the tab it was opened from", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto("/?source=opfs");
  const title = page.getByRole("heading", { level: 1, name: "How box-out works" });
  await expect(title).toBeVisible();
  await expect(page.getByRole("button", { name: "Info", exact: true })).toHaveAttribute("aria-current", "page");

  // First visit: Start opens the Library.
  await page.getByRole("button", { name: "Start" }).click();
  await expect(title).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open test library (OPFS)" })).toBeVisible();

  // Seen once: a reload stays on the Library.
  await page.reload();
  await expect(page.getByRole("button", { name: "Open test library (OPFS)" })).toBeVisible();
  await expect(title).toHaveCount(0);

  // Reopened from the header: the button returns to the tab that was open.
  await page.evaluate(seedLibrary, { bulk: 0 });
  await page.getByRole("button", { name: "Open test library (OPFS)" }).click();
  await expect(page.getByRole("button", { name: "Run locally" })).toBeVisible();
  await page.getByRole("button", { name: "Info", exact: true }).click();
  await expect(title).toBeVisible();
  await page.getByRole("button", { name: "Back to Run" }).click();
  await expect(page.getByRole("button", { name: "Run locally" })).toBeVisible();

  // A step tab also leaves Info.
  await page.getByRole("button", { name: "Info", exact: true }).click();
  await page.getByRole("navigation", { name: "Steps" }).getByRole("button", { name: /Library/ }).click();
  await expect(title).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open test library (OPFS)" })).toBeVisible();

  // Nothing on the page reached for an asset the CSP refuses.
  expect(errors).toEqual([]);
});

test("中文 switches the whole UI, survives a reload, and words local reasons in Chinese", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto("/?source=opfs");
  await page.evaluate(async () => {
    const dbs = await indexedDB.databases();
    await Promise.all(dbs.map((d) => new Promise((r) => { const q = indexedDB.deleteDatabase(d.name!); q.onsuccess = q.onerror = q.onblocked = r; })));
  });
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  // The old "Why I built this" section is gone; its story now sits under the hero title.
  await expect(page.getByRole("heading", { name: "Why I built this" })).toHaveCount(0);

  await page.getByRole("group", { name: "Language" }).getByRole("button", { name: "中文" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "box-out 怎麼運作" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-TW");
  const steps = page.getByRole("navigation", { name: "步驟" });
  await expect(steps.getByRole("button", { name: /媒體庫/ })).toBeVisible();
  await expect(steps.getByRole("button", { name: /掃描結果/ })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "box-out 怎麼運作" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-TW");

  await page.evaluate(seedLibrary, { bulk: 0 });
  await page.getByRole("button", { name: "開始" }).click();
  await page.getByRole("button", { name: "開啟測試媒體庫（OPFS）" }).click();
  await page.getByRole("button", { name: "本機執行" }).click();
  await expect(page.getByRole("tab", { name: /相似檔案/ })).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(".grouprow .card .reason").first()).toContainText(/相似|幾乎相同/);

  // Back to English: the same stored verdicts re-render in English with no new run.
  await page.getByRole("group", { name: "語言" }).getByRole("button", { name: "EN" }).click();
  await expect(page.getByRole("tab", { name: /Look-alikes/ })).toBeVisible();
  await expect(page.locator(".grouprow .card .reason").first()).toContainText(/similar shots|Near-duplicate/);

  expect(errors).toEqual([]);
});
