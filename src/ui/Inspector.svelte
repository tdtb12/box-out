<script lang="ts">
  import type { Action } from "../core/types";
  import { nameOf } from "../core/types";
  import { formatTaken } from "../core/metadata";
  import { app, formatBytes, type ReviewItem } from "./state.svelte";
  import { thumb } from "./thumb";
  import { i18n } from "./i18n/locale.svelte";
  import { reasonText } from "./i18n/reason";

  /** Details of the frame under the strip's cursor: the flatbed's viewer and log sheet. Shows the
   * stored thumbnail only; the original loads in the viewer (Enter), one at a time. */
  let {
    item,
    code,
    position,
    total,
    onDecide,
    onOpen,
  }: {
    item: ReviewItem;
    code: string;
    position: number;
    total: number;
    onDecide: (a: Action | null) => void;
    onOpen: () => void;
  } = $props();

  const t = $derived(i18n.t);
  const src = $derived(item.shown ? (item.shown.source === "heuristic" ? t.source.localAnalysis : item.shown.model || item.shown.source) : "");
</script>

<section class="inspector final-{item.final}" aria-label={t.inspector.label}>
  <button class="screen" onclick={onOpen} title={t.common.openEnter}>
    <img use:thumb={item.relPath} alt="" />
  </button>
  <div class="sheet">
    <div class="row">
      <span class="code-tag">{code}</span>
      <span class="pill {item.final}">{item.final === "delete" ? t.common.deleteUpper : t.common.keepUpper}{item.decision ? ` · ${t.common.you}` : ""}</span>
      {#if item.kind !== "photo"}<span class="pill">{item.kind === "live" ? t.common.live : t.common.video}</span>{/if}
      <span class="spacer"></span>
      <span class="mono muted">{position.toLocaleString()} / {total.toLocaleString()}</span>
    </div>
    <h3 class="title" title={item.relPath}>{nameOf(item.relPath)}</h3>
    <dl class="facts">
      <dt>{t.inspector.path}</dt><dd class="mono" title={item.relPath}>{item.relPath}</dd>
      <dt>{t.inspector.taken}</dt><dd class="mono">{formatTaken(item.takenAt, app.lib?.settings.tz)} <span class="muted">({item.takenSource})</span></dd>
      <dt>{t.inspector.size}</dt><dd class="mono">{formatBytes(item.size)}{item.companions ? t.inspector.companions(item.companions) : ""}</dd>
      {#if item.shown}
        <dt>{t.inspector.reason}</dt><dd>{t.category[item.shown.category]}: {reasonText(t, item.shown)} <span class="muted small">{t.inspector.by(src)}</span></dd>
      {:else if item.error}
        <dt>{t.inspector.error}</dt><dd>{item.error}</dd>
      {/if}
    </dl>
    <div class="row">
      <button class="k" aria-pressed={item.decision === "keep"} onclick={() => onDecide("keep")}>{t.common.keep} <kbd>k</kbd></button>
      <button class="d" aria-pressed={item.decision === "delete"} onclick={() => onDecide("delete")}>{t.common.delete} <kbd>d</kbd></button>
      <button disabled={!item.decision} onclick={() => onDecide(null)}>{t.common.undoMark} <kbd>u</kbd></button>
      <button onclick={onOpen}>{t.common.open} <kbd>Enter</kbd></button>
    </div>
  </div>
</section>
