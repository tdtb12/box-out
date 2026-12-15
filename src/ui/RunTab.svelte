<script lang="ts">
  import { type ImpactSnapshot, MAX_SIMILARITY, impact } from "../core/impact";
  import type { Settings } from "../core/types";
  import { buildImpactSnapshot } from "../jobs/impact";
  import { scan, regroup, type ScanResult } from "../jobs/scan";
  import { previewSuggest, suggest } from "../jobs/suggest";
  import type { Estimate } from "../llm/estimate";
  import { listModels, makeReviewer } from "../llm/load";
  import { DEFAULT_CLAUDE_MODEL, DEFAULT_GEMINI_MODEL } from "../llm/models";
  import { HandleSource, pathInside } from "../platform/files";
  import { type Provider, keyStore } from "../platform/secrets";
  import EdgePreview, { type SliderKey } from "./EdgePreview.svelte";
  import SettingSlider, { type Measure } from "./SettingSlider.svelte";
  import { app } from "./state.svelte";

  const s = $derived(app.lib!.settings);
  let provider = $state<Provider>((localStorage.getItem("box-out.provider") as Provider) || "gemini");
  let key = $state("");
  let remember = $state(false);
  let models = $state<string[]>([]);
  let model = $state("");
  let estimate = $state<Estimate | null>(null);
  let lastScan = $state<ScanResult | null>(null);
  let confirmDialog: HTMLDialogElement;
  let confirmResolve: ((ok: boolean) => void) | null = null;

  $effect(() => {
    key = keyStore.get(provider);
    remember = keyStore.remembered(provider);
    model = localStorage.getItem(`box-out.model.${provider}`) || (provider === "gemini" ? DEFAULT_GEMINI_MODEL : DEFAULT_CLAUDE_MODEL);
    models = [];
    estimate = null;
    localStorage.setItem("box-out.provider", provider);
  });

  const zones = Intl.supportedValuesOf?.("timeZone") ?? [];

  function setNum(k: keyof Settings, n: number) {
    if (Number.isFinite(n)) void app.saveSettings({ [k]: n } as Partial<Settings>);
  }

  // Numbers-only view of the library behind the settings preview; rebuilt after each scan or regroup.
  let snapshot = $state.raw<ImpactSnapshot | null>(null);
  let snapshotRev = $state(0);
  $effect(() => {
    const db = app.db;
    void snapshotRev;
    if (!db) return;
    const ctrl = new AbortController();
    buildImpactSnapshot(db, ctrl.signal).then(
      (s) => { if (!ctrl.signal.aborted) snapshot = s; },
      (e) => { if (!ctrl.signal.aborted) console.warn("Settings preview unavailable", e); },
    );
    return () => ctrl.abort();
  });

  /** The slider whose photos the preview shows: the one being dragged, or the last one touched. */
  let active = $state<{ key: SliderKey; draft: number } | null>(null);
  const previewOf = (key: SliderKey) => (draft: number) => (active = { key, draft });

  /** One measure per setting: what `v` would flag, with the others held at their saved values. */
  function measureOf(k: SliderKey) {
    return (v: number): Measure | null => {
      const snap = snapshot;
      if (!snap?.total) return null;
      const r = impact(snap, { ...s, [k]: v });
      const all = snap.total.toLocaleString();
      switch (k) {
        case "similarity": return { n: r.groupedItems, text: `of ${all} in ${r.groups.toLocaleString()} look-alike group${r.groups === 1 ? "" : "s"}` };
        case "blurThreshold": return { n: r.blurry, text: `of ${all} called blurry` };
        case "darkThreshold": return { n: r.dark, text: `of ${all} called dark` };
        case "minVideoSeconds": return { n: r.shortVideos, text: `of ${snap.videos.toLocaleString()} video${snap.videos === 1 ? "" : "s"} called accidental` };
      }
    };
  }

  function saveKey() {
    keyStore.set(provider, key, remember);
    localStorage.setItem(`box-out.model.${provider}`, model);
  }


  async function loadModels() {
    if (!key.trim()) return app.toast("Paste your API key first.", "error");
    try {
      models = await listModels(provider, key.trim());
      saveKey();
    } catch (e) {
      app.toast(`Could not list models: ${(e as Error).message}`, "error");
    }
  }

  async function localRun(): Promise<boolean> {
    const src = app.source;
    if (!src) {
      app.toast("Reconnect the library folder first (Library tab).", "error");
      return false;
    }
    const deleted = app.lib!.deletedRoot;
    const excludeDir = src instanceof HandleSource && deleted ? await pathInside(src.root, deleted) : undefined;
    const result = await app.runJob("Local run", (job) => scan(app.db!, src, app.lib!.settings, job, excludeDir));
    if (!result) return false;
    lastScan = result;
    snapshotRev++;
    app.toast(`Scanned ${result.assets.toLocaleString()} items: ${result.analyzed} analysed, ${result.unchanged} unchanged, ${result.groups} look-alike groups.`);
    return true;
  }

  async function regroupOnly() {
    await app.runJob("Regroup", (job) => regroup(app.db!, app.lib!.settings, job));
    snapshotRev++;
  }

  async function refreshEstimate() {
    estimate = await previewSuggest(app.db!, app.lib!.settings, provider, model);
  }

  function askConfirm(): Promise<boolean> {
    confirmDialog.showModal();
    return new Promise((r) => (confirmResolve = r));
  }

  function closeConfirm(ok: boolean) {
    confirmDialog.close();
    confirmResolve?.(ok);
    confirmResolve = null;
  }

  async function fullRun() {
    if (!key.trim()) return app.toast(`Paste your ${provider === "gemini" ? "Gemini" : "Anthropic"} API key first.`, "error");
    saveKey();
    const r = await makeReviewer(provider, key.trim(), model);
    if (!(await localRun())) return;
    await refreshEstimate();
    if (!estimate?.units) return app.toast("Everything already has an AI verdict for this model.");
    if (!(await askConfirm())) return;
    const stats = await app.runJob("Full run", (job) => suggest(app.db!, app.source!, app.lib!.settings, r, job));
    if (stats) {
      app.toast(`AI judged ${stats.judged} items in ${stats.requests} requests${stats.failedUnits ? `; ${stats.failedUnits} failed (run again to retry)` : ""}.`, stats.failedUnits ? "error" : "info");
      if (stats.judged) app.tab = "review";
    }
  }
