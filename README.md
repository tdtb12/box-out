# box-out

Clean up a photo and video library in your browser. box-out reviews every photo and video and suggests **keep** or **delete**,
each with a reason of at most 20 words. Same-day look-alikes are grouped with one suggested keeper, and you pick the final one.
The files you confirm are **moved** (never deleted) into a deleted folder. You then get a manifest of everything that moved,
so you can make the same deletions in Google Photos or any rclone remote.

It is a static web page: nothing to install and no server. Your photos are read from your disk by the browser tab itself.

## Two ways to run

| | Local run | Full run |
|---|---|---|
| What it does | Finds blurry, dark, accidental and screenshot shots, plus same-day look-alikes | The local run, then an AI looks at each photo |
| Network | none | Only the AI provider you pick, called directly from your browser |
| Cost | free | Your own API key (Gemini or Claude); the price is estimated before anything is sent |

In a **Full run**:

- each image is sent as a 512 px JPEG, made on the fly and never stored;
- your key stays in the tab's memory unless you tick *Remember on this device*;
- the page's Content-Security-Policy only allows connections to `generativelanguage.googleapis.com` and `api.anthropic.com`, so the page can't send your photos anywhere else. You can check this in DevTools → Network.

## Using it

The **Info** page explains the steps below. It opens by itself on your first visit, and the **Info** button in the header brings it back at any time.

1. **Library**: open a folder, such as an unzipped Google Takeout export or any photo folder.
2. **Run**:
   - **Run locally** for the free run.
   - For the AI review: paste an API key, then **Run with AI**. You confirm the estimated cost first.
3. **Review**:
   - **Look-alikes** shows each same-day group. Pick the keeper with *Only this* or keys `1`–`9`; `↑`/`↓` moves between groups.
   - **All photos & videos** shows everything, grouped by day (oldest first), and is where Review opens when there are no look-alikes. Arrow keys move between cards, `k`/`d` mark keep/delete, `u` drops your mark, and `Enter` opens the photo, where `←`/`→` run through the whole list. You can also filter by verdict, reason or name.
4. **Apply** moves everything marked delete, including Takeout sidecars and Live Photo clips, to `_box-out-deleted/<batch>/files/` inside the library, or to a folder you choose. It writes these next to the moved files:
   - `deleted-manifest.json` / `.csv`: name, path, date, reason, SHA-256, Google Photos link;
   - `delete-list.txt`: library-relative paths, companions included;
   - `google-photos-urls.txt`.
5. **History**: download the manifests again, or **Restore** a batch.

### Syncing the deletions

- **Google Photos** has no API for deleting photos. Open the links in `google-photos-urls.txt` and delete them there.
- **rclone remotes**: `rclone delete remote:path/to/library --files-from delete-list.txt --dry-run`. Drop `--dry-run` once the list looks right.

## Browsers

| | Chrome / Edge (desktop) | Firefox, Safari |
|---|---|---|
| Scan, AI review, review | ✓ | ✓ |
| Apply (moves files) | ✓ (File System Access API) | — |
| Reopen a library after reload | ✓ (one click to re-grant access) | pick the folder again |

On browsers that can only read a folder, Apply becomes **Export**. It gives you the same manifests plus `move-to-deleted.sh` and `move-to-deleted.ps1`; run either from the library folder and it moves the files, never overwriting anything.

**HEIC**: Safari decodes HEIC natively. Chrome and Firefox use a WASM decoder that loads only when a HEIC file appears.

## Large libraries and memory

box-out is designed for tens of thousands of files in one go. The memory rules:

- **Discovery** keeps only paths, sizes and dates; file bytes are read on demand.
- **Decoding**:
  - Decoders run in Web Workers, at most `min(4, cores − 1)` at a time.
  - They also share a **512 MB budget of decoded pixels**, so huge panoramas decode one at a time.
  - Each image is decoded at 512 px where the browser can, then released.
- **HEIC**: the WASM decoder's worker is restarted every 40 images, because WASM memory never shrinks.
- **Storage**: thumbnails (256 px, about 15 KB each) and results go to IndexedDB in batches of 50, not RAM. The batch writes are also the resume checkpoints. Stop or close the tab, run again, and finished files are skipped.
- **Grouping and AI** passes work one calendar day at a time.
- **Review UI**: the grid is virtualized, so only visible cards and their thumbnails exist. A burst group shows 24 cards; the rest open in the viewer.
- **Apply and hashing**: SHA-256 and copy-based moves stream, so a 4 GB video is never held in memory.
- **Wake lock**: a screen wake lock is held during long scans.

The job bar shows page and decoder memory plus stored size while a job runs.

## Develop

```bash
pnpm install
pnpm dev            # http://localhost:5173 — add ?source=opfs for a built-in test library
pnpm test           # unit tests (core logic, LLM contract tests with fake fetch)
pnpm check          # svelte-check + TypeScript
pnpm e2e            # Playwright, system Chrome, against `wrangler dev` with the real headers
BOX_OUT_MEMORY=1 pnpm e2e tests/e2e/memory.spec.ts   # 5,000-photo memory check (slow)
```

The e2e fixtures are generated in the browser into OPFS (the origin-private file system), so the repo holds no binary fixtures and no personal photos.

## Deploy to Cloudflare

The site is static: `dist/` plus `public/_headers`, served as Workers static assets with no Worker script.

```bash
pnpm wrangler login       # once
pnpm deploy               # vite build && wrangler deploy
```

That gives you `https://box-out.<your-subdomain>.workers.dev`. To use your own domain, add it under the Worker's *Domains & Routes* in the Cloudflare dashboard. Keep the `_headers` CSP: it is what guarantees the page talks only to the two AI providers.

## Packaging as a desktop app (Tauri)

The build is ready to embed in a Tauri app:

- `vite.config.ts` uses `base: "./"`, so `dist/` works as Tauri's `frontendDist` with no server.
- Everything that touches the platform sits behind three seams:
  - `src/platform/files.ts` (`LibrarySource`). Tauri's macOS webview has no File System Access API, so a Tauri build adds a `TauriSource` built on `@tauri-apps/plugin-fs`. Everything above it sees only relative paths.
  - `src/platform/secrets.ts` (`keyStore`): swap in the OS keychain.
  - The provider clients accept a `fetch`, so `@tauri-apps/plugin-http` can be injected if needed.
- WebKit (Tauri on macOS) decodes HEIC natively, so the WASM decoder is never loaded there.
