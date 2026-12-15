import { expect, test } from "bun:test";
import {
  mkdtempSync,
  realpathSync,
  rmSync,
  mkdirSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import pathModule from "node:path";

import { catalogWorktrees, git } from "./project-worktrees";

test("catalog discovery isolates broken checkouts and reuses Git only for one refresh", async () => {
  const base = realpathSync(
    mkdtempSync(pathModule.join(tmpdir(), "bb-catalog-"))
  );
  const valid = pathModule.join(base, "valid");
  const broken = pathModule.join(base, "broken");
  try {
    mkdirSync(valid);
    mkdirSync(broken);
    git(valid, ["init", "-q", "--initial-branch=main"]);
    writeFileSync(pathModule.join(broken, ".git"), "invalid");
    const discover = await catalogWorktrees([broken, valid]);
    expect(() => discover(broken)).toThrow();
    expect(discover(valid)[0]).toMatchObject({ branch: "main", path: valid });
    git(valid, ["symbolic-ref", "HEAD", "refs/heads/other"]);
    expect(discover(valid)[0].branch).toBe("main");
    const refreshed = await catalogWorktrees([valid]);
    expect(refreshed(valid)[0].branch).toBe("other");
  } finally {
    rmSync(base, { force: true, recursive: true });
  }
});
