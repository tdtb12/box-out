<script lang="ts">
  import { onMount, tick } from "svelte";
  import { buildBrowse, buildStrip, frameCode, moveFocus, type DayRow, type Move } from "../core/browse";
  import { CATEGORIES, type Action } from "../core/types";
  import { apply, deletedRoot, exportBatch } from "../jobs/apply";
  import { DELETED_DIR_NAME, HandleSource } from "../platform/files";
  import { setDecisions } from "../store/db";
  import { app, formatBytes, type ReviewItem } from "./state.svelte";
  import { hscroll, revealX } from "./hscroll";
  import Card from "./Card.svelte";
  import Inspector from "./Inspector.svelte";
  import Lightbox from "./Lightbox.svelte";
  import VirtualList from "./VirtualList.svelte";
  import { i18n } from "./i18n/locale.svelte";
  import { reasonText } from "./i18n/reason";

  const t = $derived(i18n.t.review);
  const c = $derived(i18n.t.common);

  type View = "groups" | "all";
  /** How "All photos & videos" lays out: one horizontal filmstrip, or a reel of rows. */
  type Reel = "single" | "multi";
  const REEL_KEY = "box-out:reel";
  /** Null until the user picks a view: then it follows whether there are any groups. */
  let chosenView = $state<View | null>(null);
  let reel = $state<Reel>(readReel());
  let finalFilter = $state<"all" | Action>("all");
  let category = $state("");
  let query = $state("");
  let width = $state(1200);
  let focusedGroup = $state(0);
  /** Index of the keyboard cursor within the focused look-alike group. */
  let focusedCard = $state(0);
  /** relPaths ticked for a bulk mark. Replaced, never mutated, so it stays a plain Set. */
  let selected = $state.raw<Set<string>>(new Set());
  let root: HTMLDivElement;
  /** Index into `browse.items`. */
  let focusedItem = $state(0);
  /** `group` null means the browse grid; the viewer walks the live list, so its badges follow decisions. */
  let lightbox = $state<{ group: number | null; index: number } | null>(null);
  let applyDialog: HTMLDialogElement;
  let list = $state<ReturnType<typeof VirtualList>>();
  let grid = $state<ReturnType<typeof VirtualList>>();
  let stripList = $state<ReturnType<typeof VirtualList>>();

  // Keep in step with styles.css (.gridrow, .card, .dayhead, .grouprow, .housing, .splice).
  const PAGE_MAX = 1360;
  const PAGE_PAD = 24;
  /** Side padding plus border of the reel band around the multi-row grid. */
  const BAND_PAD = 17;
  const GUTTER = 16;
  const MIN_CARD_W = 240;
  const MAX_COLS = 4;
  const CARD_H = 380;
  /** Gap above the band, the day title, and the top sprocket row. */
  const DAY_H = 72;
  /** 12 above the cards; 12, a 14 px sprocket row and 10 below. */
  const GRID_ROW_H = CARD_H + 48;
  const GROUP_H = 540;
  const FRAME_W = 280 + GUTTER;
  const SPLICE_W = 152;
  // A burst can hold hundreds of shots; a row mounts at most this many cards (and thumbnails).
  const MAX_ROW_CARDS = 24;
  const cols = $derived(
    Math.min(MAX_COLS, Math.max(1, Math.floor((Math.min(width, PAGE_MAX) - 2 * PAGE_PAD - 2 * BAND_PAD + GUTTER) / (MIN_CARD_W + GUTTER)))),
  );

  function readReel(): Reel {
    try {
      return localStorage.getItem(REEL_KEY) === "single" ? "single" : "multi";
    } catch {
      return "multi";
    }
  }

  async function setReel(r: Reel) {
    reel = r;
    try {
      localStorage.setItem(REEL_KEY, r);
    } catch {
      // Storage blocked: the choice lasts for this visit.
    }
    await tick();
    scrollToFocus();
  }

  const groups = $derived.by(() => {
    const map = new Map<string, ReviewItem[]>();
    for (const it of app.items) {
      if (!it.groupSig) continue;
      let g = map.get(it.groupSig);
      if (!g) map.set(it.groupSig, (g = []));
      g.push(it);
    }
    return [...map.values()];
  });

  const filtered = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return app.items.filter(
      (it) =>
        (finalFilter === "all" || it.final === finalFilter) &&
        (!category || it.shown?.category === category) &&
        (!q ||
          it.relPath.toLowerCase().includes(q) ||
          (it.shown != null && (it.shown.reason.toLowerCase().includes(q) || reasonText(i18n.t, it.shown).toLowerCase().includes(q)))),
    );
  });

  const view = $derived<View>(chosenView ?? (groups.length ? "groups" : "all"));
  const browse = $derived(buildBrowse(filtered, cols, DAY_H, GRID_ROW_H));
  const strip = $derived(view === "all" && reel === "single" ? buildStrip(browse, SPLICE_W, FRAME_W) : null);
  const focusIndex = $derived(Math.min(focusedItem, browse.items.length - 1));
  const focused = $derived(browse.items[focusIndex]);
  const focusedDay = $derived(focused ? browse.rows[browse.rowOf[focusIndex]] : null);
  const lightboxList = $derived(lightbox ? (lightbox.group === null ? browse.items : (groups[lightbox.group] ?? [])) : []);

  const toDelete = $derived(app.items.filter((it) => it.final === "delete"));
  const deleteBytes = $derived(toDelete.reduce((n, it) => n + it.size, 0));
  const deleteFiles = $derived(toDelete.reduce((n, it) => n + 1 + it.companions, 0));

  /** Selected items still in the library (an apply removes some), in library order. */
  const selectedItems = $derived(selected.size ? app.items.filter((it) => selected.has(it.relPath)) : []);

  async function persist(changes: Map<string, Action | null>) {
    await setDecisions(app.db!, changes);
    app.patchDecisions(changes);
  }

  function toggleSelect(item: ReviewItem) {
    const next = new Set(selected);
    if (!next.delete(item.relPath)) next.add(item.relPath);
    selected = next;
  }

  function clearSelection() {
    selected = new Set();
  }

  /** Sets (never toggles) the same decision on every selected item; null clears their marks. */
  function bulk(action: Action | null) {
    const changes = new Map(selectedItems.map((it): [string, Action | null] => [it.relPath, action]));
    clearSelection();
    void persist(changes);
  }

  /** Clicking the decision already chosen clears it, so the suggestion counts again. Null clears it outright. */
  function decide(item: ReviewItem, action: Action | null, toggle = true) {
    void persist(new Map([[item.relPath, toggle && item.decision === action ? null : action]]));
  }

  function onlyThis(group: ReviewItem[], keep: ReviewItem) {
    void persist(new Map(group.map((m) => [m.relPath, m.relPath === keep.relPath ? "keep" : "delete"])));
  }

  function suggestedKeeper(group: ReviewItem[]): string | undefined {
    return group.find((m) => m.final === "keep")?.relPath;
  }

  function formatDay(day: string): string {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return day || t.unknownDate;
    return new Date(`${day}T00:00:00Z`).toLocaleDateString(i18n.t.dateLocale, { timeZone: "UTC", weekday: "short", year: "numeric", month: "short", day: "numeric" });
  }

  function setFilter(apply: () => void) {
    apply();
    focusedItem = 0;
  }

  function scrollToFocus() {
    if (!browse.items.length) return;
    if (strip) stripList?.scrollToIndex(strip.segOf[focusIndex]);
    else grid?.scrollToIndex(browse.rowOf[focusIndex]);
  }

  function closeLightbox() {
    if (lightbox?.group === null) {
      focusedItem = lightbox.index;
      scrollToFocus();
    }
    lightbox = null;
  }

  $effect(() => {
    if (lightbox && !lightboxList.length) lightbox = null;
  });

  const GRID_MOVES: Record<string, Move> = {
    ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down", Home: "home", End: "end",
  };

  function onGridKey(e: KeyboardEvent): boolean {
    const item = browse.items[focusIndex];
    if (!item) return false;
    const move = GRID_MOVES[e.key];
    if (move) {
      focusedItem = moveFocus(browse, focusIndex, move, strip ? "strip" : "grid");
      // A clicked button keeps focus; drop it so Enter/Space open the card under the cursor instead of re-clicking it.
      if (document.activeElement instanceof HTMLButtonElement && document.activeElement.closest(".review")) document.activeElement.blur();
      scrollToFocus();
    } else if (e.key === "k") decide(item, "keep", false);
    else if (e.key === "d") decide(item, "delete", false);
    else if (e.key === "u") decide(item, null);
    else if ((e.key === "Enter" || e.key === " ") && !(e.target instanceof HTMLButtonElement)) lightbox = { group: null, index: focusIndex };
    else return false;
    return true;
  }

  function focusGroupCard(group: number, card: number) {
    focusedGroup = group;
    focusedCard = card;
  }

  /** Brings the focused group into view, then its focused card into view within the row. */
  async function revealGroupCard() {
    list?.scrollToIndex(focusedGroup);
    await tick();
    const row = root.querySelector<HTMLElement>(".grouprow.focused .cards");
    const card = row?.children[focusedCard];
    if (row && card instanceof HTMLElement) revealX(row, card);
  }

  /** Wind a look-alike row about a screenful sideways. */
  function windRow(e: MouseEvent, dir: 1 | -1) {
    const row = (e.currentTarget as HTMLElement).closest(".grouprow")?.querySelector<HTMLElement>(".cards");
    row?.scrollBy({ left: dir * row.clientWidth * 0.8, behavior: "smooth" });
  }

  function onGroupKey(e: KeyboardEvent): boolean {
    if (!groups.length) return false;
    const gi = Math.min(focusedGroup, groups.length - 1);
    const g = groups[gi];
    const last = Math.min(g.length, MAX_ROW_CARDS) - 1;
    const ci = Math.min(focusedCard, last);
    if (e.key === "ArrowDown") focusGroupCard(Math.min(groups.length - 1, gi + 1), 0);
    else if (e.key === "ArrowUp") focusGroupCard(Math.max(0, gi - 1), 0);
    else if (e.key === "ArrowRight") focusGroupCard(gi, Math.min(last, ci + 1));
    else if (e.key === "ArrowLeft") focusGroupCard(gi, Math.max(0, ci - 1));
    else if (/^[1-9]$/.test(e.key)) {
      const m = g[Number(e.key) - 1];
      if (m) onlyThis(g, m);
    } else if (e.key === "k") decide(g[ci], "keep", false);
    else if (e.key === "d") decide(g[ci], "delete", false);
    else if (e.key === "u") decide(g[ci], null);
    else if ((e.key === "Enter" || e.key === " ") && !(e.target instanceof HTMLButtonElement)) lightbox = { group: gi, index: ci };
    else return false;
    if (e.key.startsWith("Arrow")) {
      if (document.activeElement instanceof HTMLButtonElement && document.activeElement.closest(".review")) document.activeElement.blur();
      void revealGroupCard();
    }
    return true;
  }

  onMount(() => {
    const onKey = (e: KeyboardEvent) => {
      if (lightbox || applyDialog.open || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "Escape" && selected.size) {
        clearSelection();
        e.preventDefault();
        return;
      }
      if (view === "all" ? onGridKey(e) : onGroupKey(e)) e.preventDefault();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  async function runApply() {
    applyDialog.close();
    const db = app.db!;
    const src = app.source;
    if (src instanceof HandleSource) {
      const deleted = await deletedRoot(src, app.lib!.deletedRoot);
      const r = await app.runJob(i18n.t.job.apply, (job) => apply(db, app.lib!.name, src, deleted, job));
      if (!r) return;
      app.toast(t.moved(r.moved, `${app.lib!.deletedRoot?.name ?? DELETED_DIR_NAME}/${r.batchId}`, r.skipped.length), r.skipped.length ? "error" : "info");
      if (r.skipped.length) console.warn("box-out: skipped during apply", r.skipped);
    } else {
      const b = await exportBatch(db);
      if (b) app.toast(t.exportReady(b.id));
    }
    app.tab = "history";
  }
</script>

<div class="review" bind:this={root} bind:clientWidth={width}>
  <div class="reviewbar">
    <div class="bar">
      <div class="segmented" role="tablist" aria-label={t.tablist}>
        <button role="tab" aria-selected={view === "groups"} onclick={() => (chosenView = "groups")}>{t.lookAlikes} <span class="count">({groups.length})</span></button>
        <button role="tab" aria-selected={view === "all"} onclick={() => (chosenView = "all")}>{t.all} <span class="count">({app.items.length})</span></button>
      </div>
      {#if view === "all"}
        <select value={finalFilter} onchange={(e) => setFilter(() => (finalFilter = e.currentTarget.value as "all" | Action))} aria-label={t.show}>
          <option value="all">{t.everything}</option>
          <option value="delete">{t.markedDelete}</option>
          <option value="keep">{t.markedKeep}</option>
        </select>
        <select value={category} onchange={(e) => setFilter(() => (category = e.currentTarget.value))} aria-label={t.categoryLabel}>
          <option value="">{t.anyReason}</option>
          {#each CATEGORIES as cat (cat)}<option value={cat}>{i18n.t.category[cat]}</option>{/each}
        </select>
        <input type="search" placeholder={t.search} value={query} oninput={(e) => setFilter(() => (query = e.currentTarget.value))} />
      {/if}
      <span class="spacer"></span>
      <span class="tally"><strong>{toDelete.length.toLocaleString()}</strong> {t.toDelete} · <span class="mono">{formatBytes(deleteBytes)}</span></span>
      <button class="danger" disabled={!toDelete.length || !!app.job} onclick={() => applyDialog.showModal()}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 5.5h13M8 5.5V3.5h4v2M5.5 5.5l.8 11h7.4l.8-11M8.5 8.5v5M11.5 8.5v5" /></svg>
        {app.source instanceof HandleSource ? t.moveTo(toDelete.length.toLocaleString()) : t.exportTo(toDelete.length.toLocaleString())}
      </button>
    </div>
  </div>
  <div class="statusbar">
    <div class="bar">
      {#if selectedItems.length}
        <div class="selectbar" role="group" aria-label={t.selection}>
          <span class="tc"><strong>{selectedItems.length.toLocaleString()}</strong> {t.selected}</span>
          <button class="small k" onclick={() => bulk("keep")}>{c.keep}</button>
          <button class="small d" onclick={() => bulk("delete")}>{c.delete}</button>
          <button class="small" title={t.clearMarkTitle} onclick={() => bulk(null)}>{t.clearMark}</button>
          <button class="small" title={t.deselectTitle} onclick={clearSelection}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 5.5l9 9M14.5 5.5l-9 9" /></svg>
            {t.deselect}
          </button>
        </div>
      {:else if view === "groups"}
        {#if groups.length}<span class="tc">GRP {frameCode(Math.min(focusedGroup, groups.length - 1))} / {frameCode(groups.length - 1)}</span>{/if}
        <span class="hints"><kbd>↑</kbd><kbd>↓</kbd> {t.hintGroup} · <kbd>←</kbd><kbd>→</kbd> {t.hintFrame} · <kbd>k</kbd><kbd>d</kbd><kbd>u</kbd> {t.hintMark} · <kbd>1</kbd>–<kbd>9</kbd> {t.hintKeepOnly} · <kbd>Enter</kbd> {t.hintOpen}</span>
      {:else}
        {#if focused}<span class="tc">FR {frameCode(focusIndex)} / {frameCode(browse.items.length - 1)}</span>{/if}
        <span class="hints">
          <span>{t.framesOnReel(filtered.length)}</span> ·
          {#if reel === "single"}<kbd>←</kbd><kbd>→</kbd> {t.hintFrame} · <kbd>↑</kbd><kbd>↓</kbd> {t.hintDay}{:else}{t.hintArrows}{/if}
          · <kbd>k</kbd><kbd>d</kbd><kbd>u</kbd> {t.hintMark} · <kbd>Enter</kbd> {t.hintOpen}
        </span>
      {/if}
      {#if view === "all"}
        <span class="spacer"></span>
        <div class="segmented" role="group" aria-label={t.display}>
          <button aria-pressed={reel === "single"} onclick={() => setReel("single")} title={t.singleTitle}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="1.5" y="5" width="17" height="10" rx="2" /><path d="M7 5v10M13 5v10" /></svg>
            {t.single}
          </button>
          <button aria-pressed={reel === "multi"} onclick={() => setReel("multi")} title={t.multiTitle}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="1.5" y="2" width="7" height="7" rx="1.5" /><rect x="11.5" y="2" width="7" height="7" rx="1.5" /><rect x="1.5" y="11" width="7" height="7" rx="1.5" /><rect x="11.5" y="11" width="7" height="7" rx="1.5" /></svg>
            {t.multi}
          </button>
        </div>
      {/if}
    </div>
  </div>

  <div class="body">
    {#if !app.items.length}
      <div class="empty">{t.emptyAll}</div>
    {:else if view === "groups"}
      {#if !groups.length}
        <div class="empty">{t.emptyGroups}</div>
      {:else}
        <VirtualList bind:this={list} count={groups.length} rowHeight={GROUP_H}>
          {#snippet row(i)}
            {@const g = groups[i]}
            {@const keeperPath = suggestedKeeper(g)}
            <div class="grouprow" class:focused={i === focusedGroup}>
              <div class="grouphead">
                <span class="code-tag">G{frameCode(i)}</span>
                <strong>{formatDay(g[0].day)}</strong>
                <span class="muted">{t.similar(g.length, g[0].kind === "video")}</span>
                <span class="pill keep">{t.keepN(String(g.filter((m) => m.final === "keep").length))}</span>
                <span class="pill delete">{t.deleteN(String(g.filter((m) => m.final === "delete").length))}</span>
                <span class="spacer"></span>
                <span class="winds">
                  <button class="round back" aria-label={c.windBack} title={c.windBack} onclick={(e) => windRow(e, -1)}>
                    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4.5 7 10l5.5 5.5" /></svg>
                  </button>
                  <button class="round fwd" aria-label={c.windForward} title={c.windForward} onclick={(e) => windRow(e, 1)}>
                    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 4.5 13 10l-5.5 5.5" /></svg>
                  </button>
                </span>
              </div>
              <div class="housing">
                <div class="cards" use:hscroll>
                  {#each g.slice(0, MAX_ROW_CARDS) as m, j (m.relPath)}
                    <Card
                      item={m}
                      code={frameCode(j)}
                      keeper={m.relPath === keeperPath}
                      focused={i === focusedGroup && j === focusedCard}
                      selected={selected.has(m.relPath)}
                      onDecide={(a) => { focusGroupCard(i, j); decide(m, a); }}
                      onOnly={() => { focusGroupCard(i, j); onlyThis(g, m); }}
                      onOpen={() => { focusGroupCard(i, j); lightbox = { group: i, index: j }; }}
                      onSelect={() => { focusGroupCard(i, j); toggleSelect(m); }}
                    />
                  {/each}
                  {#if g.length > MAX_ROW_CARDS}
                    <button class="card more" onclick={() => { focusedGroup = i; lightbox = { group: i, index: MAX_ROW_CARDS }; }}>
                      {t.more(g.length - MAX_ROW_CARDS)}<br /><span class="small muted">{t.moreHint}</span>
                    </button>
                  {/if}
                </div>
              </div>
            </div>
          {/snippet}
        </VirtualList>
      {/if}
    {:else if !filtered.length}
      <div class="empty">{t.emptyFilter}</div>
    {:else if strip}
      <div class="flatbed">
        <section class="reel" aria-label={t.singleReel}>
          <div class="reelhead">
            <span class="label">{t.singleReel}</span>
            {#if focusedDay?.kind === "cards"}<span class="mono muted">{formatDay(focusedDay.header.day)}</span>{/if}
            <span class="spacer"></span>
            <button class="round" aria-label={c.windBack} title={c.windBack} onclick={() => stripList?.page(-1)}>
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4.5 7 10l5.5 5.5" /></svg>
            </button>
            <button class="round" aria-label={c.windForward} title={c.windForward} onclick={() => stripList?.page(1)}>
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 4.5 13 10l-5.5 5.5" /></svg>
            </button>
          </div>
          <div class="housing strip">
            <VirtualList bind:this={stripList} axis="x" count={strip.segments.length} offsets={strip.offsets} label={t.filmstrip}>
              {#snippet row(s)}
                {@const seg = strip!.segments[s]}
                {#if typeof seg === "number"}
                  {@const m = browse.items[seg]}
                  <div class="frame">
                    <Card
                      item={m}
                      code={frameCode(seg - strip!.dayAt(s).start)}
                      focused={seg === focusIndex}
                      selected={selected.has(m.relPath)}
                      onDecide={(a) => { focusedItem = seg; decide(m, a); }}
                      onOpen={() => { focusedItem = seg; lightbox = { group: null, index: seg }; }}
                      onSelect={() => { focusedItem = seg; toggleSelect(m); }}
                    />
                  </div>
                {:else}
                  <div class="splice" role="heading" aria-level={3} data-day={seg.day}>
                    <span class="mono">{seg.day || "—"}</span>
                    <strong>{formatDay(seg.day)}</strong>
                    <span class="muted small">{t.frames(seg.count)}</span>
                  </div>
                {/if}
              {/snippet}
            </VirtualList>
          </div>
        </section>
        {#if focused && focusedDay?.kind === "cards"}
          <div class="flatbed-below">
            <div class="dayline">{@render dayInfo(focusedDay.header)}</div>
            <Inspector
              item={focused}
              code={frameCode(focusIndex - focusedDay.header.start)}
              position={focusIndex + 1}
              total={browse.items.length}
              onDecide={(a) => decide(focused, a, a !== null)}
              onOpen={() => (lightbox = { group: null, index: focusIndex })}
            />
          </div>
        {/if}
      </div>
    {:else}
      <VirtualList bind:this={grid} count={browse.rows.length} offsets={browse.offsets} stickyHeight={DAY_H}>
        {#snippet row(r)}
          {@const rowModel = browse.rows[r]}
          {#if rowModel.kind === "day"}
            {@render dayHead(rowModel, true)}
          {:else}
            <div class="gridrow" class:last={rowModel.end === rowModel.header.start + rowModel.header.count}>
              <div class="band">
                <div class="cells" style="--cols:{cols}">
                  {#each browse.items.slice(rowModel.start, rowModel.end) as m, j (m.relPath)}
                    {@const at = rowModel.start + j}
                    <Card
                      item={m}
                      code={frameCode(at - rowModel.header.start)}
                      focused={at === focusIndex}
                      selected={selected.has(m.relPath)}
                      onDecide={(a) => { focusedItem = at; decide(m, a); }}
                      onOpen={() => { focusedItem = at; lightbox = { group: null, index: at }; }}
                      onSelect={() => { focusedItem = at; toggleSelect(m); }}
                    />
                  {/each}
                </div>
                <div class="sprockets" aria-hidden="true"></div>
              </div>
            </div>
          {/if}
        {/snippet}
        {#snippet sticky(r)}
          {@const rowModel = browse.rows[r]}
          {@render dayHead(rowModel.kind === "day" ? rowModel : rowModel.header, false)}
        {/snippet}
      </VirtualList>
    {/if}
  </div>
</div>

{#snippet dayHead(d: DayRow, inline: boolean)}
  <div class="dayhead" role={inline ? "heading" : undefined} aria-level={inline ? 3 : undefined} data-day={d.day}>
    <div class="band">
      <div class="title">{@render dayInfo(d)}</div>
      <div class="sprockets" aria-hidden="true"></div>
    </div>
  </div>
{/snippet}

{#snippet dayInfo(d: DayRow)}
  <strong>{formatDay(d.day)}</strong>
  <span class="muted mono">{t.items(d.count)}</span>
  <span class="pill keep">{t.keepN(d.keep.toLocaleString())}</span>
  <span class="pill delete">{t.deleteN(d.del.toLocaleString())}</span>
  {#if d.marked}<span class="muted small">{t.markedByYou(d.marked.toLocaleString())}</span>{/if}
{/snippet}

{#if lightbox && lightboxList.length}
  <Lightbox list={lightboxList} bind:index={lightbox.index} onDecide={(it, a) => decide(it, a, false)} onClose={closeLightbox} />
{/if}

<dialog bind:this={applyDialog}>
  {#if app.source instanceof HandleSource}
    <h3>{t.moveHeading(toDelete.length.toLocaleString())}</h3>
    <p>{t.moveBody(deleteFiles.toLocaleString(), formatBytes(deleteBytes))} <code>{app.lib?.deletedRoot?.name ?? `${app.lib?.name}/${DELETED_DIR_NAME}`}/&lt;batch&gt;/files</code>{t.moveBodyTail}</p>
    <p class="small muted">{t.moveNote}</p>
  {:else}
    <h3>{t.exportHeading(toDelete.length.toLocaleString())}</h3>
    <p>{t.exportBody1} <code>move-to-deleted.sh</code> / <code>.ps1</code>{t.exportBody2(deleteFiles.toLocaleString())}</p>
  {/if}
  <div class="row" style="justify-content:flex-end">
    <button onclick={() => applyDialog.close()}>{c.cancel}</button>
    <button class="danger" onclick={runApply}>{app.source instanceof HandleSource ? t.moveFiles : t.export}</button>
  </div>
</dialog>
