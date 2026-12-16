<script lang="ts" module>
  export type SliderKey = "similarity" | "blurThreshold" | "darkThreshold" | "minVideoSeconds";
</script>

<script lang="ts">
  /** Real photos from this library around the cut-off of the slider being adjusted: the ones that switch
   * verdict between the saved and the new value, and the nearest on either side. */
  import { type ImpactSnapshot, type PairPreview, countBelow, pairPreview } from "../core/impact";
  import { type Settings, nameOf } from "../core/types";
  import { type EdgeRow, type EdgeRows, type ScoreIndex, edgeRows } from "../jobs/impact";
  import type { LibraryDB } from "../store/db";
  import { thumb } from "./thumb";
  import { i18n } from "./i18n/locale.svelte";

  let {
    db,
    snapshot,
    settings,
    active,
  }: {
    db: LibraryDB | null;
    snapshot: ImpactSnapshot | null;
    settings: Settings;
    /** The slider being adjusted (or last touched) and its current, unsaved value. */
    active: { key: SliderKey; draft: number } | null;
  } = $props();

  type ThresholdKey = Exclude<SliderKey, "similarity">;
  const t = $derived(i18n.t.edge);
  const cat = $derived(i18n.t.category);
  const META = $derived<Record<ThresholdKey, { label: string; index: ScoreIndex; score: string; flag: string; fmt: (v: number) => string; values: (s: ImpactSnapshot) => Float64Array }>>({
    blurThreshold: { label: t.blur, index: "sharpness", score: t.scoreSharpness, flag: cat.blurry, fmt: (v) => v.toFixed(0), values: (s) => s.sharpness },
    darkThreshold: { label: t.dark, index: "brightness", score: t.scoreBrightness, flag: cat.dark, fmt: (v) => v.toFixed(0), values: (s) => s.brightness },
    minVideoSeconds: { label: t.minVideo, index: "duration", score: t.scoreLength, flag: cat.accidental, fmt: (v) => `${v.toFixed(1)}s`, values: (s) => s.videoDurations },
  });

  // Rows are tagged with the query they answer, so a switch of slider never shows another slider's photos.
  let result = $state.raw<{ key: ThresholdKey; saved: number; draft: number; rows: EdgeRows } | null>(null);
  let token = 0;

  $effect(() => {
    const a = active;
    const d = db;
    if (!a || a.key === "similarity" || !d || !snapshot?.total) return;
    const key = a.key;
    const saved = settings[key];
    const draft = a.draft;
    const mine = ++token;
    // One query per frame while dragging; a newer value cancels the pending one, a stale answer is dropped.
    const raf = requestAnimationFrame(() => {
      edgeRows(d, META[key].index, saved, draft).then(
        (rows) => { if (mine === token) result = { key, saved, draft, rows }; },
        (e) => console.warn("Preview query failed", e),
      );
    });
    return () => cancelAnimationFrame(raf);
  });

  const threshold = $derived(active && active.key !== "similarity" && result?.key === active.key ? result : null);
  const meta = $derived(threshold ? META[threshold.key] : null);
  const changedTotal = $derived.by(() => {
    if (!threshold || !snapshot) return 0;
    const v = META[threshold.key].values(snapshot);
    const lo = Math.min(threshold.saved, threshold.draft);
    const hi = Math.max(threshold.saved, threshold.draft);
    return countBelow(v, hi) - countBelow(v, lo);
  });
  const raising = $derived(threshold ? threshold.draft > threshold.saved : false);

  const pairs = $derived(active?.key === "similarity" && snapshot?.total ? pairPreview(snapshot, settings.similarity, active.draft) : null);
  /** Consecutive pairs with the same change, so each heading is shown once. */
  const pairSections = $derived.by(() => {
    const out: { change: PairPreview["change"]; items: PairPreview[] }[] = [];
    for (const p of pairs ?? []) {
      if (out.at(-1)?.change !== p.change) out.push({ change: p.change, items: [] });
      out.at(-1)!.items.push(p);
    }
    return out;
  });
  const PAIR_HEADING = $derived({ join: t.pairJoin, split: t.pairSplit, in: t.pairIn, out: t.pairOut });
  const fmtDistance = (d: number) => (Number.isInteger(d) ? String(d) : d.toFixed(1));
