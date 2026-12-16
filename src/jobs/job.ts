/** What a job is doing, as a key the UI words in the current language. */
export type Phase =
  | "starting"
  | "listing"
  | "analysing"
  | "grouping"
  | "finding"
  | "askingGemini"
  | "askingClaude"
  | "moving"
  | "manifests"
  | "restoring";

export interface JobContext {
  signal: AbortSignal;
  /** total 0 = unknown. heapBytes: latest worker heap reading, for the memory readout. */
  progress(phase: Phase, done: number, total: number, current?: string, heapBytes?: number): void;
}
