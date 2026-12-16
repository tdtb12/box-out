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
