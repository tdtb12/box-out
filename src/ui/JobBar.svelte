<script lang="ts">
  import { onMount } from "svelte";
  import { storageEstimate } from "../store/db";
  import { type JobState, formatBytes } from "./state.svelte";

  let { job }: { job: JobState } = $props();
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
  <span>{job.phase}{job.total ? ` ${job.done.toLocaleString()} / ${job.total.toLocaleString()}` : job.done ? ` ${job.done.toLocaleString()}` : ""}</span>
  <progress max={job.total || 1} value={job.total ? job.done : undefined}></progress>
  <span class="current" title={job.current}>{job.current}</span>
  <span class="muted small" title="JavaScript heap of this page and of the latest image decoder, and this site's storage use">
    {#if pageHeap}page {formatBytes(pageHeap)}{/if}
    {#if job.heapBytes}· decoder {formatBytes(job.heapBytes)}{/if}
    {#if storage}· stored {formatBytes(storage.usage)}{/if}
  </span>
  <button class="small" onclick={() => job.controller.abort()}>Stop</button>
</div>
