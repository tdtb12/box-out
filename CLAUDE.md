# box-out

Zero-backend SPA (Vite + Svelte 5 + TypeScript) that reviews a local photo/video library, suggests keep/delete
with ≤20-word reasons, and moves rejects to a deleted folder with manifests for syncing. Deployed as Cloudflare
static assets; designed to be wrapped by Tauri later.

## Layout

- `src/core/` — pure logic, no DOM, unit-tested in Node: `discover` (Takeout sidecars, Live Photos),
  `metadata` (capture time, days), `features` (pHash identical to Python `imagehash`, sharpness),
  `grouping`, `heuristic`, `effective` (verdict precedence, pending units), `verdict` (20-word cap, schemas),
  `manifest`, `pool` (ByteSemaphore), `browse` (day-grouped grid rows and keyboard moves for Review).
- `src/media/` — decoding: `analyze.worker.ts` (images, also the HEIC worker), `images.ts` (pool + decode
  budget), `video.ts` (main-thread `<video>` frames, `mvhd` parser), `exif.ts`, `imagesize.ts`.
- `src/platform/` — the seams a Tauri build replaces: `files.ts` (LibrarySource), `secrets.ts`, `hash.ts`, `wakelock.ts`.
- `src/store/db.ts` — IndexedDB: a registry DB plus one DB per library.
- `src/jobs/` — scan (local run), suggest (LLM pass), apply/restore/export.
- `src/llm/` — provider-agnostic review loop (`review.ts`), Gemini and Claude adapters (lazy-loaded via `load.ts`).
- `src/ui/` — Svelte components; `state.svelte.ts` holds app state and the one-job-at-a-time runner.
- `src/ui/i18n/` — every UI string. `en.ts` is the type `zh-TW.ts` must match; local-run reasons are stored in
  English with a `code` and worded at render time (`reason.ts`); job phases are keys (`jobs/job.ts` `Phase`).

Words for the domain (mark, suggestion, look-alike group, deleted folder …) are defined in `GLOSSARY.md`; UI copy uses them.

## Rules that must hold

- **No backend, no third-party network.** The CSP in `public/_headers` allows `connect-src` only to self and the
  two AI providers. Adding any other origin needs a deliberate decision, not a quick edit.
- **Local run never touches the network**; Full run sends 512 px JPEGs made on demand, never stored.
- **The library is read-only except in `jobs/apply.ts`.** Apply/restore only move files; `moveFile` never removes a
  source before a verified copy exists and never overwrites. Companions move with their asset, all or nothing.
- **Memory is the main constraint.** Never hold file bytes or full asset lists longer than needed: walk with
  cursors, process per day, flush every 50, keep review rows in `$state.raw`, virtualize lists, revoke object URLs.
  Use the streaming SHA-256 in `platform/hash.ts`, never `crypto.subtle.digest` on a whole file.
- **Reasons ≤ 20 words** (`core/verdict.ts`, CJK characters count as one word each).
- **Verdict precedence** (`core/effective.ts`): stale group signature ignored; AI beats heuristic; newer beats older.
- **Resume, never pay twice**: scan skips unchanged `(relPath, size, lastModified)`; the LLM pass skips assets with a
  verdict from the same `(provider, model, group signature)`. A fatal provider error (401/403) aborts in-flight requests.
- API keys never leave the browser except to their own provider, and are never logged.

## Commands

```bash
pnpm test     # unit tests
pnpm check    # types
pnpm e2e      # Playwright against wrangler dev (real headers)
pnpm build    # dist/
pnpm deploy   # build + wrangler deploy
```
