import { expect, test } from "bun:test";
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import pathModule from "node:path";

import { WorktreeDiskUsageCache } from "../../project/worktree-disk-usage";
import { DiskUsageHistory } from "./disk-usage";

test("restored sizes are local to a daemon, checked against directory identity and forgotten on removal", async () => {
  const root = mkdtempSync(pathModule.join(tmpdir(), "bb-size-"));
  const path = pathModule.join(root, "repo");
  mkdirSync(path);
  const calls: string[] = [];
  const open = () =>
    new WorktreeDiskUsageCache((folder) => {
      calls.push(folder);
      return Promise.resolve(1024);
    }, new DiskUsageHistory(root));
  try {
    const first = open();
    expect(await first.readMany([path])).toMatchObject([
      { bytes: 1024, state: "ready" },
    ]);
    first.close();
    const restored = open();
    expect(restored.read(path)).toMatchObject({ bytes: 1024, state: "ready" });
    expect(calls).toEqual([path]);
    restored.close();
    expect(new DiskUsageHistory(path).get(path)).toBeUndefined();
    renameSync(path, `${path}-old`);
    mkdirSync(path);
    const replaced = open();
    expect(replaced.read(path)).toMatchObject({
      bytes: null,
      state: "pending",
    });
    await replaced.readMany([path]);
    replaced.forget(path);
    replaced.close();
    expect(new DiskUsageHistory(root).get(path)).toBeUndefined();
    writeFileSync(pathModule.join(root, "disk-usage.json"), "invalid");
    expect(new DiskUsageHistory(root).get(path)).toBeUndefined();
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});
test("stale sizes return immediately and refresh once in the background", async () => {
  const root = mkdtempSync(pathModule.join(tmpdir(), "bb-stale-"));
  const old = new DiskUsageHistory(root);
  const measuredAt = new Date(Date.now() - 310_000).toISOString();
  old.save(root, 42, measuredAt);
  old.flush();
  const refresh = Promise.withResolvers<number>();
  let calls = 0;
  const cache = new WorktreeDiskUsageCache(() => {
    calls += 1;
    return refresh.promise;
  }, new DiskUsageHistory(root));
  try {
    expect(await cache.readMany([root])).toMatchObject([
      { bytes: 42, measuredAt, state: "pending" },
    ]);
    expect(cache.read(root).state).toBe("pending");
    refresh.resolve(256);
    await Promise.resolve();
    expect(cache.read(root)).toMatchObject({ bytes: 256, state: "ready" });
    expect(calls).toBe(1);
  } finally {
    cache.close();
    rmSync(root, { force: true, recursive: true });
  }
}, 1000);
