import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vitest/config";

// Cross-origin isolation is only needed for performance.measureUserAgentSpecificMemory()
// during the memory check; production headers come from public/_headers.
const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  // Relative asset URLs so the same dist/ works from any origin, a sub-path, or a Tauri webview.
  base: "./",
  plugins: [svelte()],
  worker: { format: "es" },
  build: {
    target: "es2022",
    sourcemap: true,
    // The CSP has no font-src, so default-src 'self' refuses data: fonts: always emit them as files.
    assetsInlineLimit: (file) => (/\.woff2?$/.test(file) ? false : undefined),
  },
  server: { headers: isolation },
  preview: { headers: isolation },
  test: {
    include: ["tests/core/**/*.test.ts"],
    environment: "node",
  },
});
