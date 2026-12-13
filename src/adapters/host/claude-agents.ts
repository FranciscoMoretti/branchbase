import { execFile } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { z } from "zod";

import { agentId } from "../../project/remote-contract";
import type { ClaudeSession } from "../../project/remote-contract";
import { remoteClaude, remoteShell, sshFlags } from "./remote-ssh";

const run = promisify(execFile);
const entry = z.object({
  cwd: z.string().startsWith("/").max(4096),
  id: agentId.optional(),
  kind: z.enum(["interactive", "background"]),
  name: z.string().nullish(),
  pid: z.number().int().positive().optional(),
  sessionId: z.string().optional(),
  startedAt: z.number().int().min(0).max(8_640_000_000_000_000),
  state: z.string().optional(),
  status: z.string().optional(),
  waitingFor: z.string().optional(),
});
type Entry = z.infer<typeof entry>;
const stateFor = ({ state, status }: Entry): ClaudeSession["state"] => {
  if (state === "blocked" || status === "waiting") {
    return "attention";
  }
  if (state === "failed" || state === "stopped" || state === "done") {
    return state;
  }
  if (state === "working" || status === "busy") {
    return "working";
  }
  return status === "idle" ? "idle" : "unknown";
};
const reasons = new Map([
  ["permission prompt", "Permission requested"],
  ["input needed", "Input needed"],
  ["sandbox request", "Sandbox request"],
  ["worker request", "Worker request"],
  ["dialog open", "Dialog open"],
]);
// Join interactive sessions to the exact tmux pane via PID ancestry. Paths
// alone are ambiguous when a repository has several terminals.
const matchPane = (panes: string, processes: string) => {
  const roots = new Map<number, string>();
  const parents = new Map<number, number>();
  for (const line of panes.split("\n")) {
    const [pid, pane] = line.trim().split(/\s+/u);
    if (/^%\d+$/u.test(pane)) {
      roots.set(Number(pid), pane);
    }
  }
  for (const line of processes.split("\n")) {
    const [pid, parent] = line.trim().split(/\s+/u);
    parents.set(Number(pid), Number(parent));
  }
  return (pid: number | undefined) => {
    let cursor = pid;
    const seen = new Set<number>();
    while (cursor && !seen.has(cursor)) {
      if (roots.has(cursor)) {
        return roots.get(cursor);
      }
      seen.add(cursor);
      cursor = parents.get(cursor);
    }
  };
};
export const parseClaudeAgents = (output: string): ClaudeSession[] => {
  const [raw, panes = "", processes = ""] = output.split("\0");
  const list = z.array(z.unknown()).parse(JSON.parse(raw));
  const paneFor = matchPane(panes, processes);
  const sessions: ClaudeSession[] = [];
  for (const item of list) {
    const result = entry.safeParse(item);
    if (!result.success) {
      continue;
    }
    const a = result.data;
    const state = stateFor(a);
    sessions.push({
      backgroundId: a.kind === "background" ? a.id : undefined,
      cwd: a.cwd,
      key: a.sessionId ?? a.id ?? `${a.pid}-${a.startedAt}`,
      kind: a.kind,
      name: a.name?.trim().slice(0, 96) || undefined,
      pane: a.kind === "interactive" ? paneFor(a.pid) : undefined,
      reason:
        state === "attention" ? reasons.get(a.waitingFor ?? "") : undefined,
      startedAt: a.startedAt,
      state,
    });
  }
  if (list.length && !sessions.length) {
    throw new Error("Unsupported Claude Code session format");
  }
  return sessions;
};
// The shell's printf interprets the runtime backslash and zero as a NUL.
const inspectRemote = `${remoteClaude}; cd "$HOME" || exit 1; "$bin" agents --json </dev/null || exit 1; printf '\\0'; tmux list-panes -a -F '#{pane_pid} #{pane_id}' 2>/dev/null || :; printf '\\0'; ps -e -o pid=,ppid= 2>/dev/null || :`;
const executable = (file: string) => {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
};
const localClaude = (home: string) =>
  [
    path.join(home, ".local/bin/claude"),
    "/opt/homebrew/bin/claude",
    "/usr/local/bin/claude",
    "/usr/bin/claude",
  ].find(executable);
export const inspectClaudeAgents = async (host?: string) => {
  const home = homedir();
  const binary = host ? "ssh" : localClaude(home);
  if (!binary) {
    throw new Error("Install Claude Code to see sessions on this Mac.");
  }
  const args = host
    ? [
        ...sshFlags,
        "-T",
        "-oClearAllForwardings=yes",
        "--",
        host,
        remoteShell(inspectRemote),
      ]
    : ["agents", "--json"];
  try {
    const { stdout } = await run(binary, args, {
      cwd: home,
      maxBuffer: 2 * 1024 * 1024,
      timeout: 10_000,
    });
    return parseClaudeAgents(stdout);
  } catch {
    throw new Error(
      "Could not list sessions. Check the connection and run claude agents --json on this machine."
    );
  }
};
