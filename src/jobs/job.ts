export interface JobContext {
  signal: AbortSignal;
  /** total 0 = unknown. heapBytes: latest worker heap reading, for the memory readout. */
  progress(phase: string, done: number, total: number, current?: string, heapBytes?: number): void;
}
