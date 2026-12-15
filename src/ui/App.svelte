<script lang="ts">
  import { onMount } from "svelte";
  import { app, type Tab } from "./state.svelte";
  import JobBar from "./JobBar.svelte";
  import LibraryTab from "./LibraryTab.svelte";
  import RunTab from "./RunTab.svelte";
  import ReviewTab from "./ReviewTab.svelte";
  import HistoryTab from "./HistoryTab.svelte";

  const tabs: [Tab, string][] = [
    ["library", "Library"],
    ["run", "Run"],
    ["review", "Review"],
    ["history", "History"],
  ];

  onMount(() => {
    void app.refreshLibraries();
    const warn = (e: BeforeUnloadEvent) => {
      if (app.job) e.preventDefault();
    };
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  });
</script>

<div class="shell">
  <header class="top">
    <span class="brand">box-out <span class="tagline">Cine-reel / 24fps</span></span>
    <nav class="tabs" aria-label="Steps">
      {#each tabs as [id, label], i (id)}
        <button aria-current={app.tab === id ? "page" : undefined} disabled={id !== "library" && !app.lib} onclick={() => (app.tab = id)}>
          <span class="step">0{i + 1}</span> {label}
        </button>
      {/each}
    </nav>
    {#if app.lib}
      <span class="lib" title={app.lib.name}>
        <span class="reel-dot" class:off={!app.source}></span>
        {app.lib.name}
        {#if app.source && !app.source.canWrite}<span class="pill">read-only</span>{/if}
        {#if !app.source}<span class="pill">not connected</span>{/if}
      </span>
    {/if}
  </header>
  {#if app.job}<JobBar job={app.job} />{/if}
  <main>
    {#if app.tab === "library"}<LibraryTab />
    {:else if app.tab === "run"}<RunTab />
    {:else if app.tab === "review"}<ReviewTab />
    {:else}<HistoryTab />{/if}
  </main>
</div>

<div class="toasts" role="status" aria-live="polite">
  {#each app.toasts as t (t.id)}<div class="toast {t.kind}">{t.text}</div>{/each}
</div>
