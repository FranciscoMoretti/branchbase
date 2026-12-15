import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";

import "@xterm/xterm/css/xterm.css";
import { useEffect, useState } from "react";

import type { TerminalRequest } from "../../project/remote-contract";
import { sdk } from "../api";
import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../components/ui/dialog";
import { CopyButton } from "./primitives";

export interface ConsoleTarget {
  id: string;
  host: string;
  label: string;
  target: TerminalRequest["target"];
}

const RemoteTerminal = ({
  selection,
  close,
}: {
  selection: ConsoleTarget;
  close: () => void;
}) => {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const local = selection.id === "local";
  const [terminalId, setTerminalId] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState("Connecting…");
  useEffect(() => {
    if (!container) {
      return;
    }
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

    const run = async () => {
      try {
        const { cols, rows } = term;
        const session = await sdk.terminal(
          { cols, id: selection.id, rows, target: selection.target },
          signal
        );
        if (signal.aborted) {
          return;
        }
        if (attempt > 0) {
          setStatus("Reconnecting…");
        }
        setTerminalId(session.terminalId);
        const resize = () => session.resize(term.cols, term.rows);
        term.onResize(resize);
        if (cols !== term.cols || rows !== term.rows) {
          resize();
        }
        term.onData((data) => {
          void session.write(data);
        });
        while (!signal.aborted) {
          // oxlint-disable-next-line no-await-in-loop -- Preserve byte order on the interactive stream.
          const chunk = await session.read();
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

      if (!signal.aborted) {
        term.options.disableStdin = true;
        controller.abort();
      }
    };
    void run();
    return () => {
      controller.abort();
      cancelAnimationFrame(frame);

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
            {status === "Connected" ? "Type here and press Enter" : status}
          </DialogDescription>
          {status === "Connected" && terminalId && (
            <span className="text-muted-foreground flex items-center gap-1 font-mono text-xs">
              {terminalId}
              <CopyButton label="Copy terminal ID" value={terminalId} />
            </span>
          )}
          {!["Connected", "Connecting…", "Reconnecting…"].includes(status) && (
            <Button
              variant="outline"
              onClick={() => {
                setStatus("Reconnecting…");
                setAttempt((n) => n + 1);
              }}
            >
              {local ? "New shell" : "Reconnect"}
            </Button>
          )}
          <Button variant="outline" onClick={close}>
            {local ? "Close shell" : "Detach"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default RemoteTerminal;
