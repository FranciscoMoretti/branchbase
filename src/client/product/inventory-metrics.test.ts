import { expect, test } from "bun:test";

import type { ActivityEvent } from "../../project/catalog-contract";
import type { AppGroupSnapshot } from "../../project/worktree-status-contract";
import { diskSummary, lastActivity, worktreeUsage } from "./inventory-metrics";
import { worktree } from "./test-fixtures";

const sample = { cpuPercent: 2.5, memoryBytes: 1024, processCount: 1 };
const group: AppGroupSnapshot = {
  apps: [],
  health: "running",
  id: "db",
  instance: { id: "db1", mode: "selectable", name: "shared" },
  instances: [],
  name: "Database",
  processRunning: true,
  resources: sample,
  run: { startedAt: "2026-09-01T00:00:00Z", worktreePath: worktree.path },
  stop: "process",
};

test("only the owning worktree accounts for a shared instance and missing data stays unknown", () => {
  expect(worktreeUsage({ ...worktree, appGroups: [group, group] })).toEqual({
    cpuPercent: 2.5,
    memoryBytes: 1024,
  });
  expect(
    worktreeUsage({ ...worktree, appGroups: [group], path: "/other" })
  ).toBeUndefined();
  expect(worktreeUsage(worktree)).toBeUndefined();
});
test("one detected process with two ports contributes once", () => {
  const service = {
    address: "127.0.0.1",
    command: "app",
    cwd: worktree.path,
    managed: false,
    pid: 20,
    port: 3000,
    resources: sample,
    startedAt: null,
    url: null,
  };
  expect(
    worktreeUsage({
      branch: "main",
      id: "tree",
      isMain: true,
      path: worktree.path,
      services: [service, { ...service, port: 3001 }],
    })
  ).toEqual({ cpuPercent: 2.5, memoryBytes: 1024 });
});
test("disk totals preserve zero byte readings and flag incomplete or missing scans", () => {
  const disk = {
    bytes: 0,
    error: null,
    measuredAt: null,
    state: "ready" as const,
  };
  expect(diskSummary([{ disk }])).toEqual({
    bytes: 0,
    incomplete: false,
    measured: 1,
  });
  expect(
    diskSummary([
      { disk },
      { disk: { ...disk, bytes: 200, state: "pending" } },
      {},
    ])
  ).toEqual({ bytes: 200, incomplete: true, measured: 2 });
});
test("activity is scoped by repository and keyed by worktree ID even for unordered events", () => {
  const event: ActivityEvent = {
    at: "2026-09-01T00:00:00Z",
    groupId: "app",
    id: "a",
    kind: "runtime",
    message: "Stopped",
    repoPath: "/one",
    severity: "info",
    worktreeId: "main",
  };
  const newer = { ...event, at: "2026-09-02T00:00:00Z", repoPath: "/two" };
  const events = [newer, event, { ...event, at: "2026-08-01T00:00:00Z" }];
  expect(lastActivity(events, "/one").get("main")).toBe(Date.parse(event.at));
  expect(lastActivity(events).get("/two")).toBe(Date.parse(newer.at));
});
