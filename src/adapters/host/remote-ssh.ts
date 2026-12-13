import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createInterface } from "node:readline";

import type {
  RemoteSettings,
  RemoteSnapshot,
  TerminalRequest,
} from "../../project/remote-contract";
import { parseCwds, parseListeners } from "./host-observation";
import { reconnectingTerminal } from "./reconnecting-terminal";

export interface Tunnel {
  pid?: number;
  close: () => void;
  exited: Promise<unknown>;
}
export interface RemoteTerminal extends Tunnel {
  write: (text: string) => void;
  resize: (cols: number, rows: number) => void;
}
export interface RemoteTransport {
  inspect: (settings: RemoteSettings) => Promise<RemoteSnapshot>;
  forward: (host: string, port: number, local: number) => Promise<Tunnel>;
  attach: (
    host: string,
    request: TerminalRequest,
    output: (bytes: Uint8Array) => void
  ) => RemoteTerminal;
}

// One SSH process per owned channel. Never reuse a multiplexed master or
// forward the local authentication agent to a remote workspace.
export const sshFlags = [
  "-oBatchMode=yes",
  "-oStrictHostKeyChecking=yes",
  "-oForwardAgent=no",
  "-oForwardX11=no",
  "-oControlPath=none",
  "-oConnectTimeout=8",
  "-oServerAliveInterval=15",
  "-oServerAliveCountMax=2",
  "-e",
  "none",
];
const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

export const remoteShell = (script: string) => `sh -c ${quote(script)}`;

const inspectScript = (repositories: string[]) =>
  [
    "set -e",
    "printf 'branchbase-1\\0'",
    ...repositories.map(
      (path) =>
        `git -C ${quote(path)} worktree list --porcelain -z && printf '\\001\\0' || exit 1`
    ),
    "if command -v tmux >/dev/null; then printf 'tmux\\n'; tmux list-panes -a -F '#{session_id}|#{session_name}|#{pane_current_path}|#{pane_current_command}' 2>/dev/null || :; fi",
    "printf '\\0'",
    "if command -v lsof >/dev/null; then",
    "printf 'lsof\\n'",
    'lsof -nP -a -u "$(id -u)" -iTCP -sTCP:LISTEN -Fpcn 2>/dev/null || :',
    "printf '\\0'",
    'lsof -a -u "$(id -u)" -d cwd -Fpn 2>/dev/null || :',
    "fi",
    "printf '\\0done\\0'",
    "",
  ].join("\n");

const SESSION_ID = /^\$\d+$/u;
const CONTROL = /\p{Cc}/u;
const parseSessions = (panes: string) => {
  const sessions: RemoteSnapshot["sessions"] = [];
  for (const row of panes.split("\n")) {
    const [id, name, path, command] = row.split("|");
    if (
      SESSION_ID.test(id) &&
      name &&
      path &&
      command &&
      !sessions.some((s) => s.id === id)
    ) {
      sessions.push({ command, id, name, path });
    }
  }
  return sessions;
};
const parseTrees = (parts: string[], repositories: string[]) => {
  const worktrees: RemoteSnapshot["worktrees"] = [];
  for (const [index, repository] of repositories.entries()) {
    for (const record of parts[index].split("\0\0")) {
      const fields = record.split("\0");
      const path = fields[0].slice("worktree ".length);
      if (
        !path.startsWith("/") ||
        CONTROL.test(path) ||
        fields.includes("bare") ||
        fields.some((v) => v.startsWith("prunable")) ||
        worktrees.some((w) => w.path === path)
      ) {
        continue;
      }
      const branch =
        fields
          .find((v) => v.startsWith("branch refs/heads/"))
          ?.slice("branch refs/heads/".length) ?? "Detached HEAD";
      worktrees.push({ branch, path, ports: [], repository });
    }
  }
  return worktrees;
};
export const parseRemoteInspection = (
  raw: string,
  repositories: string[]
): RemoteSnapshot => {
  const parts = raw.split("\u0001\0");
  if (
    !raw.startsWith("branchbase-1\0") ||
    !raw.endsWith("\0done\0") ||
    parts.length !== repositories.length + 1
  ) {
    throw new Error(
      "Unexpected SSH response. Check the remote login shell and Git version."
    );
  }
  parts[0] = parts[0].slice("branchbase-1\0".length);
  const [panes, listeners, directories] =
    parts[repositories.length].split("\0");
  const sessions = parseSessions(panes);
  const worktrees = parseTrees(parts, repositories);
  const cwds = parseCwds(directories ?? "");
  const byDepth = worktrees.toSorted((a, b) => b.path.length - a.path.length);
  for (const { port, pid } of parseListeners(listeners ?? "")) {
    const cwd = cwds.get(pid);
    const tree = byDepth.find(
      (w) => cwd === w.path || cwd?.startsWith(`${w.path}/`)
    );
    if (tree && port >= 1024 && !tree.ports.includes(port)) {
      tree.ports.push(port);
    }
  }
  return {
    discovery: listeners?.startsWith("lsof\n") ?? false,
    sessions,
    tmux: panes.startsWith("tmux\n"),
    worktrees,
  };
};

