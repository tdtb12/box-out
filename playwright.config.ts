import { defineConfig } from "@playwright/test";

// Runs against the built site under `wrangler dev`, so the production _headers (CSP) apply.
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 180_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:8799",
    channel: "chrome",
    headless: true,
    viewport: { width: 1400, height: 900 },
    // Info has been seen, so specs start on the Library; info.spec.ts clears this for itself.
    storageState: {
      cookies: [],
      origins: [{ origin: "http://127.0.0.1:8799", localStorage: [{ name: "box-out.info-seen", value: "1" }] }],
    },
  },
  webServer: [
    {
      command: "pnpm -s build && pnpm -s wrangler dev --port 8799 --ip 127.0.0.1",
      url: "http://127.0.0.1:8799",
      reuseExistingServer: false,
      timeout: 120_000,
    },
    // Cross-origin isolated (COOP+COEP), which performance.measureUserAgentSpecificMemory() needs.
    { command: "pnpm -s vite preview --port 4173 --strictPort --host 127.0.0.1", url: "http://127.0.0.1:4173", reuseExistingServer: false, timeout: 120_000 },
  ],
});
