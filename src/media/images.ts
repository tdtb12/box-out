/**
 * The image decode pool. Concurrency is bounded twice: by worker count, and by the decoded
 * size of what is in flight (ByteSemaphore), so a batch of 100-megapixel panoramas decodes
 * one at a time instead of four at once.
 */
import { ByteSemaphore } from "../core/pool";
import { extOf } from "../core/types";
import { imageSize } from "./imagesize";
import type { AnalyzeReply, WorkerReply, WorkerRequest } from "./protocol";

const HEIC_EXTS = new Set([".heic", ".heif"]);
const DECODE_BUDGET_BYTES = 512 * 1024 * 1024;
// WASM memory only grows; a fresh worker returns libheif's heap to the OS.
const HEIC_TASKS_PER_WORKER = 40;

type Pending = { resolve: (r: WorkerReply) => void };

class Lane {
  private worker: Worker;
  private tasks = 0;
  busy = false;
  private pending = new Map<number, Pending>();

  constructor(private readonly recycleAfter: number) {
    this.worker = this.spawn();
  }

  private spawn(): Worker {
    const w = new Worker(new URL("./analyze.worker.ts", import.meta.url), { type: "module", name: "box-out-analyze" });
    w.onmessage = (ev: MessageEvent<WorkerReply>) => {
      const p = this.pending.get(ev.data.id);
      this.pending.delete(ev.data.id);
      p?.resolve(ev.data);
    };
    w.onerror = (ev) => {
      ev.preventDefault();
      // A crashed worker (out of memory, WASM trap) fails its task, not the scan.
      for (const [id, p] of this.pending) p.resolve({ id, ok: false, error: ev.message || "decoder crashed", heapBytes: 0 });
      this.pending.clear();
      this.worker.terminate();
      this.worker = this.spawn();
    };
    return w;
  }

  async run(req: WorkerRequest): Promise<WorkerReply> {
    this.busy = true;
    try {
      const reply = await new Promise<WorkerReply>((resolve) => {
        this.pending.set(req.id, { resolve });
        this.worker.postMessage(req);
      });
      if (++this.tasks >= this.recycleAfter) {
        this.worker.terminate();
        this.worker = this.spawn();
        this.tasks = 0;
      }
      return reply;
    } finally {
      this.busy = false;
    }
  }

  terminate(): void {
    this.worker.terminate();
  }
}

export class ImagePool {
  private readonly lanes: Lane[];
  private readonly heicLane = new Lane(HEIC_TASKS_PER_WORKER);
  private readonly waiters: (() => void)[] = [];
  private heicQueue: Promise<unknown> = Promise.resolve();
  readonly budget = new ByteSemaphore(DECODE_BUDGET_BYTES);
  private nextId = 1;
  lastHeapBytes = 0;

  constructor(readonly size = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1))) {
    this.lanes = Array.from({ length: size }, () => new Lane(Infinity));
  }

  async analyze(file: File): Promise<AnalyzeReply> {
    const reply = await this.dispatch(file, (id, size) => ({ id, op: "analyze", file, size }));
    if (!reply.ok) throw new Error(reply.error);
    if (reply.op !== "analyze") throw new Error("unexpected reply");
    return reply;
  }

  /** A JPEG of the original at `side` px, made on demand for an LLM request and not stored. */
  async render(file: File, side: number): Promise<Blob> {
    const reply = await this.dispatch(file, (id, size) => ({ id, op: "render", file, size, side }));
    if (!reply.ok) throw new Error(reply.error);
    if (reply.op !== "render") throw new Error("unexpected reply");
    return reply.jpeg;
  }

  private async dispatch(file: File, build: (id: number, size: { width: number; height: number } | null) => WorkerRequest): Promise<WorkerReply> {
    const size = await imageSize(file).catch(() => null);
    // Unknown dimensions (HEIC, AVIF): assume ~10× compression, typical of phone photos.
    const decodedBytes = size ? size.width * size.height * 4 : file.size * 10;
    const release = await this.budget.acquire(decodedBytes);
    try {
      const req = build(this.nextId++, size);
      const reply = HEIC_EXTS.has(extOf(file.name)) ? await this.onHeicLane(req) : await this.onFreeLane(req);
      this.lastHeapBytes = reply.heapBytes;
      return reply;
    } finally {
      release();
    }
  }

  private onHeicLane(req: WorkerRequest): Promise<WorkerReply> {
    const run = this.heicQueue.then(() => this.heicLane.run(req));
    this.heicQueue = run.catch(() => {});
    return run;
  }

  private async onFreeLane(req: WorkerRequest): Promise<WorkerReply> {
    let lane = this.lanes.find((l) => !l.busy);
    while (!lane) {
      await new Promise<void>((r) => this.waiters.push(r));
      lane = this.lanes.find((l) => !l.busy);
    }
    lane.busy = true;
    try {
      return await lane.run(req);
    } finally {
      this.waiters.shift()?.();
    }
  }

  close(): void {
    for (const l of this.lanes) l.terminate();
    this.heicLane.terminate();
  }
}
