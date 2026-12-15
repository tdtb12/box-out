<script lang="ts">
  import type { Action } from "../core/types";
  import { nameOf } from "../core/types";
  import { formatTaken } from "../core/metadata";
  import { app, formatBytes, type ReviewItem } from "./state.svelte";
  import { thumb } from "./thumb";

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

  const src = $derived(item.shown ? (item.shown.source === "heuristic" ? "local analysis" : item.shown.model || item.shown.source) : "");
</script>

<section class="inspector final-{item.final}" aria-label="Selected frame">
  <button class="screen" onclick={onOpen} title="Open (Enter)">
    <img use:thumb={item.relPath} alt="" />
  </button>
  <div class="sheet">
    <div class="row">
      <span class="code-tag">{code}</span>
      <span class="pill {item.final}">{item.final === "delete" ? "DELETE" : "KEEP"}{item.decision ? " · you" : ""}</span>
      {#if item.kind !== "photo"}<span class="pill">{item.kind === "live" ? "LIVE" : "VIDEO"}</span>{/if}
      <span class="spacer"></span>
      <span class="mono muted">{position.toLocaleString()} / {total.toLocaleString()}</span>
    </div>
    <h3 class="title" title={item.relPath}>{nameOf(item.relPath)}</h3>
    <dl class="facts">
      <dt>Path</dt><dd class="mono" title={item.relPath}>{item.relPath}</dd>
      <dt>Taken</dt><dd class="mono">{formatTaken(item.takenAt, app.lib?.settings.tz)} <span class="muted">({item.takenSource})</span></dd>
      <dt>Size</dt><dd class="mono">{formatBytes(item.size)}{item.companions ? ` + ${item.companions} companion file${item.companions === 1 ? "" : "s"}` : ""}</dd>
      {#if item.shown}
        <dt>Reason</dt><dd>{item.shown.category}: {item.shown.reason} <span class="muted small">by {src}</span></dd>
      {:else if item.error}
        <dt>Error</dt><dd>{item.error}</dd>
      {/if}
    </dl>
    <div class="row">
      <button class="k" aria-pressed={item.decision === "keep"} onclick={() => onDecide("keep")}>Keep <kbd>k</kbd></button>
      <button class="d" aria-pressed={item.decision === "delete"} onclick={() => onDecide("delete")}>Delete <kbd>d</kbd></button>
      <button disabled={!item.decision} onclick={() => onDecide(null)}>Undo mark <kbd>u</kbd></button>
      <button onclick={onOpen}>Open <kbd>Enter</kbd></button>
    </div>
  </div>
</section>
