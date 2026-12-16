<script lang="ts">
  import { onMount } from "svelte";
  import { storageEstimate } from "../store/db";
  import { type JobState, formatBytes } from "./state.svelte";
  import { i18n } from "./i18n/locale.svelte";

  let { job }: { job: JobState } = $props();
  const t = $derived(i18n.t);
  let pageHeap = $state(0);
  let storage = $state<{ usage: number; quota: number } | null>(null);

  onMount(() => {
    const tick = async () => {
      pageHeap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0;
      storage = await storageEstimate();
    };
    void tick();
    const t = setInterval(tick, 2000);
    return () => clearInterval(t);
  });
</script>

<div class="jobbar" role="status">
  <strong>{job.label}</strong>
  <span>{t.phase[job.phase]}{job.total ? ` ${job.done.toLocaleString()} / ${job.total.toLocaleString()}` : job.done ? ` ${job.done.toLocaleString()}` : ""}</span>
  <progress max={job.total || 1} value={job.total ? job.done : undefined}></progress>
  <span class="current" title={job.current}>{job.current}</span>
  <span class="muted small" title={t.job.memoryTitle}>
    {#if pageHeap}{t.job.page} {formatBytes(pageHeap)}{/if}
    {#if job.heapBytes}· {t.job.decoder} {formatBytes(job.heapBytes)}{/if}
    {#if storage}· {t.job.stored} {formatBytes(storage.usage)}{/if}
  </span>
  <button class="small" onclick={() => job.controller.abort()}>{t.job.stop}</button>
</div>
