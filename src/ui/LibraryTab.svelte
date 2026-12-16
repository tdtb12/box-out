<script lang="ts">
  import { onMount } from "svelte";
  import { DELETED_DIR_NAME, InputSource, supportsDirectoryPicker } from "../platform/files";
  import { type LibraryRecord, forgetLibrary, storageEstimate } from "../store/db";
  import { app, formatBytes } from "./state.svelte";
  import { i18n } from "./i18n/locale.svelte";

  const t = $derived(i18n.t.library);

  const canPick = supportsDirectoryPicker();
  const testSource = new URLSearchParams(location.search).get("source") === "opfs";
  let storage = $state<{ usage: number; quota: number } | null>(null);
  let persisted = $state(false);
  let input: HTMLInputElement;

  onMount(async () => {
    storage = await storageEstimate();
    persisted = (await navigator.storage?.persisted?.()) ?? false;
  });

  async function pick() {
    try {
      const root = await window.showDirectoryPicker({ id: "box-out-library", mode: "readwrite" });
      await app.openPicked(root);
      app.tab = "run";
    } catch (e) {
      if ((e as DOMException).name !== "AbortError") app.toast(t.couldNotOpen((e as Error).message), "error");
    }
  }

  async function picked() {
    if (!input.files?.length) return;
    await app.openInput(InputSource.fromFileList(input.files));
    input.value = "";
    app.tab = "run";
  }

  async function reopen(lib: LibraryRecord) {
    if (lib.sourceKind === "input") {
      app.toast(t.pickAgain);
    }
    if (await app.reconnect(lib)) app.tab = lib.sourceKind === "input" ? "review" : "run";
  }

  async function forget(lib: LibraryRecord) {
    if (!confirm(t.confirmForget(lib.name))) return;
    await forgetLibrary(lib.id);
    if (app.lib?.id === lib.id) {
      app.db?.close();
      app.db = null;
      app.lib = null;
      app.source = null;
      app.items = [];
    }
    await app.refreshLibraries();
  }

  async function chooseDeleted() {
    try {
      const dir = await window.showDirectoryPicker({ id: "box-out-deleted", mode: "readwrite" });
      await app.updateLib({ deletedRoot: dir });
    } catch (e) {
      if ((e as DOMException).name !== "AbortError") app.toast((e as Error).message, "error");
    }
  }
</script>

<div class="page">
  <section class="panel">
    <h2>{t.openHeading}</h2>
    <p class="muted">{t.openIntro1}<strong>{t.openIntroFullRun}</strong>{t.openIntro2}</p>
    <div class="row">
      {#if canPick}
        <button class="primary" onclick={pick}>{t.openFolder}</button>
        <span class="muted small">{t.canMove}</span>
      {/if}
      <label class="button">
        {canPick ? t.openReadOnly : t.openFolder}
        <input bind:this={input} type="file" webkitdirectory multiple hidden onchange={picked} />
      </label>
      {#if testSource}<button onclick={async () => { await app.openOpfs(); app.tab = "run"; }}>{t.openTest}</button>{/if}
    </div>
    {#if !canPick}
      <p class="note small" style="margin-top:0.8rem">{t.readOnlyBrowser}</p>
    {/if}
  </section>

  {#if app.lib}
    <section class="panel">
      <h3>{t.deletedHeading}</h3>
      {#if app.source?.canWrite}
        <p>
          {t.applyMovesTo}
          {#if app.lib.deletedRoot}<strong>{app.lib.deletedRoot.name}</strong> {t.folderYouChose}{:else}<code>{DELETED_DIR_NAME}</code>{t.inside}
            <strong>{app.lib.name}</strong>{/if}{t.neverDeleting}
        </p>
        <div class="row">
          {#if canPick && app.lib.sourceKind === "fsa"}<button onclick={chooseDeleted}>{t.chooseAnother}</button>{/if}
          {#if app.lib.deletedRoot}<button onclick={() => app.updateLib({ deletedRoot: undefined })}>{t.useInside}</button>{/if}
        </div>
      {:else}
        <p class="muted">{t.readOnlyLibrary}</p>
      {/if}
    </section>
  {/if}

  {#if app.libraries.length}
    <section class="panel">
      <h3>{t.librariesHeading}</h3>
      <ul class="plain">
        {#each app.libraries as lib (lib.id)}
          <li>
            <span>
              <strong>{lib.name}</strong>
              <span class="muted small">· {lib.sourceKind === "fsa" ? t.kindFolder : lib.sourceKind === "input" ? t.kindReadOnly : t.kindTest} · {t.opened(new Date(lib.openedAt).toLocaleString(i18n.t.dateLocale))}</span>
            </span>
            <span class="row">
              <button class="small" onclick={() => reopen(lib)}>{app.lib?.id === lib.id ? t.reconnect : i18n.t.common.open}</button>
              <button class="small" onclick={() => forget(lib)}>{t.forget}</button>
            </span>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  <section class="panel small muted">
    <p>
      {t.storage}{#if storage}{t.storageUse(formatBytes(storage.usage), formatBytes(storage.quota))}{/if}{t.storageEnd}
      {persisted ? t.persistent : t.notPersistent}
    </p>
  </section>
</div>