const inspect = async ({ host, repositories }: RemoteSettings) => {
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  const proc = execFile(
    "ssh",
    [...sshFlags, "-T", "-oClearAllForwardings=yes", "--", host, "sh -s"],
    { maxBuffer: 2 * 1024 * 1024, timeout: 15_000 },
    // oxlint-disable-next-line promise/prefer-await-to-callbacks -- execFile exposes stdin alongside the bounded completion callback.
    (error, stdout, stderr) => {
      if (error) {
        reject(
          new Error(
            stderr.trim().slice(0, 400) ||
              "SSH failed. Check your host, key and repository paths."
          )
        );
      } else {
        resolve(stdout);
      }
    }
  );
  proc.stdin?.on("error", reject).end(inspectScript(repositories));
  const output = await promise;
  return parseRemoteInspection(output, repositories);
};

const forward = async (
  host: string,
  port: number,
  local: number
): Promise<Tunnel> => {
  const child = spawn(
    "ssh",
    [
      ...sshFlags,
      "-T",
      "-oExitOnForwardFailure=yes",
      "-L",
      `127.0.0.1:${local}:127.0.0.1:${port}`,
      "--",
      host,
      "echo ready; exec cat",
    ],
    { stdio: "pipe" }
  );
  let message = "";
  child.stderr.on("data", (data) => {
    message = (message + data).slice(-400);
  });
  const exited = (async () => {
    try {
      await once(child, "close");
    } catch (error) {
      message = String(error);
    }
    return null;
  })();
  const close = () => {
    child.stdin.end();
    child.kill();
  };
  try {
    const lines = createInterface({ input: child.stdout });
    const ready = once(lines, "line", {
      signal: AbortSignal.timeout(12_000),
    });
    const data = await Promise.race([ready, exited]);
    lines.close();
    if (data?.[0] !== "ready") {
      throw new Error(message || "Could not start SSH forwarding");
    }
    return { close, exited, pid: child.pid };
  } catch (error) {
    close();
    throw error;
  }
};

// Only use the user's installed CLI. Never resolve an executable from a checkout.
export const remoteClaude =
  'for bin in "$HOME/.local/bin/claude" /opt/homebrew/bin/claude /usr/local/bin/claude /usr/bin/claude; do if [ -f "$bin" ] && [ -x "$bin" ]; then break; fi; done; [ -f "$bin" ] && [ -x "$bin" ] || exit 127';
export const terminalCommand = (target: TerminalRequest["target"]) => {
  if ("claude" in target) {
    return remoteShell(
      `${remoteClaude}; exec "$bin" attach ${quote(target.claude)}`
    );
  }
  if ("pane" in target) {
    // A %pane target also selects its window and pane on attach, even
    // if the session currently has another window active (tmux 3.3a).
    return `exec tmux attach-session -t ${quote(target.pane)}`;
  }
  if ("session" in target) {
    return `exec tmux attach-session -t ${quote(target.session)}`;
  }
  const name = `bb-${createHash("sha256").update(target.path).digest("hex").slice(0, 16)}`;
  return `cd ${quote(target.path)} && exec tmux new-session -A -s ${name}`;
};
const attach: RemoteTransport["attach"] = (host, request, output) => {
  if (typeof Bun.Terminal !== "function") {
    throw new TypeError(
      "Upgrade Bun on this computer to enable interactive terminals."
    );
  }
  const child = Bun.spawn(
    [
      "ssh",
      ...sshFlags,
      "-tt",
      "-oClearAllForwardings=yes",
      "--",
      host,
      terminalCommand(request.target),
    ],
    {
      env: { ...process.env, TERM: "xterm-256color" },
      terminal: {
        cols: request.cols,
        data: (_, data) => output(data),
        rows: request.rows,
      },
    }
  );
  const tty = child.terminal;
  if (!tty) {
    child.kill();
    throw new Error("Failed to allocate a terminal");
  }
  return {
    close: () => {
      if (child.exitCode === null) {
        child.kill();
      }
      tty.close();
    },
    exited: (async () => {
      try {
        return await child.exited;
      } finally {
        tty.close();
      }
    })(),
    resize: (cols, rows) => tty.resize(cols, rows),
    write: (text) => {
      tty.write(text);
    },
  };
};

export const sshTransport: RemoteTransport = {
  attach: reconnectingTerminal(attach),
  forward,
  inspect,
};
