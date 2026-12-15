<script lang="ts">
  import type { Snippet } from "svelte";

  /** Rows of known size; only the visible ones (plus a few) are mounted, so a 100k-item
   * library costs the same DOM and thumbnail memory as one screenful. Give either one
   * `rowHeight` for every row, or `offsets` (`count + 1` cumulative pixel starts) for mixed sizes.
   * `axis: "x"` lays rows out left to right (the single-line filmstrip); sizes are then widths.
   * `sticky` renders over the leading edge for the first visible row; `stickyHeight` keeps
   * `scrollToIndex` from parking a row underneath it. */
  let {
    count,
    rowHeight = 0,
    offsets,
    row,
    sticky,
    stickyHeight = 0,
    axis = "y",
    label,
  }: {
    count: number;
    rowHeight?: number;
    offsets?: ArrayLike<number>;
    row: Snippet<[number]>;
    sticky?: Snippet<[number]>;
    stickyHeight?: number;
    axis?: "x" | "y";
    label?: string;
  } = $props();
  let viewport: HTMLDivElement;
  let scrollPos = $state(0);
  let height = $state(800);
  let width = $state(1200);
  const OVERSCAN = 2;
  const horizontal = $derived(axis === "x");
  const extent = $derived(horizontal ? width : height);

  const top = (i: number) => (offsets ? offsets[i] : i * rowHeight);

  /** Last row whose start is at or before `y`. */
  function rowAt(y: number): number {
    if (!offsets) return Math.min(Math.max(0, count - 1), Math.floor(y / rowHeight));
    let lo = 0;
    let hi = count - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (offsets[mid] <= y) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  const first = $derived(count ? rowAt(scrollPos) : 0);
  const start = $derived(Math.max(0, first - OVERSCAN));
  const end = $derived(count ? Math.min(count, rowAt(scrollPos + extent) + 1 + OVERSCAN) : 0);
  const visible = $derived(Array.from({ length: Math.max(0, end - start) }, (_, i) => start + i));

  const pos = () => (horizontal ? viewport.scrollLeft : viewport.scrollTop);
  const setPos = (v: number) => {
    if (horizontal) viewport.scrollLeft = v;
    else viewport.scrollTop = v;
  };

  /** Scrolls the least distance that brings row `i` fully into view. */
  export function scrollToIndex(i: number): void {
    const t = top(i);
    const b = top(i + 1);
    if (t < pos() + stickyHeight) setPos(t - stickyHeight);
    else if (b > pos() + extent) setPos(b - extent);
  }

  /** Winds the list about one screenful forward (1) or back (-1), keeping a little overlap. */
  export function page(dir: 1 | -1): void {
    const delta = dir * Math.max(extent * 0.8, rowHeight || 0);
    viewport.scrollBy(horizontal ? { left: delta, behavior: "smooth" } : { top: delta, behavior: "smooth" });
  }

  // A mouse wheel scrolls vertically; on the strip it should wind the film instead.
  // Non-passive so it can take over the scroll, which an onwheel attribute cannot.
  $effect(() => {
    if (!horizontal) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      viewport.scrollLeft += e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
      e.preventDefault();
    };
    viewport.addEventListener("wheel", onWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", onWheel);
  });
</script>

<div
  class="viewport"
  class:x={horizontal}
  role={label ? "region" : undefined}
  aria-label={label}
  bind:this={viewport}
  bind:clientHeight={height}
  bind:clientWidth={width}
  onscroll={() => (scrollPos = pos())}
>
  {#if sticky && count}<div class="sticky" aria-hidden="true">{@render sticky(first)}</div>{/if}
  {#if horizontal}
    <div style="width:{top(count)}px; height:100%; position:relative; flex:none">
      {#each visible as i (i)}
        <div style="position:absolute; left:{top(i)}px; top:0; bottom:0; width:{top(i + 1) - top(i)}px">{@render row(i)}</div>
      {/each}
    </div>
  {:else}
    <div style="height:{top(count)}px; position:relative">
      {#each visible as i (i)}
        <div style="position:absolute; top:{top(i)}px; left:0; right:0; height:{top(i + 1) - top(i)}px">{@render row(i)}</div>
      {/each}
    </div>
  {/if}
</div>
