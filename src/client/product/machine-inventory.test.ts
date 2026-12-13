import { expect, test } from "bun:test";

import { machineInventory } from "./machine-inventory";

test("identical paths are separate per machine and searches match across columns", () => {
  const tree = { branch: "main", path: "/dev/site" };
  const project = {
    addedAt: "",
    error: null,
    name: "Site",
    observation: {
      configured: false,
      repoPath: tree.path,
      updatedAt: "",
      warning: null,
      worktrees: [{ ...tree, id: "abc", isMain: true, services: [] }],
    },
    path: tree.path,
    pins: [],
    workspace: null,
  };
  const remote = {
    host: "alex@lab",
    id: "remote",
    name: "Linux",
    previews: [],
    repositories: [tree.path],
    snapshot: {
      discovery: true,
      sessions: [],
      tmux: true,
      worktrees: [{ ...tree, ports: [3210], repository: tree.path }],
    },
  };
  const all = machineInventory([project], [remote], "main");
  expect(all).toHaveLength(2);
  expect(all[0].id).not.toBe(all[1].id);
  expect(
    new URL(all[0].local ?? "", "http://localhost").searchParams.get("worktree")
  ).toBe("abc");
  expect(all[1].local).toBeUndefined();
  expect(machineInventory([project], [remote], "site LAB 3210")).toEqual([
    all[1],
  ]);
  expect(
    machineInventory([], [{ ...remote, snapshot: undefined }], "")
  ).toEqual([]);
});
