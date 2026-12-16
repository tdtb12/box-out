<script lang="ts">
  import { DELETE_LIST, MANIFEST_CSV, MANIFEST_JSON, MOVE_PS1, MOVE_SH, PHOTOS_URLS } from "../core/manifest";
  import { deletedRoot, manifestFiles, restore } from "../jobs/apply";
  import { HandleSource } from "../platform/files";
  import type { BatchRecord } from "../store/db";
  import { app, formatBytes } from "./state.svelte";
  import { download } from "./download";
  import { i18n } from "./i18n/locale.svelte";

  const t = $derived(i18n.t.history);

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
    if (!(src instanceof HandleSource)) return app.toast(t.reconnectFirst, "error");
    const deleted = await deletedRoot(src, app.lib!.deletedRoot);
    const r = await app.runJob(i18n.t.job.restore, (job) => restore(app.db!, src, deleted, b.id, job));
    if (r) app.toast(t.restoredToast(r.restored, r.conflicts.length), r.conflicts.length ? "error" : "info");
  }

  const labels = $derived<[string, string][]>([
    [MANIFEST_CSV, t.csv],
    [MANIFEST_JSON, t.json],
    [DELETE_LIST, t.deleteList],
    [PHOTOS_URLS, t.photosLinks],
    [MOVE_SH, t.moveSh],
    [MOVE_PS1, t.movePs1],
  ]);
</script>

<div class="page">
  <section class="panel">
    <h2>{t.heading}</h2>
    {#if !batches.length}
      <p class="muted">{t.empty}</p>
    {:else}
      <ul class="plain">
        {#each batches as b (b.id)}
          <li style="display:block">
            <div class="row" style="justify-content:space-between">
              <span>
                <strong>{b.id}</strong>
                <span class="pill {b.restoredAt ? '' : 'delete'}">{b.mode === "exported" ? t.exported : b.restoredAt ? t.restored : t.moved}</span>
                <span class="muted small">{t.counts(b.assetCount, b.fileCount, formatBytes(b.bytes))}</span>
              </span>
              {#if b.mode === "moved" && !b.restoredAt}
                <button disabled={!!app.job || !(app.source instanceof HandleSource)} onclick={() => undo(b)}>{t.restore}</button>
              {/if}
            </div>
            <div class="row small" style="margin-top:0.4rem">
              {t.download}
              {#each labels as [name, label] (name)}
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
    <h3>{t.syncHeading}</h3>
    <p>{t.syncIntro}</p>
    <ul>
      <li><strong>Google Photos</strong>{t.syncPhotos1}<em>{t.photosLinks}</em>{t.syncPhotos2}</li>
      <li><strong>{t.syncRclone}</strong>{t.syncRclone1}<code>rclone delete remote:path/to/library --files-from delete-list.txt</code>{t.syncRclone2}<code>--dry-run</code>{t.syncRclone3}</li>
      <li><strong>{t.syncReadOnly}</strong>{t.syncReadOnly1}<em>{t.moveScript}</em>{t.syncReadOnly2}</li>
    </ul>
  </section>
</div>
