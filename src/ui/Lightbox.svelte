<script lang="ts">
  import { onMount } from "svelte";
  import type { Action } from "../core/types";
  import { nameOf } from "../core/types";
  import { formatTaken } from "../core/metadata";
  import { app, formatBytes, type ReviewItem } from "./state.svelte";
  import { i18n } from "./i18n/locale.svelte";
  import { reasonText } from "./i18n/reason";

  /** `list` is live: a decision replaces its rows, and under a verdict filter may drop the open one. */
  let { list, index = $bindable(), onDecide, onClose }: { list: ReviewItem[]; index: number; onDecide: (item: ReviewItem, a: Action | null) => void; onClose: () => void } = $props();

  const t = $derived(i18n.t);
  const item = $derived(list[Math.min(index, list.length - 1)]);
  // Keyed on the path, not the row: a decision replaces the row object, and that must not reload the original.
  const relPath = $derived(item.relPath);
  let url = $state<string | null>(null);
  let fallback = $state(false);

  $effect(() => {
    if (index > list.length - 1) index = list.length - 1;
  });

  // Only the open item's original is held, as an object URL streamed by the browser.
  $effect(() => {
    const current = relPath;
    let mine: string | null = null;
    let cancelled = false;
    fallback = false;
    url = null;
    (async () => {
      try {
        const file = app.source ? await app.source.getFile(current) : null;
        if (cancelled) return;
        if (file) mine = URL.createObjectURL(file);
        else {
          const t = await app.db?.get("thumbs", current);
          if (cancelled || !t) return;
          mine = URL.createObjectURL(t);
          fallback = true;
        }
        url = mine;
      } catch {
        fallback = true;
      }
    })();
    return () => {
      cancelled = true;
      if (mine) URL.revokeObjectURL(mine);
    };
  });

  async function onImgError() {
    // e.g. HEIC in Chrome: show the stored thumbnail instead of nothing.
    if (fallback) return;
    const t = await app.db?.get("thumbs", item.relPath);
    if (t) {
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(t);
      fallback = true;
    }
  }

  onMount(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") index = Math.min(list.length - 1, index + 1);
      else if (e.key === "ArrowLeft") index = Math.max(0, index - 1);
      else if (e.key === "k") onDecide(item, "keep");
      else if (e.key === "d") onDecide(item, "delete");
      else if (e.key === "u") onDecide(item, null);
      else return;
      e.preventDefault();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });
</script>

<!-- Esc closes from the keyboard; this is the pointer's way out. -->
<!-- svelte-ignore a11y_click_events_have_key_events -->
<div class="lightbox" role="dialog" tabindex="-1" aria-modal="true" aria-label={nameOf(item.relPath)} onclick={(e) => e.target === e.currentTarget && onClose()}>
  <div class="lbpanel final-{item.final}">
    <header class="lbhead">
      <span class="chip">{String(index + 1).padStart(2, "0")}</span>
      <div class="grow">
        <h3 title={item.relPath}>{nameOf(item.relPath)}</h3>
        <p class="mono" title={item.relPath}>{item.relPath}</p>
        <p class="mono">{formatTaken(item.takenAt, app.lib?.settings.tz)} ({item.takenSource}) · {formatBytes(item.size)}{item.companions ? t.lightbox.companions(item.companions) : ""}{fallback ? t.lightbox.showingThumb : ""}</p>
      </div>
      <span class="mono muted">{(index + 1).toLocaleString()} / {list.length.toLocaleString()}</span>
      <button class="round" aria-label={t.lightbox.previous} title={t.lightbox.previousTitle} disabled={index === 0} onclick={() => (index = Math.max(0, index - 1))}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4.5 7 10l5.5 5.5" /></svg>
      </button>
      <button class="round" aria-label={t.lightbox.next} title={t.lightbox.nextTitle} disabled={index >= list.length - 1} onclick={() => (index = Math.min(list.length - 1, index + 1))}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 4.5 13 10l-5.5 5.5" /></svg>
      </button>
      <button class="round" aria-label={t.lightbox.close} title={t.lightbox.closeTitle} onclick={onClose}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15" /></svg>
      </button>
    </header>
    <div class="stage">
      {#if url}
        {#if item.kind === "video" && !fallback}
          <!-- svelte-ignore a11y_media_has_caption -->
          <video src={url} controls autoplay muted></video>
        {:else}
          <img src={url} alt={nameOf(item.relPath)} onerror={onImgError} />
        {/if}
      {/if}
    </div>
    <footer class="lbfoot">
      <span class="pill {item.final}">{item.final === "delete" ? t.common.deleteUpper : t.common.keepUpper}{item.decision ? ` · ${t.common.you}` : ""}</span>
      <span class="flag">{item.shown ? `${t.category[item.shown.category]}: ${reasonText(t, item.shown)}` : (item.error ?? t.lightbox.noVerdict)}</span>
      <button class="k" aria-pressed={item.decision === "keep"} onclick={() => onDecide(item, "keep")}>{t.common.keep} <kbd>k</kbd></button>
      <button class="danger" onclick={() => onDecide(item, "delete")}>{t.common.delete} <kbd>d</kbd></button>
      {#if item.decision}<button onclick={() => onDecide(item, null)}>{t.common.undoMark} <kbd>u</kbd></button>{/if}
    </footer>
  </div>
</div>
