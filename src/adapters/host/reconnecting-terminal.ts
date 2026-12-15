import { setTimeout as delay } from "node:timers/promises";

import type { RemoteTerminal, RemoteTransport } from "./remote-ssh";

// SSH reserves 255 for connection errors. A normal exit must not create a
// new shell. Never queue keystrokes for delivery to a future connection.
export const reconnectingTerminal =
  (start: RemoteTransport["attach"]): RemoteTransport["attach"] =>
  (host, request, output) => {
    const abort = new AbortController();
    let current: RemoteTerminal | undefined = start(host, request, output);
    let size = { cols: request.cols, rows: request.rows };
    const supervise = async (attempt: number): Promise<unknown> => {
      let code: unknown;
      try {
        current ??= start(host, { ...request, ...size }, output);
        code = await current.exited;
      } catch {
        code = 255;
      }
      current = undefined;
      if (abort.signal.aborted || code !== 255 || attempt >= 6) {
        return code;
      }
      output(
        new TextEncoder().encode(
          `\r\n[BranchBase] SSH disconnected. Reconnecting (${attempt + 1}/6)…\r\n`
        )
      );
      try {
        await delay(Math.min(15_000, 1000 * 2 ** attempt), null, {
          signal: abort.signal,
        });
      } catch {
        return 0;
      }
      return abort.signal.aborted ? 0 : supervise(attempt + 1);
    };
    return {
      close: () => {
        if (abort.signal.aborted) {
          return;
        }
        abort.abort();
        current?.close();
      },
      exited: supervise(0),
      resize: (cols, rows) => {
        size = { cols, rows };
        current?.resize(cols, rows);
      },
      write: (text) => {
        if (!current || abort.signal.aborted) {
          throw new Error("Terminal disconnected. Input was not sent.");
        }
        current.write(text);
      },
    };
  };
