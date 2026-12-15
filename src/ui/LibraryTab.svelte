<script lang="ts">
  import { onMount } from "svelte";
  import { DELETED_DIR_NAME, InputSource, supportsDirectoryPicker } from "../platform/files";
  import { type LibraryRecord, forgetLibrary, storageEstimate } from "../store/db";
  import { app, formatBytes } from "./state.svelte";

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
      if ((e as DOMException).name !== "AbortError") app.toast(`Could not open the folder: ${(e as Error).message}`, "error");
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
      app.toast("Pick the same folder again to rescan or export; its review is opened now.");
    }
    if (await app.reconnect(lib)) app.tab = lib.sourceKind === "input" ? "review" : "run";
  }

  async function forget(lib: LibraryRecord) {
    if (!confirm(`Forget "${lib.name}"? This removes box-out's scan results and history for it from this browser. Your files are not touched.`)) return;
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
    <h2>Open a photo library</h2>
    <p class="muted">
      Pick the folder that holds your photos and videos — an unzipped Google Takeout export or any folder. Everything runs in this
      tab: files are read from your disk and nothing is uploaded unless you start a <strong>Full run</strong> with your own AI key.
    </p>
    <div class="row">
      {#if canPick}
        <button class="primary" onclick={pick}>Open folder…</button>
        <span class="muted small">box-out can move rejected files into a deleted folder for you.</span>
      {/if}
      <label class="button">
        {canPick ? "Open read-only…" : "Open folder…"}
        <input bind:this={input} type="file" webkitdirectory multiple hidden onchange={picked} />
      </label>
      {#if testSource}<button onclick={async () => { await app.openOpfs(); app.tab = "run"; }}>Open test library (OPFS)</button>{/if}
    </div>
    {#if !canPick}
      <p class="note small" style="margin-top:0.8rem">
        This browser can read a folder but not move files. You can scan and review here; at the end box-out gives you a delete list and a
        script that moves the files. For one-click moves, use Chrome or Edge on a computer.
      </p>
    {/if}
  </section>

  {#if app.lib}
    <section class="panel">
      <h3>Deleted folder</h3>
      {#if app.source?.canWrite}
        <p>
          Apply moves rejected files to
          {#if app.lib.deletedRoot}<strong>{app.lib.deletedRoot.name}</strong> (a folder you chose){:else}<code>{DELETED_DIR_NAME}</code> inside
            <strong>{app.lib.name}</strong>{/if}, never deleting anything. Scans skip that folder.
        </p>
        <div class="row">
          {#if canPick && app.lib.sourceKind === "fsa"}<button onclick={chooseDeleted}>Choose another folder…</button>{/if}
          {#if app.lib.deletedRoot}<button onclick={() => app.updateLib({ deletedRoot: undefined })}>Use the folder inside the library</button>{/if}
        </div>
      {:else}
        <p class="muted">Read-only library: Apply exports a delete list and move scripts instead of moving files.</p>
      {/if}
    </section>
  {/if}

  {#if app.libraries.length}
    <section class="panel">
      <h3>Libraries in this browser</h3>
      <ul class="plain">
        {#each app.libraries as lib (lib.id)}
          <li>
            <span>
              <strong>{lib.name}</strong>
              <span class="muted small">· {lib.sourceKind === "fsa" ? "folder" : lib.sourceKind === "input" ? "read-only" : "test"} · opened {new Date(lib.openedAt).toLocaleString()}</span>
            </span>
            <span class="row">
              <button class="small" onclick={() => reopen(lib)}>{app.lib?.id === lib.id ? "Reconnect" : "Open"}</button>
              <button class="small" onclick={() => forget(lib)}>Forget</button>
            </span>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  <section class="panel small muted">
    <p>
      Scan results and thumbnails are stored in this browser for this site{#if storage}: {formatBytes(storage.usage)} used of
        {formatBytes(storage.quota)} available{/if}.
      {persisted ? "Storage is persistent." : "The browser may clear it under storage pressure; scanning again rebuilds it."}
    </p>
  </section>
</div>
