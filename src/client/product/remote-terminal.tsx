import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";

import "@xterm/xterm/css/xterm.css";
import { useEffect, useState } from "react";

import type { TerminalRequest } from "../../project/remote-contract";
import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../components/ui/dialog";
import { remoteCall } from "./remote-api";

export interface ConsoleTarget {
  id: string;
  host: string;
  label: string;
  target: TerminalRequest["target"];
}

const detach = async (channel: string) => {
  try {
    await remoteCall({ action: "detach", channel });
  } catch {
    /* The remote process may already have exited. */
  }
};

const RemoteTerminal = ({
  selection,
  close,
}: {
  selection: ConsoleTarget;
  close: () => void;
}) => {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState("Connecting…");
  useEffect(() => {
    if (!container) {
      return;
    }
    const channel = Array.from(
      crypto.getRandomValues(new Uint8Array(16)),
      (n) => n.toString(16).padStart(2, "0")
    ).join("");
    const controller = new AbortController();
    const { signal } = controller;
    const term = new Terminal({
      cursorBlink: true,
      disableStdin: true,
      fontFamily: "Menlo, monospace",
      fontSize: 13,
      scrollback: 3000,
      theme: { background: "#151519" },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(container);
    const fitSize = () => {
      const size = fit.proposeDimensions();
      if (size) {
        term.resize(
          Math.min(500, Math.max(2, size.cols)),
          Math.min(200, Math.max(2, size.rows))
        );
      }
    };
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fitSize);
    });
    observer.observe(container);
    fitSize();

    let attached = false;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    const run = async () => {
      let queue = Promise.resolve();
      const send = (
        body:
          | { action: "heartbeat" }
          | { action: "input"; data: string }
          | { action: "resize"; cols: number; rows: number }
      ) => {
        const previous = queue;
        queue = (async () => {
          try {
            await previous;
            if (!signal.aborted) {
              const response = await remoteCall({ ...body, channel }, signal);
              await response.text();
            }
          } catch {
            if (!signal.aborted) {
              setStatus("Connection lost");
              controller.abort();
            }
          }
        })();
      };
      try {
        const { cols, rows } = term;
        const response = await remoteCall(
          {
            action: "attach",
            channel,
            cols,
            id: selection.id,
            rows,
            target: selection.target,
          },
          signal
        );
        if (!response.body || signal.aborted) {
          return;
        }
        if (attempt > 0) {
          setStatus("Reconnecting…");
        }
        attached = true;
        heartbeat = setInterval(() => send({ action: "heartbeat" }), 45_000);
        const reader = response.body.getReader();
        const resize = () =>
          send({ action: "resize", cols: term.cols, rows: term.rows });
        term.onResize(resize);
        if (cols !== term.cols || rows !== term.rows) {
          resize();
        }
        term.onData((data) => {
          const chars = [...data];
          for (let i = 0; i < chars.length; i += 4096) {
            send({ action: "input", data: chars.slice(i, i + 4096).join("") });
          }
        });
        while (!signal.aborted) {
          // oxlint-disable-next-line no-await-in-loop -- Preserve byte order on the interactive stream.
          const chunk = await reader.read();
          if (chunk.done) {
            break;
          }
          if (term.options.disableStdin) {
            term.options.disableStdin = false;
            setStatus("Connected");
            term.focus();
          }
          term.write(chunk.value);
        }
        if (!signal.aborted) {
          setStatus("Disconnected");
        }
      } catch (error) {
        if (!signal.aborted) {
          setStatus(error instanceof Error ? error.message : "Connection lost");
        }
      }
      clearInterval(heartbeat);
      if (!signal.aborted) {
        term.options.disableStdin = true;
        controller.abort();
      }
    };
    void run();
    return () => {
      if (attached && !signal.aborted) {
        void detach(channel);
      }
      controller.abort();
      cancelAnimationFrame(frame);
      clearInterval(heartbeat);
      observer.disconnect();
      term.dispose();
    };
  }, [selection, attempt, container]);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          close();
        }
      }}
    >
      <DialogContent
        className="w-[min(1100px,95vw)] gap-3 p-4 sm:max-w-none sm:p-4"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
          }
        }}
      >
        <DialogTitle className="truncate pr-9">
          {selection.label} · {selection.host}
        </DialogTitle>
        <div className="min-w-0 overflow-hidden rounded-md bg-[#151519] p-3">
          <div className="h-[min(65dvh,720px)]" ref={setContainer} />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <DialogDescription aria-live="polite" className="mr-auto">
            {status}
          </DialogDescription>
          {!["Connected", "Connecting…", "Reconnecting…"].includes(status) && (
            <Button
              variant="outline"
              onClick={() => {
                setStatus("Reconnecting…");
                setAttempt((n) => n + 1);
              }}
            >
              Reconnect
            </Button>
          )}
          <Button variant="outline" onClick={close}>
            Detach
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default RemoteTerminal;
