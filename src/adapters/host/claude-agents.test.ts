import { expect, test } from "bun:test";

import { parseClaudeAgents } from "./claude-agents";
import { remoteShell, terminalCommand } from "./remote-ssh";

const base = { cwd: "/repo", kind: "interactive", startedAt: 1234 };
test("Claude sessions are matched to panes by PID ancestry even in the same worktree", () => {
  const [busy, blocked, other] = parseClaudeAgents(
    [
      JSON.stringify([
        { ...base, pid: 41, prompt: "private text", status: "busy" },
        {
          ...base,
          pid: 52,
          status: "waiting",
          waitingFor: "permission prompt",
        },
        { ...base, pid: 65, status: "idle" },
      ]),
      "30 %1\n51 %2",
      "41 40\n40 30\n52 51\n65 66\n66 65",
    ].join("\0")
  );
  expect(busy).toMatchObject({ pane: "%1", state: "working" });
  expect(busy).not.toHaveProperty("prompt");
  expect(blocked).toMatchObject({
    pane: "%2",
    reason: "Permission requested",
    state: "attention",
  });
  expect(other.pane).toBeUndefined();
  expect(other.state).toBe("idle");
  expect(terminalCommand({ pane: "%2" })).toBe(
    "exec tmux attach-session -t '%2'"
  );
});
test("native background state takes precedence over idle and untrusted status details are dropped", () => {
  const list = parseClaudeAgents(
    JSON.stringify([
      {
        ...base,
        id: "b3a5",
        kind: "background",
        state: "blocked",
        status: "idle",
        waitingFor: "private question",
      },
      { ...base, id: "bad id", kind: "background", state: "working" },
      { ...base, id: "a3", kind: "background", state: "working" },
      { ...base, id: "b4", kind: "background", state: "done" },
    ])
  );
  expect(list.map((item) => item.state)).toEqual([
    "attention",
    "working",
    "done",
  ]);
  expect(JSON.stringify(list)).not.toContain("private");
  expect(list[0].backgroundId).toBe("b3a5");
  expect(terminalCommand({ claude: "b3a5" })).toStartWith("sh -c ");
  expect(terminalCommand({ claude: "b3a5" })).toContain("b3a5");
  expect(() => parseClaudeAgents("not json")).toThrow();
  expect(() => parseClaudeAgents("[{}]")).toThrow("Unsupported");
});

test("the login shell passes quoted scripts intact to sh", () => {
  const script = remoteShell(
    "for name in 'one two' 'three'; do printf '%s\\n' \"$name\"; done"
  );
  const result = Bun.spawnSync(["/bin/sh", "-c", script]);
  expect(result.exitCode).toBe(0);
  expect(result.stdout.toString()).toBe("one two\nthree\n");
});
