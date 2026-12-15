import { expect, test } from "bun:test";
import {
  existsSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  utimesSync,
} from "node:fs";
import { tmpdir } from "node:os";
import pathModule from "node:path";

import { readGitActivity } from "./last-activity";
import { git } from "./project-worktrees";

test("Git activity uses the HEAD commit or the newest changed regular file, including staged and untracked paths", async () => {
  const cwd = realpathSync(
    mkdtempSync(pathModule.join(tmpdir(), "bb-activity-"))
  );
  const file = (name: string) => pathModule.join(cwd, name);
  const write = (name: string, seconds: number) => {
    writeFileSync(file(name), "new content");
    utimesSync(file(name), seconds, seconds);
  };
  try {
    git(cwd, ["init", "-q"]);
    expect(await readGitActivity(cwd, null)).toBeUndefined();
    writeFileSync(file(".gitignore"), "build.log\n");
    writeFileSync(file("tracked.txt"), "first");
    git(cwd, ["add", "."]);
    git(cwd, [
      "-c",
      "user.name=Test",
      "-c",
      "user.email=t@example.com",
      "commit",
      "-qm",
      "private message",
    ]);
    const head = git(cwd, ["rev-parse", "HEAD"]);
    const seconds = Number(git(cwd, ["log", "-1", "--format=%ct"]));
    write("build.log", seconds + 90);
    symlinkSync(file("build.log"), file("link"));
    expect(await readGitActivity(cwd, head)).toEqual({
      at: seconds * 1000,
      message: `Git commit · ${head.slice(0, 8)}`,
      source: "commit",
    });
    write("tracked.txt", seconds + 2);
    expect(await readGitActivity(cwd, head)).toMatchObject({
      at: (seconds + 2) * 1000,
      source: "file",
    });
    git(cwd, ["add", "tracked.txt"]);
    expect(await readGitActivity(cwd, head)).toMatchObject({
      message: "File modified · tracked.txt",
    });
    write("hello world.ts", seconds + 8);
    expect(await readGitActivity(cwd, head)).toMatchObject({
      at: (seconds + 8) * 1000,
      message: "File modified · hello world.ts",
    });
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
});
test("activity inspection never invokes repository filters or filesystem monitors", async () => {
  const cwd = realpathSync(
    mkdtempSync(pathModule.join(tmpdir(), "bb-filter-"))
  );
  try {
    git(cwd, ["init", "-q"]);
    writeFileSync(
      pathModule.join(cwd, ".gitattributes"),
      "*.txt filter=custom\n"
    );
    const changed = pathModule.join(cwd, "example.txt");
    writeFileSync(changed, "first");
    git(cwd, ["add", "."]);
    git(cwd, ["config", "filter.custom.clean", "touch filter-ran && cat"]);
    git(cwd, ["config", "core.fsmonitor", "touch monitor-ran"]);
    writeFileSync(changed, "other");
    const result = await readGitActivity(cwd, null);
    expect(result?.source).toBe("file");
    expect(existsSync(pathModule.join(cwd, "filter-ran"))).toBe(false);
    expect(existsSync(pathModule.join(cwd, "monitor-ran"))).toBe(false);
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
});
