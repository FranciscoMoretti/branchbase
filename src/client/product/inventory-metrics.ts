import type { ActivityEvent } from "../../project/catalog-contract";
import type { Observation } from "../../project/discovery-contract";
import type { DiskUsage } from "../../project/disk-usage-contract";
import type { WorktreeSnapshot } from "../../project/worktree-status-contract";

interface Usage {
  cpuPercent: number;
  memoryBytes: number;
}

export const worktreeUsage = (
  tree: WorktreeSnapshot | Observation["worktrees"][number]
): Usage | undefined => {
  const samples = new Map<string | number, Usage>();
  if ("appGroups" in tree) {
    for (const group of tree.appGroups) {
      // Shared instances also appear in consumers' snapshots.
      if (group.run && group.run.worktreePath !== tree.path) {
        continue;
      }
      if (group.resources) {
        samples.set(group.instance.id, group.resources);
      }
    }
  } else {
    for (const service of tree.services) {
      if (service.resources) {
        samples.set(service.pid, service.resources);
      }
    }
  }
  if (!samples.size) {
    return;
  }
  const total = { cpuPercent: 0, memoryBytes: 0 };
  for (const usage of samples.values()) {
    total.cpuPercent += usage.cpuPercent;
    total.memoryBytes += usage.memoryBytes;
  }
  return total;
};

export const lastActivity = (events: ActivityEvent[], repoPath?: string) => {
  const times = new Map<string, number>();
  for (const event of events) {
    if (repoPath && event.repoPath !== repoPath) {
      continue;
    }
    const key = repoPath ? event.worktreeId : event.repoPath;
    const time = Date.parse(event.at);
    if (key && time > (times.get(key) ?? 0)) {
      times.set(key, time);
    }
  }
  return times;
};

export const diskSummary = (rows: { disk?: DiskUsage }[]) => {
  let bytes = 0;
  let measured = 0;
  let incomplete = false;
  for (const { disk } of rows) {
    if (typeof disk?.bytes === "number") {
      bytes += disk.bytes;
      measured += 1;
    }
    if (disk?.state !== "ready") {
      incomplete = true;
    }
  }
  return { bytes, incomplete, measured };
};
