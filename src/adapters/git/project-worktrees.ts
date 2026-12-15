import { execFile, spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import pathModule from "node:path";
import { promisify } from "node:util";

import { parseWorktreeList } from "./discover-worktrees";
import type { DiscoveredWorktree } from "./discover-worktrees";

export const git = (cwd: string, args: string[]): string => {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf-8",
    timeout: 3000,
  });
  if (result.status !== 0) {
    throw new Error(
      (result.stderr || result.stdout || "Git command failed").trim()
    );
  }
  return result.stdout.trim();
};

export const worktreeId = (path: string): string =>
  Buffer.from(realpathSync(path)).toString("base64url");

export interface ResolvedWorktree extends Omit<DiscoveredWorktree, "path"> {
  id: string;
  path: string;
}

const listArgs = ["worktree", "list", "--porcelain"];
const resolveList = (output: string): ResolvedWorktree[] =>
  parseWorktreeList(output)
    .filter((item) => !item.prunable && existsSync(item.path))
    .map((item) => {
      const path = realpathSync(item.path);
      return { ...item, id: worktreeId(path), path };
    });

export const resolveWorktrees = (repositoryRoot: string) =>
  resolveList(git(repositoryRoot, listArgs));

/** A checkout root already identifies the Git directory. Keep Git's root
 * validation for subdirectories, missing repositories and bare repositories. */
export const discoverProjectWorktrees = (path: string): ResolvedWorktree[] =>
  resolveWorktrees(
    existsSync(pathModule.join(path, ".git"))
      ? path
      : git(path, ["rev-parse", "--show-toplevel"])
  );

const execFileAsync = promisify(execFile);

/** Only parallelize read-only Git discovery. Keep errors scoped to their row
 * and retain synchronous validation for paths outside a checkout root. */
export const catalogWorktrees = async (paths: string[]) => {
  const snapshots = new Map<string, ResolvedWorktree[] | Error>();
  const pending = paths
    .filter((path) => existsSync(pathModule.join(path, ".git")))
    .values();
  const worker = async () => {
    for (const path of pending) {
      try {
        // oxlint-disable-next-line no-await-in-loop -- Bound concurrent git processes across the catalog.
        const { stdout } = await execFileAsync("git", listArgs, {
          cwd: path,
          encoding: "utf-8",
          timeout: 3000,
        });
        snapshots.set(path, resolveList(stdout));
      } catch (error) {
        snapshots.set(
          path,
          error instanceof Error ? error : new Error(String(error))
        );
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(paths.length, 6) }, worker));
  return (path: string) => {
    const result = snapshots.get(path);
    if (result instanceof Error) {
      throw result;
    }
    if (result) {
      return result;
    }
    const worktrees = discoverProjectWorktrees(path);
    snapshots.set(path, worktrees);
    return worktrees;
  };
};

export const readOnlyWorktreePath = (
  repoPath: string,
  worktreeIdValue: string
): string => {
  let worktreePaths: string[];
  try {
    const selectedRoot = git(repoPath, ["rev-parse", "--show-toplevel"]);
    worktreePaths = resolveWorktrees(selectedRoot).map(({ path }) => path);
  } catch (error) {
    throw new Error(
      `Could not resolve BranchBase worktrees for "${repoPath}": ${
        error instanceof Error ? error.message : String(error)
      }`,
      { cause: error }
    );
  }
  const worktreePath = worktreePaths.find(
    (path) => worktreeId(path) === worktreeIdValue
  );
  if (!worktreePath) {
    throw new Error("Unknown worktree");
  }
  return worktreePath;
};

export const projectAliasPaths = (repoPath: string): Set<string> => {
  const aliases = new Set([repoPath, pathModule.resolve(repoPath)]);
  if (!existsSync(repoPath)) {
    return aliases;
  }
  try {
    aliases.add(realpathSync(repoPath));
  } catch {
    return aliases;
  }
  try {
    const root = git(repoPath, ["rev-parse", "--show-toplevel"]);
    aliases.add(pathModule.resolve(root));
    for (const worktree of parseWorktreeList(
      git(repoPath, ["worktree", "list", "--porcelain"])
    )) {
      aliases.add(pathModule.resolve(worktree.path));
      if (existsSync(worktree.path)) {
        try {
          aliases.add(realpathSync(worktree.path));
        } catch {
          // A concurrently removed worktree is still covered by its saved path.
        }
      }
    }
    try {
      const commonDirectory = pathModule.resolve(
        repoPath,
        git(repoPath, ["rev-parse", "--git-common-dir"])
      );
      if (pathModule.basename(commonDirectory) === ".git") {
        aliases.add(pathModule.resolve(commonDirectory, ".."));
      }
    } catch {
      // The top-level root remains useful when common-dir discovery is unavailable.
    }
  } catch {
    // Removal must still work by the exact saved path when Git is unavailable.
  }
  return aliases;
};
