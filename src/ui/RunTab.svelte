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
  import { i18n } from "./i18n/locale.svelte";

  const t = $derived(i18n.t.run);
  const j = $derived(i18n.t.job);
  const providerName = (p: Provider) => (p === "gemini" ? "Gemini" : "Claude");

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
        case "similarity": return { n: r.groupedItems, text: t.measureGroups(all, r.groups) };
        case "blurThreshold": return { n: r.blurry, text: t.measureBlurry(all) };
        case "darkThreshold": return { n: r.dark, text: t.measureDark(all) };
        case "minVideoSeconds": return { n: r.shortVideos, text: t.measureVideos(snap.videos) };
      }
    };
  }

  function saveKey() {
    keyStore.set(provider, key, remember);
    localStorage.setItem(`box-out.model.${provider}`, model);
  }


  async function loadModels() {
    if (!key.trim()) return app.toast(t.pasteKey, "error");
    try {
      models = await listModels(provider, key.trim());
      saveKey();
    } catch (e) {
      app.toast(t.couldNotList((e as Error).message), "error");
    }
  }

  async function localRun(): Promise<boolean> {
    const src = app.source;
    if (!src) {
      app.toast(t.reconnectFirst, "error");
      return false;
    }
    const deleted = app.lib!.deletedRoot;
    const excludeDir = src instanceof HandleSource && deleted ? await pathInside(src.root, deleted) : undefined;
    const result = await app.runJob(j.localRun, (job) => scan(app.db!, src, app.lib!.settings, job, excludeDir));
    if (!result) return false;
    lastScan = result;
    snapshotRev++;
    app.toast(t.scanned(result));
    return true;
  }

  async function regroupOnly() {
    await app.runJob(j.regroup, (job) => regroup(app.db!, app.lib!.settings, job));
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
    if (!key.trim()) return app.toast(t.pasteProviderKey(provider === "gemini" ? "Gemini" : "Anthropic"), "error");
    saveKey();
    const r = await makeReviewer(provider, key.trim(), model);
    if (!(await localRun())) return;
    await refreshEstimate();
    if (!estimate?.units) return app.toast(t.nothingToJudge);
    if (!(await askConfirm())) return;
    const stats = await app.runJob(j.fullRun, (job) => suggest(app.db!, app.source!, app.lib!.settings, r, job));
    if (stats) {
      app.toast(t.judged(stats.judged, stats.requests, stats.failedUnits), stats.failedUnits ? "error" : "info");
      if (stats.judged) app.tab = "review";
    }
  }
</script>

