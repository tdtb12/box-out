import { expect, test } from "@playwright/test";
import { seedLibrary } from "./fixtures";

test("settings sliders preview their effect on the library and save on release", async ({ page }) => {
  const shots = process.env.SHOTS_DIR;
  await page.goto("/?source=opfs");
  await page.evaluate(async () => {
    const dbs = await indexedDB.databases();
    await Promise.all(dbs.map((d) => new Promise((r) => { const q = indexedDB.deleteDatabase(d.name!); q.onsuccess = q.onerror = q.onblocked = r; })));
  });
  await page.reload();
  await page.evaluate(seedLibrary, { bulk: 0 });
  await page.getByRole("button", { name: "Open test library (OPFS)" }).click();
  await page.getByRole("button", { name: "Run locally" }).click();
  await expect(page.getByRole("tab", { name: /Look-alikes/ })).toBeVisible({ timeout: 60_000 });
  await page.getByRole("navigation", { name: "Steps" }).getByRole("button", { name: /Run/ }).click();

  const blur = page.locator(".setting", { has: page.getByText("Blur threshold", { exact: true }) });
  const impact = blur.locator(".setting-impact");
  await expect(impact).toContainText(/\d+ of \d+ called blurry/);
  const saved = Number((await impact.locator("strong").textContent())!.replace(/,/g, ""));
  if (shots) await page.locator("section.panel", { hasText: "Settings for" }).screenshot({ path: `${shots}/settings-idle.png` });

  // Dragging (input events only) previews against the saved value without saving.
  expect(saved).toBeGreaterThan(0); // the fixture has blurred shots
  const slider = blur.getByRole("slider");
  await slider.evaluate((el: HTMLInputElement) => {
    el.value = "0";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(impact).toContainText("was 60 ·");
  await expect(impact).toContainText(new RegExp(`${saved} → 0 of \\d+ called blurry`));
  await expect(impact.locator(".delta.down")).toHaveText(`−${saved}`);
  await expect(blur.getByRole("spinbutton")).toHaveValue("0");
  if (shots) await page.locator("section.panel", { hasText: "Settings for" }).screenshot({ path: `${shots}/settings-dragging.png` });

  // The photo preview shows the shots that switch, with their thumbnails, between the two cut markers.
  const preview = page.getByTestId("edge-preview");
  const changed = preview.locator(".edge-tile.changed");
  await expect(changed).toHaveCount(saved);
  await expect(changed.first()).toContainText("no longer blurry");
  await expect(changed.first().locator("img")).toHaveJSProperty("complete", true);
  expect(await changed.first().locator("img").evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  await expect(preview.locator(".edge-cut")).toHaveText(["new 0", "saved 60"]);

  // Release commits; the line then shows just the new absolute count.
  await slider.dispatchEvent("change");
  await expect(impact).not.toContainText("was");
  await expect(impact.locator("strong")).toHaveText("0");

  // Look-alike distance at its saved value: the IMG_0001-0003 burst shows as linked pairs. (The burst's
  // fingerprints are identical, so it stays grouped even at 0; there is nothing to split in this fixture.)
  const sim = page.locator(".setting", { has: page.getByText("Look-alike distance", { exact: true }) }).getByRole("slider");
  await sim.focus();
  const linked = preview.locator('.edge-pair[data-change="in"]');
  await expect(linked.first()).toBeVisible();
  await expect(preview.locator(".edge-pair-group", { has: page.locator('.edge-pair[data-change="in"]') })).toContainText("Look-alikes now");
  await expect(linked.first()).toContainText("distance 0");
  for (const alt of await linked.first().locator("img").evaluateAll((xs) => xs.map((x) => (x as HTMLImageElement).alt)))
    expect(alt).toMatch(/^IMG_000[123]\.jpg$/);
  if (shots) await page.locator("section.panel", { hasText: "Settings for" }).screenshot({ path: `${shots}/settings-lookalike.png` });

  // Dark threshold raised: the preview strip for brightness.
  const dark = page.locator(".setting", { has: page.getByText("Dark threshold", { exact: true }) }).getByRole("slider");
  await dark.evaluate((el: HTMLInputElement) => {
    el.value = "100";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(preview).toContainText("called dark");
  await expect(preview.locator(".edge-cut")).toHaveText(["saved 22", "new 100"]);
  await expect(preview).toContainText("Nothing in this library scores between 22 and 100");
  if (shots) await page.locator("section.panel", { hasText: "Settings for" }).screenshot({ path: `${shots}/settings-dark.png` });

  // A typed value past the slider's end still positions the thumb at the end.
  await blur.getByRole("spinbutton").fill("450");
  await blur.getByRole("spinbutton").press("Enter");
  await expect(slider).toHaveAttribute("max", "450");
  await expect(slider).toHaveValue("450");

  await page.reload();
  await page.getByRole("button", { name: "Open test library (OPFS)" }).click();
  await page.getByRole("navigation", { name: "Steps" }).getByRole("button", { name: /Run/ }).click();
  await expect(page.locator(".setting", { has: page.getByText("Blur threshold", { exact: true }) }).getByRole("spinbutton")).toHaveValue("450");
});
