import path from "node:path";
import { parseArgs } from "node:util";

import { terminalLabel } from "../../project/remote-contract";
import type {
  TerminalRequest,
  RemoteView,
} from "../../project/remote-contract";
import type { BranchBase } from "../../sdk";

export const TERMINAL_HELP = `  branchbase terminal [--repo PATH] [--worktree ID]
  branchbase terminal --machine HOST (--path PATH | --session NAME | --claude ID | --pane %N)
  branchbase terminal list [--machine HOST] [--json]
  branchbase terminal send ID -- 'one line of input'

Use Ctrl+] to close a local shell or detach from SSH. Send appends Enter to
the current prompt. Use list to find the ID of an open dashboard or CLI terminal.`;

export const resolveMachine = async (api: BranchBase, name: string) => {
  const { machines } = await api.remote({ action: "list" });
  const matches = machines.filter((m) => [m.id, m.name, m.host].includes(name));
  if (matches.length !== 1) {
    throw new Error(
      "Choose a unique saved machine name, SSH host or machine ID."
    );
  }
  return matches[0];
};
const connected = async (api: BranchBase, name: string) => {
  const machine = await resolveMachine(api, name);
  const result = await api.remote({ action: "connect", id: machine.id });
  const active = result.machines.find((m) => m.id === machine.id);
  if (!active?.snapshot) {
    throw new Error("Machine disconnected");
  }
  return active;
};
const dimensions = () => ({
  cols: Math.max(2, Math.min(500, process.stdout.columns || 80)),
  rows: Math.max(2, Math.min(200, process.stdout.rows || 24)),
});
const interact = async (
  api: BranchBase,
  id: string,
  target: TerminalRequest["target"]
) => {
  const { stdin, stdout } = process;
  const controller = new AbortController();
  const { signal } = controller;
  const session = await api.terminal({ id, target, ...dimensions() }, signal);
  const { terminalId } = session;
  process.stderr.write(
    `Terminal ${terminalId} · Ctrl+] to ${id === "local" ? "close" : "detach"}\r\n`
  );
  const raw = stdin.isRaw ?? false;
  const close = () => controller.abort();
  const resize = () => {
    const { cols, rows } = dimensions();
    session.resize(cols, rows);
  };
  const input = async (text: string) => {
    const end = text.indexOf("\u001D");
    await session.write(end === -1 ? text : text.slice(0, end));
    if (end !== -1) {
      close();
    }
  };
  try {
    stdin.setRawMode(true);
    stdin.setEncoding("utf-8");
    stdin.on("data", input);
    stdin.once("end", close);
    stdout.on("resize", resize);
    process.once("SIGTERM", close);
    process.once("SIGHUP", close);
    process.once("SIGINT", close);
    while (!signal.aborted) {
      // oxlint-disable-next-line no-await-in-loop -- Preserve the order of terminal output.
      const chunk = await session.read();
      if (chunk.done) {
        break;
      }
      stdout.write(chunk.value);
    }
  } catch (error) {
    if (!signal.aborted) {
      throw error;
    }
  } finally {
    stdin.off("data", input);
    stdin.off("end", close);
    stdout.off("resize", resize);
    process.off("SIGTERM", close);
    process.off("SIGHUP", close);
    process.off("SIGINT", close);
    if (signal.aborted) {
      // A forced detach bypasses the program's terminal cleanup (tmux, vim, etc.).
      stdout.write(
        "\u001B[?1000l\u001B[?1002l\u001B[?1003l\u001B[?1006l\u001B[?2004l\u001B[?1049l\u001B[?25h\u001B[0m"
      );
    }
    stdin.setRawMode(raw);
    stdin.pause();
    close();
    await session.close();
  }
  return "";
};
const options = {
  claude: { type: "string" },
  json: { type: "boolean" },
  machine: { type: "string" },
  pane: { type: "string" },
  path: { type: "string" },
  repo: { type: "string" },
  session: { type: "string" },
  worktree: { type: "string" },
} as const;
type Options = Partial<Record<Exclude<keyof typeof options, "json">, string>>;
const remoteTarget = async (
  api: BranchBase,
  machine: RemoteView,
  values: Options
): Promise<TerminalRequest["target"]> => {
  if (values.path) {
    return { path: values.path };
  }
  if (values.session) {
    const matches = machine.snapshot?.sessions.filter(
      (s) => s.id === values.session || s.name === values.session
    );
    if (matches?.length !== 1) {
      throw new Error(
        "Choose a unique tmux session from terminal list --machine HOST"
      );
    }
    return { session: matches[0].id };
  }
  await api.remote({ action: "agents", id: machine.id });
  return values.claude
    ? { claude: values.claude }
    : { pane: values.pane ?? "" };
};

const list = async (api: BranchBase, machine?: string, json?: boolean) => {
  if (machine) {
    const { snapshot } = await connected(api, machine);
    return {
      sessions: snapshot?.sessions,
      worktrees: snapshot?.worktrees.map((t) => t.path),
    };
  }
  const { terminals = [] } = await api.remote({ action: "list" });
  if (json) {
    return terminals;
  }
  return (
    terminals
      .map((t) => [t.terminalId, t.host, terminalLabel(t)].join("\t"))
      .join("\n") || "No open terminals."
  );
};

const wantsHelp = (args: readonly string[]) =>
  args[0] === "--help" ||
  (["list", "send"].includes(args[0]) && args[1] === "--help");

export const runTerminal = async (
  args: readonly string[],
  api: BranchBase,
  cwd: string
) => {
  if (wantsHelp(args)) {
    return TERMINAL_HELP;
  }
  const listing = args[0] === "list";
  if (args[0] === "send") {
    if (args.length !== 4 || args[2] !== "--") {
      throw new Error(TERMINAL_HELP);
    }

    await api.remote({
      action: "send-line",
      line: args[3],
      terminalId: args[1],
    });
    return "Input sent.";
  }
  const { values } = parseArgs({
    allowPositionals: false,
    args: args.slice(listing ? 1 : 0),
    options,
    strict: true,
  });
  const targets = [
    values.path,
    values.session,
    values.claude,
    values.pane,
  ].filter((v) => v !== undefined);
  const local = values.repo !== undefined || values.worktree !== undefined;
  if (listing) {
    if (local || targets.length) {
      throw new Error(TERMINAL_HELP);
    }
    return list(api, values.machine, values.json);
  }
  if (
    values.json ||
    (values.machine === undefined
      ? targets.length > 0
      : !values.machine || local || targets.length !== 1 || !targets[0])
  ) {
    throw new Error(TERMINAL_HELP);
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error(
      "An interactive terminal is required. Use terminal send to submit one line."
    );
  }

  if (values.machine) {
    const machine = await connected(api, values.machine);
    return interact(api, machine.id, await remoteTarget(api, machine, values));
  }
  return interact(api, "local", {
    repoPath: path.resolve(cwd, values.repo ?? "."),
    worktreeId: values.worktree,
  });
};