<div class="page">
  <div class="grid2">
    <section class="panel">
      <h2>{t.localHeading}</h2>
      <p>{t.localDesc}</p>
      <div class="row">
        <button class="primary" disabled={!!app.job || !app.source} onclick={async () => { if (await localRun()) app.tab = "review"; }}>{t.runLocally}</button>
        {#if !app.source}<span class="muted small">{t.reconnectToScan}</span>{/if}
      </div>
      {#if lastScan}
        <p class="small muted" style="margin-top:0.7rem">{t.lastScan(lastScan)}</p>
      {/if}
    </section>

    <section class="panel">
      <h2>{t.fullHeading}</h2>
      <p>{t.fullDesc}</p>
      <div class="fields">
        <label>{t.provider}
          <select bind:value={provider}>
            <option value="gemini">Google Gemini</option>
            <option value="claude">Anthropic Claude</option>
          </select>
        </label>
        <label>{t.model}
          <input list="models" bind:value={model} onchange={saveKey} style="width:13rem" />
          <datalist id="models">{#each models as m (m)}<option value={m}></option>{/each}</datalist>
        </label>
        <label>{t.apiKey} <input type="password" autocomplete="off" spellcheck="false" bind:value={key} placeholder={provider === "gemini" ? "AIza…" : "sk-ant-…"} style="width:13rem" /></label>
        <label><input type="checkbox" bind:checked={remember} onchange={saveKey} /> {t.remember}</label>
      </div>
      <p class="small muted" style="margin-top:0.5rem">
        {#if provider === "gemini"}{t.getKeyAt} <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">aistudio.google.com/apikey</a>.
        {:else}{t.getKeyAt} <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">platform.claude.com</a>.{/if}
        {t.keyStays(remember)}
      </p>
      <div class="row">
        <button class="small" onclick={loadModels}>{t.loadModels}</button>
        <button class="small" disabled={!!app.job} onclick={refreshEstimate}>{t.estimateCost}</button>
        {#if estimate}
          <span class="small">{t.estimateLine(estimate.units, estimate.requests, estimate.usd)}</span>
        {/if}
      </div>
      <div class="row" style="margin-top:0.8rem">
        <button class="primary" disabled={!!app.job || !app.source} onclick={fullRun}>{t.runWithAi}</button>
      </div>
    </section>
  </div>

  <section class="panel">
    <h3>{t.settingsFor(app.lib!.name)}</h3>
    <div class="fields sliders">
      <SettingSlider label={t.similarity} title={t.similarityTitle}
        value={s.similarity} min={0} max={MAX_SIMILARITY} inputMax={MAX_SIMILARITY} step={1}
        measure={measureOf("similarity")} onCommit={(v) => setNum("similarity", v)} onPreview={previewOf("similarity")} />
      <SettingSlider label={t.blur} title={t.blurTitle}
        value={s.blurThreshold} min={0} max={300} step={5}
        measure={measureOf("blurThreshold")} onCommit={(v) => setNum("blurThreshold", v)} onPreview={previewOf("blurThreshold")} />
      <SettingSlider label={t.dark} title={t.darkTitle}
        value={s.darkThreshold} min={0} max={100} inputMax={255} step={1}
        measure={measureOf("darkThreshold")} onCommit={(v) => setNum("darkThreshold", v)} onPreview={previewOf("darkThreshold")} />
      <SettingSlider label={t.minVideo} title={t.minVideoTitle}
        value={s.minVideoSeconds} min={0} max={10} step={0.5} format={(v) => `${v}s`}
        measure={measureOf("minVideoSeconds")} onCommit={(v) => setNum("minVideoSeconds", v)} onPreview={previewOf("minVideoSeconds")} />
    </div>
    <EdgePreview db={app.db} {snapshot} settings={s} {active} />
    <div class="fields">
      <label>{t.timeZone}
        <select value={s.tz} onchange={(e) => app.saveSettings({ tz: e.currentTarget.value })}>
          <option value="">{t.thisDevice(Intl.DateTimeFormat().resolvedOptions().timeZone)}</option>
          {#each zones as z (z)}<option value={z}>{z}</option>{/each}
        </select>
      </label>
      <label>{t.aiLanguage} <input value={s.language} onchange={(e) => app.saveSettings({ language: e.currentTarget.value || i18n.t.aiLanguage })} style="width:9rem" /></label>
      <label>{t.aiLooksAt}
        <select value={s.scope} onchange={(e) => app.saveSettings({ scope: e.currentTarget.value as Settings["scope"] })}>
          <option value="all">{t.scopeAll}</option>
          <option value="flagged">{t.scopeFlagged}</option>
        </select>
      </label>
    </div>
    <p class="small muted" style="margin-top:0.6rem">{t.changed} <button class="link" disabled={!!app.job} onclick={regroupOnly}>{t.reapply}</button>{t.withoutRescan}</p>
  </section>
</div>

<dialog bind:this={confirmDialog} onclose={() => confirmResolve?.(false)}>
  <h3>{t.sendHeading(providerName(provider))}</h3>
  {#if estimate}
    <p>{t.sendSummary(estimate.units, estimate.images, estimate.requests)} <code>{model}</code>{t.sendEnd}</p>
    <p>{t.estimatedCost} <strong>{t.costAbout(estimate.usd)}</strong> {t.costTail}</p>
  {/if}
  <div class="row" style="justify-content:flex-end">
    <button onclick={() => closeConfirm(false)}>{i18n.t.common.cancel}</button>
    <button class="primary" onclick={() => closeConfirm(true)}>{t.send}</button>
  </div>
</dialog>
