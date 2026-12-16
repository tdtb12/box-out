/** App-wide state and the single job runner. One job at a time: scan, suggest, apply and
 * restore all touch the same IndexedDB stores and library files. */
import type { Action, Category, Kind, ReasonCode, Settings, Source } from "../core/types";
import { finalAction } from "../core/effective";
import { HandleSource, InputSource, type LibrarySource, ensurePermission, opfsLibraryRoot } from "../platform/files";
import { withWakeLock } from "../platform/wakelock";
import {
  type LibraryDB, type LibraryRecord, decisions, groupSigs, listLibraries, newLibrary, openLibraryDb, saveLibrary, shownVerdicts,
} from "../store/db";
import type { JobContext, Phase } from "../jobs/job";
import { AUTO_AI_LANGUAGES, type Locale, i18n } from "./i18n/locale.svelte";

export type Tab = "library" | "run" | "review" | "history";
/** The Info page, or the four steps. Info is not a step: it sits over whichever tab is open. */
export type View = "info" | "app";

const INFO_SEEN_KEY = "box-out.info-seen";

function infoSeen(): boolean {
  try {
    return localStorage.getItem(INFO_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

export interface JobState {
  label: string;
  phase: Phase;
  done: number;
  total: number;
  current: string;
  heapBytes: number;
  startedAt: number;
  controller: AbortController;
}

export interface ReviewItem {
  relPath: string;
  kind: Kind;
  day: string;
  takenAt: string;
  takenSource: string;
  size: number;
  companions: number;
  error: string | null;
  groupSig: string;
  shown: { action: Action; category: Category; reason: string; code?: ReasonCode; source: Source; model: string } | null;
  decision: Action | null;
  final: Action;
}

export interface Toast {
  id: number;
  kind: "info" | "error";
  text: string;
}

class AppState {
  tab = $state<Tab>("library");
  /** Info opens by itself once per device, until it is first closed. */
  view = $state<View>(infoSeen() ? "app" : "info");
  firstVisit = $state(!infoSeen());
  // Raw (not deep-proxied): records hold FileSystemDirectoryHandles, which must stay real
  // objects for IndexedDB, and review rows can number 100k, where per-field proxies cost memory.
  libraries = $state.raw<LibraryRecord[]>([]);
  lib = $state.raw<LibraryRecord | null>(null);
  db: LibraryDB | null = null;
  source = $state<LibrarySource | null>(null);
  job = $state<JobState | null>(null);
  toasts = $state<Toast[]>([]);
  items = $state.raw<ReviewItem[]>([]);
  /** Bumped whenever stored verdicts/decisions change, so views reload. */
  version = $state(0);
  private toastId = 0;

  get settings(): Settings | null {
    return this.lib?.settings ?? null;
  }

  async refreshLibraries(): Promise<void> {
    this.libraries = await listLibraries();
  }

  openInfo(): void {
    this.view = "info";
  }

  /** Leaves Info for the open tab, and remembers that Info has been seen. */
  closeInfo(): void {
    try {
      localStorage.setItem(INFO_SEEN_KEY, "1");
    } catch {
      // Storage refused: Info simply shows again on the next visit.
    }
    this.firstVisit = false;
    this.view = "app";
  }

  toast(text: string, kind: Toast["kind"] = "info"): void {
    const t = { id: ++this.toastId, kind, text };
    this.toasts = [...this.toasts, t];
    setTimeout(() => (this.toasts = this.toasts.filter((x) => x.id !== t.id)), kind === "error" ? 9000 : 4500);
  }

  async open(lib: LibraryRecord, source: LibrarySource | null): Promise<void> {
    this.db?.close();
    lib = { ...lib, openedAt: new Date().toISOString() };
    await saveLibrary(lib);
    this.lib = lib;
    this.db = await openLibraryDb(lib.id);
    this.source = source;
    await this.syncAiLanguage();
    await this.refreshLibraries();
    await this.loadReview();
    void navigator.storage?.persist?.();
  }

  /** Re-grant access to a remembered folder; must run inside a click handler. */
  async reconnect(lib: LibraryRecord): Promise<boolean> {
    if (lib.sourceKind === "opfs") {
      await this.open(lib, new HandleSource("opfs", await opfsLibraryRoot()));
      return true;
    }
    if (lib.sourceKind === "fsa" && lib.root) {
      if (!(await ensurePermission(lib.root, "readwrite", true))) {
        this.toast(i18n.t.library.accessDenied, "error");
        return false;
      }
      await this.open(lib, new HandleSource("fsa", lib.root));
      return true;
    }
    // A read-only (picked) library cannot be reopened without picking the folder again;
    // its scan results are still here, so open it to review.
    await this.open(lib, null);
    return true;
  }

  async openPicked(root: FileSystemDirectoryHandle): Promise<void> {
    for (const l of this.libraries) if (l.root && (await l.root.isSameEntry(root))) return this.open({ ...l, root }, new HandleSource("fsa", root));
    await this.open(newLibrary(root.name, "fsa", root), new HandleSource("fsa", root));
  }

  async openInput(source: InputSource): Promise<void> {
    const existing = this.libraries.find((l) => l.sourceKind === "input" && l.name === source.name);
    await this.open(existing ?? newLibrary(source.name, "input"), source);
  }

  async openOpfs(): Promise<void> {
    const existing = this.libraries.find((l) => l.sourceKind === "opfs");
    await this.open(existing ?? newLibrary(i18n.t.library.opfsName, "opfs"), new HandleSource("opfs", await opfsLibraryRoot()));
  }

  /** Switches the UI language; the AI reason language follows unless the person typed their own. */
  async setLocale(l: Locale): Promise<void> {
    i18n.set(l);
    await this.syncAiLanguage();
  }

  private async syncAiLanguage(): Promise<void> {
    const s = this.lib?.settings;
    const want = i18n.t.aiLanguage;
    if (s && s.language !== want && AUTO_AI_LANGUAGES.includes(s.language)) await this.saveSettings({ language: want });
  }

  async saveSettings(patch: Partial<Settings>): Promise<void> {
    if (!this.lib) return;
    await this.updateLib({ settings: { ...this.lib.settings, ...patch } });
  }

  async updateLib(patch: Partial<LibraryRecord>): Promise<void> {
    if (!this.lib) return;
    this.lib = { ...this.lib, ...patch };
    await saveLibrary(this.lib);
  }

  /** Light per-asset rows for the Review tab, built with cursors (no thumbnails, no full records kept). */
  async loadReview(): Promise<void> {
    const db = this.db;
    if (!db) return;
    const sigs = await groupSigs(db);
    const [shown, decided] = await Promise.all([shownVerdicts(db, sigs), decisions(db)]);
    const items: ReviewItem[] = [];
    let c = await db.transaction("assets").store.index("state").openCursor("active");
    while (c) {
      const a = c.value;
      const s = shown.get(a.relPath);
      const d = decided.get(a.relPath) ?? null;
      items.push({
        relPath: a.relPath,
        kind: a.kind,
        day: a.day,
        takenAt: a.takenAt,
        takenSource: a.takenSource,
        size: a.size,
        companions: a.companions.length,
        error: a.error,
        groupSig: sigs.get(a.relPath) ?? "",
        shown: s ? { action: s.action, category: s.category, reason: s.reason, code: s.code, source: s.source, model: s.model } : null,
        decision: d,
        final: finalAction(d ?? undefined, s).action,
      });
      c = await c.continue();
    }
    items.sort((a, b) => (a.takenAt < b.takenAt ? -1 : a.takenAt > b.takenAt ? 1 : a.relPath < b.relPath ? -1 : 1));
    this.items = items;
    this.version++;
  }

  /** Update decisions in memory without reloading everything. */
  patchDecisions(changes: Map<string, Action | null>): void {
    this.items = this.items.map((it) => {
      if (!changes.has(it.relPath)) return it;
      const d = changes.get(it.relPath)!;
      return { ...it, decision: d, final: d ?? it.shown?.action ?? "keep" };
    });
  }

  async runJob<T>(label: string, work: (job: JobContext) => Promise<T>): Promise<T | undefined> {
    if (this.job) {
      this.toast(i18n.t.job.busy, "error");
      return undefined;
    }
    const controller = new AbortController();
    this.job = { label, phase: "starting", done: 0, total: 0, current: "", heapBytes: 0, startedAt: Date.now(), controller };
    let last = 0;
    const ctx: JobContext = {
      signal: controller.signal,
      progress: (phase, done, total, current = "", heapBytes) => {
        // Throttle UI updates: progress can fire thousands of times a second while listing.
        const now = performance.now();
        if (now - last < 100 && done !== total) return;
        last = now;
        if (this.job) Object.assign(this.job, { phase, done, total, current, heapBytes: heapBytes ?? this.job.heapBytes });
      },
    };
    try {
      return await withWakeLock(() => work(ctx));
    } catch (e) {
      if (controller.signal.aborted) this.toast(i18n.t.job.stopped(label));
      else this.toast(i18n.t.job.failed(label, e instanceof Error ? e.message : String(e)), "error");
      return undefined;
    } finally {
      this.job = null;
      await this.loadReview();
    }
  }
}

export const app = new AppState();

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v < 10 ? 1 : 0)} ${units[i]}`;
}