</script>

<div class="page">
  <div class="grid2">
    <section class="panel">
      <h2>Local run</h2>
      <p>Finds blurry, dark and accidental shots, screenshots, and same-day look-alikes using only this device. Free, offline, nothing leaves the browser.</p>
      <div class="row">
        <button class="primary" disabled={!!app.job || !app.source} onclick={async () => { if (await localRun()) app.tab = "review"; }}>Run locally</button>
        {#if !app.source}<span class="muted small">Reconnect the folder on the Library tab to scan.</span>{/if}
      </div>
      {#if lastScan}
        <p class="small muted" style="margin-top:0.7rem">
          Last scan: {lastScan.files.toLocaleString()} files → {lastScan.assets.toLocaleString()} items, {lastScan.analyzed} analysed ({lastScan.errors} could not be decoded),
          {lastScan.missing} missing since last time, {lastScan.groups} look-alike groups.
        </p>
      {/if}
    </section>

    <section class="panel">
      <h2>Full run</h2>
      <p>The local run, then an AI reviewer looks at each photo. Bring your own key: the browser calls the provider directly; images go only there, at 512 px.</p>
      <div class="fields">
        <label>Provider
          <select bind:value={provider}>
            <option value="gemini">Google Gemini</option>
            <option value="claude">Anthropic Claude</option>
          </select>
        </label>
        <label>Model
          <input list="models" bind:value={model} onchange={saveKey} style="width:13rem" />
          <datalist id="models">{#each models as m (m)}<option value={m}></option>{/each}</datalist>
        </label>
        <label>API key <input type="password" autocomplete="off" spellcheck="false" bind:value={key} placeholder={provider === "gemini" ? "AIza…" : "sk-ant-…"} style="width:13rem" /></label>
        <label><input type="checkbox" bind:checked={remember} onchange={saveKey} /> Remember on this device</label>
      </div>
      <p class="small muted" style="margin-top:0.5rem">
        {#if provider === "gemini"}Get a key at <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">aistudio.google.com/apikey</a>.
        {:else}Get a key at <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">platform.claude.com</a>.{/if}
        The key stays in this tab {remember ? "and in this browser's local storage" : "only until you close it"}; it is sent only to the provider.
      </p>
      <div class="row">
        <button class="small" onclick={loadModels}>Load models</button>
        <button class="small" disabled={!!app.job} onclick={refreshEstimate}>Estimate cost</button>
        {#if estimate}
          <span class="small">{estimate.units.toLocaleString()} items to judge · {estimate.requests} requests · ≈ {estimate.usd < 0.01 ? "under US$0.01" : `US$${estimate.usd.toFixed(2)}`}</span>
        {/if}
      </div>
      <div class="row" style="margin-top:0.8rem">
        <button class="primary" disabled={!!app.job || !app.source} onclick={fullRun}>Run with AI</button>
      </div>
    </section>
  </div>

  <section class="panel">
    <h3>Settings for {app.lib!.name}</h3>
    <div class="fields sliders">
      <SettingSlider label="Look-alike distance" title="Max differing bits (of 64) for two same-day shots to count as look-alikes. Higher groups more."
        value={s.similarity} min={0} max={MAX_SIMILARITY} inputMax={MAX_SIMILARITY} step={1}
        measure={measureOf("similarity")} onCommit={(v) => setNum("similarity", v)} onPreview={previewOf("similarity")} />
      <SettingSlider label="Blur threshold" title="Below this sharpness a shot is called blurry. Higher flags more."
        value={s.blurThreshold} min={0} max={300} step={5}
        measure={measureOf("blurThreshold")} onCommit={(v) => setNum("blurThreshold", v)} onPreview={previewOf("blurThreshold")} />
      <SettingSlider label="Dark threshold" title="Mean brightness (0-255) below which a shot is called dark. Higher flags more."
        value={s.darkThreshold} min={0} max={100} inputMax={255} step={1}
        measure={measureOf("darkThreshold")} onCommit={(v) => setNum("darkThreshold", v)} onPreview={previewOf("darkThreshold")} />
      <SettingSlider label="Shortest video (s)" title="Clips shorter than this are called accidental. Higher flags more."
        value={s.minVideoSeconds} min={0} max={10} step={0.5} format={(v) => `${v}s`}
        measure={measureOf("minVideoSeconds")} onCommit={(v) => setNum("minVideoSeconds", v)} onPreview={previewOf("minVideoSeconds")} />
    </div>
    <EdgePreview db={app.db} {snapshot} settings={s} {active} />
    <div class="fields">
      <label>Time zone for days
        <select value={s.tz} onchange={(e) => app.saveSettings({ tz: e.currentTarget.value })}>
          <option value="">This device ({Intl.DateTimeFormat().resolvedOptions().timeZone})</option>
          {#each zones as z (z)}<option value={z}>{z}</option>{/each}
        </select>
      </label>
      <label>AI writes reasons in <input value={s.language} onchange={(e) => app.saveSettings({ language: e.currentTarget.value || "English" })} style="width:9rem" /></label>
      <label>AI looks at
        <select value={s.scope} onchange={(e) => app.saveSettings({ scope: e.currentTarget.value as Settings["scope"] })}>
          <option value="all">every item</option>
          <option value="flagged">only locally flagged items and groups</option>
        </select>
      </label>
    </div>
    <p class="small muted" style="margin-top:0.6rem">Changed a threshold or the time zone? <button class="link" disabled={!!app.job} onclick={regroupOnly}>Re-apply settings</button> without rescanning.</p>
  </section>
</div>

<dialog bind:this={confirmDialog} onclose={() => confirmResolve?.(false)}>
  <h3>Send images to {provider === "gemini" ? "Gemini" : "Claude"}?</h3>
  {#if estimate}
    <p>{estimate.units.toLocaleString()} items ({estimate.images.toLocaleString()} images) in {estimate.requests} requests to <code>{model}</code>.</p>
    <p>Estimated cost: <strong>{estimate.usd < 0.01 ? "under US$0.01" : `about US$${estimate.usd.toFixed(2)}`}</strong> at list prices. You can stop at any time; verdicts already received are kept.</p>
  {/if}
  <div class="row" style="justify-content:flex-end">
    <button onclick={() => closeConfirm(false)}>Cancel</button>
    <button class="primary" onclick={() => closeConfirm(true)}>Send</button>
  </div>
</dialog>