</script>

{#snippet tile(r: EdgeRow, changed: boolean)}
  {@const flagged = r.value < threshold!.draft}
  <figure class="edge-tile" class:changed title={nameOf(r.relPath)}>
    <div class="edge-thumb"><img use:thumb={r.relPath} alt={nameOf(r.relPath)} /></div>
    <figcaption>
      <span class="mono">{meta!.fmt(r.value)}</span>
      <span class="pill {flagged ? 'delete' : 'keep'}">{flagged ? meta!.flag : t.kept}</span>
      {#if changed}<span class="edge-change">{raising ? t.newly(meta!.flag) : t.noLonger(meta!.flag)}</span>{/if}
    </figcaption>
  </figure>
{/snippet}

{#snippet cut(label: string, value: number, ghost: boolean)}
  <div class="edge-cut" class:ghost aria-hidden="true"><span>{label} {meta!.fmt(value)}</span></div>
{/snippet}

<section class="edge-preview" aria-label={t.label} data-testid="edge-preview">
  {#if !active}
    <p class="small muted">{t.moveSlider}</p>
  {:else if !snapshot?.total}
    <p class="small muted">{t.runFirst}</p>
  {:else if pairs}
    <p class="small muted edge-legend">{t.pairLegend(active.draft)}</p>
    {#if !pairs.length}
      <p class="small muted">{t.noPairs}</p>
    {:else}
      <div class="edge-pairs">
        {#each pairSections as sec (sec.change)}
          <div class="edge-pair-group">
            <span class="edge-change">{PAIR_HEADING[sec.change]}</span>
            <div class="edge-pair-row">
              {#each sec.items as p (p.pair.a + "|" + p.pair.b)}
                <figure class="edge-pair" class:changed={p.change === "join" || p.change === "split"} data-change={p.change}>
                  <div class="edge-pair-imgs">
                    <div class="edge-thumb"><img use:thumb={p.pair.a} alt={nameOf(p.pair.a)} title={nameOf(p.pair.a)} /></div>
                    <div class="edge-thumb"><img use:thumb={p.pair.b} alt={nameOf(p.pair.b)} title={nameOf(p.pair.b)} /></div>
                  </div>
                  <figcaption><span class="mono">{t.distance(fmtDistance(p.pair.distance))}</span></figcaption>
                </figure>
              {/each}
            </div>
          </div>
        {/each}
      </div>
    {/if}
  {:else if threshold && meta}
    {@const r = threshold.rows}
    <p class="small muted edge-legend">
      {t.legend(meta.label, meta.score, meta.flag)}
      {#if changedTotal}<strong>{changedTotal.toLocaleString()}</strong> {raising ? t.become(meta.flag) : t.stopBeing(meta.flag)} {t.between(meta.fmt(threshold.saved), meta.fmt(threshold.draft))}
      {:else if threshold.saved !== threshold.draft}{t.nothingBetween(meta.fmt(Math.min(threshold.saved, threshold.draft)), meta.fmt(Math.max(threshold.saved, threshold.draft)))}{/if}
    </p>
    {#if !r.below.length && !r.changed.length && !r.above.length}
      <p class="small muted">{t.noScore(meta.score)}</p>
    {:else}
      <div class="edge-strip">
        {#each r.below as row (row.relPath)}{@render tile(row, false)}{/each}
        {#if threshold.saved === threshold.draft}
          {@render cut(t.cut, threshold.draft, false)}
        {:else}
          {@render cut(raising ? t.saved : t.new, Math.min(threshold.saved, threshold.draft), raising)}
          {#each r.changed as row (row.relPath)}{@render tile(row, true)}{/each}
          {#if changedTotal > r.changed.length}<div class="edge-more small mono">{t.more((changedTotal - r.changed.length).toLocaleString())}</div>{/if}
          {@render cut(raising ? t.new : t.saved, Math.max(threshold.saved, threshold.draft), !raising)}
        {/if}
        {#each r.above as row (row.relPath)}{@render tile(row, false)}{/each}
      </div>
    {/if}
  {/if}
</section>
