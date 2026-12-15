import type { DiskUsage } from "./disk-usage-contract";

interface History {
  get: (path: string) => { bytes: number; measuredAt: string } | undefined;
  save: (path: string, bytes: number, measuredAt: string) => void;
  forget: (path: string) => void;
  flush: () => void;
}
const freshnessMs = 300_000;

interface Entry {
  at: number;
  requestedAt: number;
  controller: AbortController;
  result: DiskUsage;
  done: PromiseWithResolvers<void>;
}

/** Cached background scans. Disk traversal never blocks dashboard reads. */
export class WorktreeDiskUsageCache {
  private readonly entries = new Map<string, Entry>();
  private readonly queue = new Map<string, Entry>();
  private active = 0;
  private closed = false;

  private readonly measure: (
    path: string,
    signal: AbortSignal
  ) => Promise<number>;

  private readonly history?: History;
  constructor(
    measure: (path: string, signal: AbortSignal) => Promise<number>,
    history?: History
  ) {
    this.measure = measure;
    this.history = history;
  }

  read(path: string, refresh = false): DiskUsage {
    const previous = this.entries.get(path);
    if (previous) {
      previous.requestedAt = Date.now();
    }
    if (
      previous &&
      (previous.result.state === "pending" ||
        (!refresh && Date.now() - previous.at < freshnessMs))
    ) {
      return previous.result;
    }
    if (this.closed) {
      return {
        bytes: null,
        error: "Disk scanner is stopped.",
        measuredAt: null,
        state: "unavailable",
      };
    }
    const saved = previous ? undefined : this.history?.get(path);
    if (
      saved &&
      !refresh &&
      Date.now() - Date.parse(saved.measuredAt) < freshnessMs
    ) {
      return { ...saved, error: null, state: "ready" };
    }
    const last = previous?.result ?? saved;
    return this.enqueue(path, {
      bytes: last?.bytes ?? null,
      error: null,
      measuredAt: last?.measuredAt ?? null,
      state: "pending",
    });
  }
  private enqueue(path: string, result: DiskUsage) {
    // Refuse excess work until the next read instead of growing an unbounded queue.
    if (this.queue.size >= 64) {
      return result;
    }
    if (this.entries.size >= 512) {
      for (const [key, entry] of this.entries) {
        if (entry.result.state !== "pending") {
          this.entries.delete(key);
          break;
        }
      }
    }
    const entry: Entry = {
      at: Date.now(),
      controller: new AbortController(),
      done: Promise.withResolvers(),
      requestedAt: Date.now(),
      result,
    };
    this.entries.set(path, entry);
    this.queue.set(path, entry);
    this.drain();
    return entry.result;
  }

  /** Only explicit size requests wait. Return partial results before the SDK request times out. */
  async readMany(paths: string[], waitMs = 4000): Promise<DiskUsage[]> {
    const scans = paths.map((path) => {
      const result = this.read(path);
      const entry = this.entries.get(path);
      return entry?.result === result ? entry : { done: undefined, result };
    });
    const pending = scans.flatMap((scan) =>
      scan.done && scan.result.state === "pending" ? [scan.done.promise] : []
    );
    if (
      pending.length &&
      scans.some(
        (scan) => scan.result.bytes === null && scan.result.state === "pending"
      )
    ) {
      const timeout: PromiseWithResolvers<void> = Promise.withResolvers();
      const timer = setTimeout(timeout.resolve, waitMs);
      try {
        await Promise.race([Promise.all(pending), timeout.promise]);
      } finally {
        clearTimeout(timer);
      }
    }
    return scans.map((scan) => scan.result);
  }

  forget(path: string): void {
    const entry = this.entries.get(path);
    this.history?.forget(path);
    entry?.controller.abort();
    entry?.done.resolve();
    this.entries.delete(path);
    this.queue.delete(path);
  }

  close(): void {
    this.closed = true;
    for (const entry of this.entries.values()) {
      entry.controller.abort();
      entry.done.resolve();
    }
    this.queue.clear();
    this.entries.clear();
    this.history?.flush();
  }

  private drain(): void {
    while (!this.closed && this.active < 2 && this.queue.size > 0) {
      const next = this.queue.entries().next().value;
      if (!next) {
        return;
      }
      const [path, entry] = next;
      this.queue.delete(path);
      if (Date.now() - entry.requestedAt > 30_000) {
        this.entries.delete(path);
        entry.done.resolve();
        continue;
      }
      this.active += 1;
      void this.scan(path, entry);
    }
  }

  private async scan(path: string, entry: Entry): Promise<void> {
    try {
      const bytes = await this.measure(path, entry.controller.signal);
      const measuredAt = new Date().toISOString();
      if (this.entries.get(path) === entry) {
        this.history?.save(path, bytes, measuredAt);
      }
      entry.result = {
        bytes,
        error: null,
        measuredAt,
        state: "ready",
      };
    } catch {
      entry.result = {
        bytes: null,
        error:
          "Could not measure this folder. Check access; measurement retries automatically.",
        measuredAt: null,
        state: "unavailable",
      };
    } finally {
      entry.at = Date.now();
      entry.done.resolve();
      this.active -= 1;
      this.drain();
    }
  }
}
