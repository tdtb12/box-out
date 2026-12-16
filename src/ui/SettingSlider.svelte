<script lang="ts" module>
  export interface Measure {
    /** The count the delta is taken on. */
    n: number;
    /** Follows the count, e.g. "of 4,210 called blurry". */
    text: string;
  }
</script>

<script lang="ts">
  import { i18n } from "./i18n/locale.svelte";

  /** A numeric setting as a slider plus an exact number box. Dragging previews what the value would do
   * to this library; the value is saved once per gesture (release or Enter), not on every tick. */
  let {
    label,
    title,
    value,
    min,
    max,
    step,
    inputMax,
    format = (v: number) => String(v),
    measure,
    onCommit,
    onPreview,
  }: {
    label: string;
    title: string;
    /** The saved value. */
    value: number;
    min: number;
    /** Slider end; the number box may go past it up to `inputMax`. */
    max: number;
    step: number;
    inputMax?: number;
    format?: (v: number) => string;
    /** null while the library has nothing to preview. */
    measure: (v: number) => Measure | null;
    onCommit: (v: number) => void;
    /** The value being looked at, on every drag tick and when the control is touched. */
    onPreview?: (v: number) => void;
  } = $props();

  // Follows the saved value, overridden while the user is adjusting.
  const t = $derived(i18n.t.slider);
  let draft = $derived(value);
  const id = $props.id();

  const now = $derived(measure(draft));
  const before = $derived(draft === value ? now : measure(value));
  const delta = $derived(now && before ? now.n - before.n : 0);

  function preview(raw: string) {
    const n = Number(raw);
    if (raw !== "" && Number.isFinite(n)) {
      draft = n;
      onPreview?.(n);
    }
  }

  function commit(raw: string) {
    const n = Number(raw);
    if (raw === "" || !Number.isFinite(n) || n < min || (inputMax != null && n > inputMax)) {
      draft = value;
      onPreview?.(value);
      return;
    }
    if (n !== value) onCommit(n);
  }
</script>

<div class="setting" {title}>
  <label for="{id}-n">{label}</label>
  <div class="setting-controls">
    <input
      type="range"
      aria-label={label}
      {min}
      max={Math.max(max, draft)}
      {step}
      value={draft}
      oninput={(e) => preview(e.currentTarget.value)}
      onchange={(e) => commit(e.currentTarget.value)}
      onfocus={() => onPreview?.(draft)}
      onpointerdown={() => onPreview?.(draft)}
    />
    <input
      id="{id}-n"
      type="number"
      {min}
      max={inputMax}
      {step}
      value={draft}
      oninput={(e) => preview(e.currentTarget.value)}
      onchange={(e) => commit(e.currentTarget.value)}
      onfocus={() => onPreview?.(draft)}
      onpointerdown={() => onPreview?.(draft)}
    />
  </div>
  <p class="setting-impact small mono" aria-live="polite">
    {#if !now || !before}
      <span class="muted">{t.runFirst}</span>
    {:else if draft !== value}
      <span class="muted">{t.was(format(value))}</span>
      {before.n.toLocaleString()} → <strong>{now.n.toLocaleString()}</strong> {now.text}
      {#if delta}<span class="delta" class:up={delta > 0} class:down={delta < 0}>{delta > 0 ? "+" : "−"}{Math.abs(delta).toLocaleString()}</span>{/if}
    {:else}
      <strong>{now.n.toLocaleString()}</strong> <span class="muted">{now.text}</span>
    {/if}
  </p>
</div>
