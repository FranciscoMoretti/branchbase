import { execFile } from "node:child_process";
import { lstat, realpath } from "node:fs/promises";
import pathModule from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const gitRead = async (cwd: string, args: string[]) => {
  const { stdout } = await run(
    "git",
    [
      "--no-optional-locks",
      "-c",
      "core.fsmonitor=false",
      "-c",
      "core.hooksPath=/dev/null",
      ...args,
    ],
    {
      cwd,
      env: { ...process.env, GIT_NO_LAZY_FETCH: "1", GIT_TERMINAL_PROMPT: "0" },
      maxBuffer: 4 * 1024 * 1024,
      timeout: 3000,
    }
  );
  return stdout;
};

export interface GitActivity {
  at: number;
  source: "commit" | "file";
  message: string;
}

const filterOverrides = async (cwd: string) => {
  // Even read-only status can invoke a configured clean or long-running filter.
  // Disable all such drivers without reading their commands or executing them.
  const names = await gitRead(cwd, [
    "config",
    "--null",
    "--name-only",
    "--list",
  ]);
  const drivers = new Set<string>();
  for (const name of names.split("\0")) {
    const match = /^(?<driver>filter\..+)\.(?:clean|process|required)$/iu.exec(
      name
    );
    if (match?.groups?.driver) {
      drivers.add(match.groups.driver);
    }
  }
  return [...drivers].flatMap((driver) => [
    "-c",
    `${driver}.process=`,
    "-c",
    `${driver}.clean=`,
    "-c",
    `${driver}.required=false`,
  ]);
};

const modification = async (
  cwd: string,
  file: string
): Promise<GitActivity | undefined> => {
  const path = pathModule.resolve(cwd, file);
  if (!path.startsWith(cwd + pathModule.sep)) {
    return;
  }
  try {
    const stat = await lstat(path);
    if (!stat.isFile() || (await realpath(path)) !== path) {
      return;
    }
    return {
      at: stat.mtimeMs,
      message: `File modified · ${file.replaceAll(/\p{Cc}/gu, " ").slice(0, 200)}`,
      source: "file",
    };
  } catch {
    // Files can disappear between status and inspection.
  }
};

const latestChange = async (cwd: string) => {
  const flags = await filterOverrides(cwd);
  const status = await gitRead(cwd, [
    ...flags,
    "status",
    "--porcelain=v1",
    "-z",
    "--no-renames",
    "--untracked-files=all",
    "--ignore-submodules=all",
  ]);
  const files = status
    .split("\0")
    .filter(Boolean)
    .map((line) => line.slice(3));
  let latest: GitActivity | undefined;
  for (let i = 0; i < files.length; i += 32) {
    // oxlint-disable-next-line no-await-in-loop -- Keep per-checkout filesystem concurrency bounded.
    const changes = await Promise.all(
      files.slice(i, i + 32).map((file) => modification(cwd, file))
    );
    for (const change of changes) {
      if (change && (!latest || change.at > latest.at)) {
        latest = change;
      }
    }
  }
  return latest;
};

export const readGitActivity = async (
  cwd: string,
  head: string | null
): Promise<GitActivity | undefined> => {
  const commit = async (): Promise<GitActivity | undefined> => {
    if (!head || !/^[a-f0-9]{40,64}$/u.test(head) || /^0+$/u.test(head)) {
      return;
    }
    const timestamp = await gitRead(cwd, [
      "log",
      "-1",
      "--no-show-signature",
      "--format=%ct",
      head,
      "--",
    ]);
    const at = Number(timestamp.trim()) * 1000;
    if (Number.isFinite(at) && at > 0) {
      return {
        at,
        message: `Git commit · ${head.slice(0, 8)}`,
        source: "commit",
      };
    }
  };
  const committed = await commit().catch(() => null);
  const changed = await latestChange(cwd).catch(() => null);
  if (changed && changed.at > (committed?.at ?? 0)) {
    return changed;
  }
  if (committed) {
    return committed;
  }
};
