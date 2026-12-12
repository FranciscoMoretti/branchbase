import { spawnSync } from "node:child_process";

import type { CommandReceipt } from "../command-contract";
import type { WorkspaceController } from "../workspace-controller";
import { requiredString } from "./command";

export const deleteWorktree = (
  controller: WorkspaceController,
  input: Record<string, unknown>
): CommandReceipt => {
  const repoPath = requiredString(input.repoPath, "Repository path");
  const worktreeId = requiredString(input.worktreeId, "Worktree");
  const { mainWorktreePath, worktree } = controller.worktreeRemovalTarget(
    repoPath,
    worktreeId
  );
  const result = spawnSync("git", ["worktree", "remove", worktree.path], {
    cwd: mainWorktreePath,
    encoding: "utf-8",
    env: { ...process.env, LC_ALL: "C" },
  });
  if (result.status !== 0) {
    const reason = (
      result.stderr ||
      result.stdout ||
      "Git refused to remove the worktree"
    ).trim();
    if (reason.includes("contains modified or untracked files")) {
      throw new Error(
        `The checkout for ${worktree.branch} has local changes. Commit them or stash them, including untracked files, then try again.`
      );
    }
    if (reason.includes("cannot remove a locked working tree")) {
      throw new Error(
        `The checkout for ${worktree.branch} is locked. Unlock it in Git before removing it.`
      );
    }
    throw new Error(reason);
  }
  controller.forgetWorktreeDiskUsage(worktree.path);
  return {
    command: "delete-worktree",
    message: `Deleted ${worktree.branch}`,
    ok: true,
    worktreeId,
  };
};
