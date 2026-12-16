<script lang="ts">
  import type { Action } from "../core/types";
  import { nameOf } from "../core/types";
  import { formatTaken } from "../core/metadata";
  import { app, formatBytes, type ReviewItem } from "./state.svelte";
  import { thumb } from "./thumb";
  import { i18n } from "./i18n/locale.svelte";
  import { reasonText } from "./i18n/reason";

  let {
    item,
    code,
    keeper = false,
    focused = false,
    selected = false,
    onDecide,
    onOnly,
    onOpen,
    onSelect,
  }: {
    item: ReviewItem;
    /** Frame number printed on the frame edge, e.g. "07". */
    code?: string;
    keeper?: boolean;
    /** The keyboard cursor of the browse grid or strip. */
    focused?: boolean;
    /** Part of the multi-selection the bulk Keep / Delete / Clear act on. */
    selected?: boolean;
    onDecide: (action: Action) => void;
    onOnly?: () => void;
    onOpen: () => void;
    /** Shows the select box; called when it is clicked. */
    onSelect?: () => void;
  } = $props();

  const t = $derived(i18n.t);
  const src = $derived(item.shown ? (item.shown.source === "heuristic" ? t.source.local : item.shown.model || item.shown.source) : "");
  const reason = $derived(item.shown ? reasonText(t, item.shown) : (item.error ?? ""));
</script>

<article class="card final-{item.final}" class:keeper class:focused class:selected aria-current={focused ? "true" : undefined} aria-label={nameOf(item.relPath)}>
  <div class="cardhead">
    {#if onSelect}
      <button class="select" role="checkbox" aria-checked={selected} aria-label={t.card.select(nameOf(item.relPath))} title={selected ? t.card.deselectTitle : t.card.selectTitle} onclick={onSelect}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 5" /></svg>
      </button>
    {/if}
    {#if code}<span class="code">{code}</span>{/if}
    {#if item.kind !== "photo"}<span class="kind">{item.kind === "live" ? t.common.live : t.common.video}</span>{/if}
    <span class="spacer"></span>
    <span class="badge pill {item.final}">{item.final === "delete" ? t.common.deleteUpper : t.common.keepUpper}{item.decision ? ` · ${t.common.you}` : ""}</span>
  </div>
  <button class="thumbwrap" onclick={onOpen} title={t.common.openEnter}>
    <img use:thumb={item.relPath} alt="" loading="lazy" />
  </button>
  <div class="meta">
    <span class="name" title={item.relPath}>{nameOf(item.relPath)}</span>
    <span class="mono">{formatTaken(item.takenAt, app.lib?.settings.tz)} · {formatBytes(item.size)}</span>
    <span class="reason" title={item.error ?? reason}>{reason}</span>
    {#if item.shown}<span class="by">{t.category[item.shown.category]}{src ? ` · ${src}` : ""}</span>{/if}
  </div>
  <div class="actions">
    <button class="small k" aria-pressed={item.decision === "keep"} onclick={() => onDecide("keep")}>{t.common.keep}</button>
    <button class="small d" aria-pressed={item.decision === "delete"} onclick={() => onDecide("delete")}>{t.common.delete}</button>
    {#if onOnly}<button class="small" title={t.card.onlyThisTitle} onclick={onOnly}>{t.card.onlyThis}</button>{/if}
  </div>
</article>
