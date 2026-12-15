import { lstatSync } from "node:fs";
import pathModule from "node:path";

import { z } from "zod";

import { readJsonFile, writeJsonFile } from "./json-file";

const limit = 512;
const entry = z.object({
  bytes: z.number().int().nonnegative(),
  identity: z.string(),
  measuredAt: z.iso.datetime(),
  path: z.string(),
});
const history = z.object({
  entries: z.array(entry).max(limit),
  version: z.literal(1),
});

const directoryIdentity = (path: string) => {
  try {
    const stat = lstatSync(path, { bigint: true });
    return stat.isDirectory()
      ? [stat.dev, stat.ino, stat.birthtimeNs].join(":")
      : null;
  } catch {
    return null;
  }
};

/** Disposable display data scoped to the daemon's state directory. Never restore a path from disk as a scan target. */
export class DiskUsageHistory {
  private readonly file: string;
  private readonly records = new Map<string, z.infer<typeof entry>>();
  private loaded = false;
  private timer?: ReturnType<typeof setTimeout>;
  constructor(directory: string) {
    this.file = pathModule.join(directory, "disk-usage.json");
  }
  private load() {
    if (this.loaded) {
      return;
    }
    this.loaded = true;
    try {
      const data = history.safeParse(readJsonFile(this.file));
      for (const saved of data.data?.entries ?? []) {
        this.records.set(saved.path, saved);
      }
    } catch {
      // Missing, damaged or unreadable cache files can be rebuilt on demand.
    }
  }
  get(path: string) {
    this.load();
    const saved = this.records.get(path);
    if (
      !saved ||
      Date.parse(saved.measuredAt) > Date.now() ||
      directoryIdentity(path) !== saved.identity
    ) {
      return;
    }
    return { bytes: saved.bytes, measuredAt: saved.measuredAt };
  }
  save(path: string, bytes: number, measuredAt: string) {
    this.load();
    const identity = directoryIdentity(path);
    if (!identity) {
      return;
    }
    this.records.delete(path);
    this.records.set(path, { bytes, identity, measuredAt, path });
    const first = this.records.keys().next();
    if (this.records.size > limit && !first.done) {
      this.records.delete(first.value);
    }
    this.schedule();
  }
  forget(path: string) {
    this.load();
    if (this.records.delete(path)) {
      this.schedule();
    }
  }
  private schedule() {
    if (!this.timer) {
      this.timer = setTimeout(() => this.flush(), 300);
      this.timer.unref();
    }
  }
  flush() {
    if (!this.timer) {
      return;
    }
    clearTimeout(this.timer);
    this.timer = undefined;
    try {
      writeJsonFile(this.file, {
        entries: [...this.records.values()],
        version: 1,
      });
    } catch {
      // Retain the in-memory results even if the cache cannot be written.
    }
  }
}
