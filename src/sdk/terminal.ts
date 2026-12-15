import type {
  RemoteRequest,
  TerminalRequest,
} from "../project/remote-contract";
import { responseJson } from "./http";

export type TerminalOptions = Omit<TerminalRequest, "channel" | "action">;
type Control = Extract<RemoteRequest, { channel: string }>;
type Send = (request: Control, signal: AbortSignal) => Promise<Response>;

// One ordered queue per attachment. A failed write is never replayed on another connection.
export const openTerminal = async (
  send: Send,
  options: TerminalOptions,
  signal?: AbortSignal
) => {
  const channel = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, "0")
  ).join("");
  const controller = new AbortController();
  const active = signal
    ? AbortSignal.any([signal, controller.signal])
    : controller.signal;
  const response = await send(
    { ...options, action: "attach", channel },
    active
  );
  const terminalId = response.headers.get("x-branchbase-terminal");
  if (
    !response.body ||
    !terminalId ||
    !response.headers
      .get("content-type")
      ?.startsWith("application/octet-stream")
  ) {
    controller.abort();
    throw new Error("Invalid terminal response");
  }
  const reader = response.body.getReader();
  let queue = Promise.resolve();
  let failure: unknown;
  let closing: Promise<void> | undefined;
  const detach = async () => {
    try {
      const reply = await send(
        { action: "detach", channel },
        AbortSignal.timeout(2000)
      );
      await reply.body?.cancel();
    } catch {
      // Closing the original response independently releases the PTY.
    }
  };
  const close = () => {
    if (!closing) {
      controller.abort();
      closing = detach();
    }
    return closing;
  };
  const enqueue = (request: Control) => {
    const previous = queue;
    queue = (async () => {
      try {
        await previous;
        if (active.aborted) {
          return;
        }
        const reply = await send(request, active);
        await responseJson(reply);
      } catch (error) {
        if (!active.aborted) {
          failure = error;
          void close();
        }
      }
    })();
  };
  const timer = setInterval(
    () => enqueue({ action: "heartbeat", channel }),
    45_000
  );
  controller.signal.addEventListener("abort", () => clearInterval(timer), {
    once: true,
  });
  signal?.addEventListener(
    "abort",
    () => {
      void close();
    },
    { once: true, signal: controller.signal }
  );
  if (active.aborted) {
    void close();
  }
  return {
    close,
    async read() {
      try {
        const chunk = await reader.read();
        if (chunk.done) {
          void close();
        }
        if (failure) {
          throw failure;
        }
        return chunk;
      } catch (error) {
        void close();
        throw failure ?? error;
      }
    },
    resize(cols: number, rows: number) {
      enqueue({ action: "resize", channel, cols, rows });
    },
    terminalId,
    write(text: string) {
      const chars = [...text];
      for (let i = 0; i < chars.length; i += 4096) {
        enqueue({
          action: "input",
          channel,
          data: chars.slice(i, i + 4096).join(""),
        });
      }
      return queue;
    },
  };
};
export type TerminalSession = Awaited<ReturnType<typeof openTerminal>>;
