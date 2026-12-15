<script lang="ts">
  import type { Action } from "../core/types";
  import { nameOf } from "../core/types";
  import { formatTaken } from "../core/metadata";
  import { app, formatBytes, type ReviewItem } from "./state.svelte";
  import { thumb } from "./thumb";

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

  const src = $derived(item.shown ? (item.shown.source === "heuristic" ? "local" : item.shown.model || item.shown.source) : "");
</script>

<article class="card final-{item.final}" class:keeper class:focused class:selected aria-current={focused ? "true" : undefined} aria-label={nameOf(item.relPath)}>
  <div class="cardhead">
    {#if onSelect}
      <button class="select" role="checkbox" aria-checked={selected} aria-label="Select {nameOf(item.relPath)}" title={selected ? "Deselect" : "Select"} onclick={onSelect}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5 6.5 11.5 12.5 5" /></svg>
      </button>
    {/if}
    {#if code}<span class="code">{code}</span>{/if}
    {#if item.kind !== "photo"}<span class="kind">{item.kind === "live" ? "LIVE" : "VIDEO"}</span>{/if}
    <span class="spacer"></span>
    <span class="badge pill {item.final}">{item.final === "delete" ? "DELETE" : "KEEP"}{item.decision ? " · you" : ""}</span>
  </div>
  <button class="thumbwrap" onclick={onOpen} title="Open (Enter)">
    <img use:thumb={item.relPath} alt="" loading="lazy" />
  </button>
  <div class="meta">
    <span class="name" title={item.relPath}>{nameOf(item.relPath)}</span>
    <span class="mono">{formatTaken(item.takenAt, app.lib?.settings.tz)} · {formatBytes(item.size)}</span>
    <span class="reason" title={item.error ?? item.shown?.reason}>{item.shown?.reason ?? item.error ?? ""}</span>
    {#if item.shown}<span class="by">{item.shown.category}{src ? ` · ${src}` : ""}</span>{/if}
  </div>
  <div class="actions">
    <button class="small k" aria-pressed={item.decision === "keep"} onclick={() => onDecide("keep")}>Keep</button>
    <button class="small d" aria-pressed={item.decision === "delete"} onclick={() => onDecide("delete")}>Delete</button>
    {#if onOnly}<button class="small" title="Keep this one, delete the rest of the group" onclick={onOnly}>Only this</button>{/if}
  </div>
</article>
