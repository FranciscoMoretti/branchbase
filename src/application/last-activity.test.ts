import { expect, test } from "bun:test";

import type { LastActivity, ActivityEvent } from "../project/catalog-contract";
import { LastActivityReader, latestByRow } from "./last-activity";

const first = "2026-09-01T00:00:00.000Z";
const second = "2026-09-02T00:00:00.000Z";
const third = "2026-09-03T00:00:00.000Z";
const event: LastActivity = {
  at: first,
  message: "Stopped",
  repoPath: "/one",
  source: "branchbase",
  worktreeId: "main",
};

test("selects latest timestamps across sources per repository or worktree, including unordered events", () => {
  const commit = {
    ...event,
    at: second,
    source: "commit" as const,
    worktreeId: "linked",
  };
  const elsewhere = { ...event, at: third, repoPath: "/two" };
  const items = [elsewhere, commit, event, { ...event, at: "invalid" }];
  expect(latestByRow(items)).toEqual([elsewhere, commit]);
  expect(latestByRow(items, "/one")).toEqual([commit, event]);
});

test("agent metadata is scoped to the correct checkout and cached separately from fresh command history", async () => {
  let reads = 0;
  const events: ActivityEvent[] = [];
  const reader = new LastActivityReader({
    claude: () =>
      Promise.resolve([
        {
          cwd: "/missing/one/nested/src",
          key: "key",
          kind: "interactive",
          startedAt: Date.parse(first),
          state: "idle",
        },
      ]),
    codex: () =>
      Promise.resolve({
        tasks: [
          {
            task: {
              activity: {
                observedAt: second,
                state: "working",
                subagentCount: 0,
              },
              contextSharedAt: null,
              createdAt: first,
              id: "task",
              title: "private",
              updatedAt: first,
            },
            worktreePath: "/missing/one",
          },
        ],
        updatedAt: third,
      }),
    events: () => events,
    targets: () => {
      reads += 1;
      return Promise.resolve(
        ["main", "nested"].map((id, index) => ({
          branch: id,
          head: null,
          id,
          path: index ? "/missing/one/nested" : "/missing/one",
          prunable: false,
          repoPath: "/one",
        }))
      );
    },
  });
  try {
    const [a, b] = await Promise.all([
      reader.read("/one"),
      reader.read("/one"),
    ]);
    expect(a).toEqual(b);
    expect(a.items).toMatchObject([
      { at: second, source: "codex", worktreeId: "main" },
      { at: first, source: "claude", worktreeId: "nested" },
    ]);
    expect(JSON.stringify(a)).not.toContain("private");
    events.push({
      at: third,
      id: "app",
      kind: "runtime",
      message: "App started",
      repoPath: "/one",
      severity: "info",
      worktreeId: "main",
    });
    const updated = await reader.read("/one");
    expect(updated.items[0]).toMatchObject({
      message: "App started",
      source: "branchbase",
    });
    expect(reads).toBe(1);
  } finally {
    reader.close();
  }
});
