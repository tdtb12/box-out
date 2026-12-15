/**
 * Caps the bytes of source files being decoded at once. A concurrency count alone lets four
 * 200 MB panoramas decode together; a byte budget makes them wait. A request larger than the
 * whole budget still runs, but only once nothing else is in flight. FIFO, so a large file is
 * not starved by a stream of small ones.
 */
export class ByteSemaphore {
  private inFlight = 0;
  private peakBytes = 0;
  private readonly waiting: { bytes: number; wake: () => void }[] = [];

  constructor(readonly budget: number) {}

  get used(): number {
    return this.inFlight;
  }

  get peak(): number {
    return this.peakBytes;
  }

  async acquire(bytes: number): Promise<() => void> {
    if (this.waiting.length || !this.fits(bytes)) {
      await new Promise<void>((wake) => this.waiting.push({ bytes, wake }));
    } else {
      this.take(bytes);
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.inFlight -= bytes;
      this.drain();
    };
  }

  private fits(bytes: number): boolean {
    return this.inFlight === 0 || this.inFlight + bytes <= this.budget;
  }

  private take(bytes: number): void {
    this.inFlight += bytes;
    this.peakBytes = Math.max(this.peakBytes, this.inFlight);
  }

  private drain(): void {
    while (this.waiting.length && this.fits(this.waiting[0].bytes)) {
      const next = this.waiting.shift()!;
      this.take(next.bytes);
      next.wake();
    }
  }
}

/** Run `work` over `items` with at most `limit` in flight, stopping early on abort. */
export async function mapLimit<T>(
  items: Iterable<T>,
  limit: number,
  work: (item: T) => Promise<void>,
  signal?: AbortSignal,
): Promise<void> {
  const it = items[Symbol.iterator]();
  let failure: unknown;
  const lane = async () => {
    for (;;) {
      if (signal?.aborted || failure) return;
      const next = it.next();
      if (next.done) return;
      try {
        await work(next.value);
      } catch (e) {
        failure ??= e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, limit) }, lane));
  if (failure) throw failure;
}
