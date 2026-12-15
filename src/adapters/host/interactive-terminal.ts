import type { TerminalRequest } from "../../project/remote-contract";
import type { RemoteTerminal } from "./remote-ssh";

export const openTerminal = (
  command: string[],
  request: TerminalRequest,
  output: (data: Uint8Array) => void,
  cwd?: string
): RemoteTerminal => {
  if (typeof Bun.Terminal !== "function") {
    throw new TypeError(
      "Upgrade Bun on this computer to enable interactive terminals."
    );
  }
  const child = Bun.spawn(command, {
    cwd,
    env: { ...process.env, TERM: "xterm-256color" },
    terminal: {
      cols: request.cols,
      data: (_, data) => output(data),
      rows: request.rows,
    },
  });
  const tty = child.terminal;
  if (!tty) {
    child.kill();
    throw new Error("Failed to allocate a terminal");
  }
  return {
    close: () => {
      if (child.exitCode === null) {
        child.kill("SIGHUP");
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
      if (tty.closed || tty.write(text) !== Buffer.byteLength(text)) {
        throw new Error(
          "Incomplete terminal input. Check the prompt before trying again."
        );
      }
    },
  };
};

export const openWorktreeShell = (
  cwd: string,
  request: TerminalRequest,
  output: (data: Uint8Array) => void
) => {
  // Do not source project scripts or execute a shell supplied by a repository.
  const command =
    process.platform === "darwin"
      ? ["/bin/zsh", "-f", "-i"]
      : ["/bin/bash", "--noprofile", "--norc", "-i"];
  return openTerminal(command, request, output, cwd);
};
