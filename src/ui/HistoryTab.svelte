<script lang="ts">
  import { DELETE_LIST, MANIFEST_CSV, MANIFEST_JSON, MOVE_PS1, MOVE_SH, PHOTOS_URLS } from "../core/manifest";
  import { deletedRoot, manifestFiles, restore } from "../jobs/apply";
  import { HandleSource } from "../platform/files";
  import type { BatchRecord } from "../store/db";
  import { app, formatBytes } from "./state.svelte";
  import { download } from "./download";

  let batches = $state<BatchRecord[]>([]);

  $effect(() => {
    void app.version;
    void (async () => {
      const all = (await app.db?.getAll("batches")) ?? [];
      batches = all.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    })();
  });

  function save(b: BatchRecord, name: string) {
    const files = new Map(manifestFiles(b.id, app.lib!.name, b.entries, b.createdAt, b.mode));
    download(`${b.id}-${name}`, files.get(name)!);
  }

  async function undo(b: BatchRecord) {
    const src = app.source;
    if (!(src instanceof HandleSource)) return app.toast("Reconnect the library folder first.", "error");
    const deleted = await deletedRoot(src, app.lib!.deletedRoot);
    const r = await app.runJob("Restore", (job) => restore(app.db!, src, deleted, b.id, job));
    if (r) app.toast(`Restored ${r.restored} files${r.conflicts.length ? `; ${r.conflicts.length} could not be restored` : ""}.`, r.conflicts.length ? "error" : "info");
  }

  const LABELS: [string, string][] = [
    [MANIFEST_CSV, "CSV"],
    [MANIFEST_JSON, "JSON"],
    [DELETE_LIST, "delete list"],
    [PHOTOS_URLS, "Google Photos links"],
    [MOVE_SH, "move script (macOS/Linux)"],
    [MOVE_PS1, "move script (Windows)"],
  ];
</script>

<div class="page">
  <section class="panel">
    <h2>History</h2>
    {#if !batches.length}
      <p class="muted">Nothing applied yet.</p>
    {:else}
      <ul class="plain">
        {#each batches as b (b.id)}
          <li style="display:block">
            <div class="row" style="justify-content:space-between">
              <span>
                <strong>{b.id}</strong>
                <span class="pill {b.restoredAt ? '' : 'delete'}">{b.mode === "exported" ? "exported" : b.restoredAt ? "restored" : "moved"}</span>
                <span class="muted small">{b.assetCount} items · {b.fileCount} files · {formatBytes(b.bytes)}</span>
              </span>
              {#if b.mode === "moved" && !b.restoredAt}
                <button disabled={!!app.job || !(app.source instanceof HandleSource)} onclick={() => undo(b)}>Restore</button>
              {/if}
            </div>
            <div class="row small" style="margin-top:0.4rem">
              Download:
              {#each LABELS as [name, label] (name)}
                {#if b.mode === "exported" || (name !== MOVE_SH && name !== MOVE_PS1)}
                  <button class="link" onclick={() => save(b, name)}>{label}</button>
                {/if}
              {/each}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <section class="panel small">
    <h3>Syncing the deletions</h3>
    <p>Apply only changes your local copy. To remove the same items from where they came from:</p>
    <ul>
      <li><strong>Google Photos</strong>: there is no API that deletes photos. Open the links in <em>Google Photos links</em> and delete them there, or search for the names in the CSV.</li>
      <li><strong>rclone remotes</strong> (Drive, S3, NAS…): <code>rclone delete remote:path/to/library --files-from delete-list.txt</code>, after a <code>--dry-run</code>.</li>
      <li><strong>Read-only browsers</strong>: run <em>move script</em> from inside the library folder to do what Apply would have done.</li>
    </ul>
  </section>
</div>
