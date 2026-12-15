import { useMutation } from "@tanstack/react-query";
import { TerminalIcon } from "lucide-react";
import { useState } from "react";

import { terminalLabel } from "../../project/remote-contract";
import type { LiveTerminal } from "../../project/remote-contract";
import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "../components/ui/dialog";
import { Input } from "../components/ui/input";
import { remoteAction } from "./remote-api";

const SendLine = ({ terminal }: { terminal: LiveTerminal }) => {
  const [line, setLine] = useState("");
  const send = useMutation({
    mutationFn: () =>
      remoteAction({
        action: "send-line",
        line,
        terminalId: terminal.terminalId,
      }),
    networkMode: "always",
    onSuccess: () => setLine(""),
    retry: false,
  });
  const label = terminalLabel(terminal);
  return (
    <form
      className="grid min-w-0 gap-2 py-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (line.trim() && line.length <= 4096 && !send.isPending) {
          send.mutate();
        }
      }}
    >
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <strong className="min-w-0 flex-1 break-all">{terminal.host}</strong>
        <code className="text-muted-foreground text-xs">
          {terminal.terminalId}
        </code>
      </div>
      <div className="text-muted-foreground text-xs break-all">{label}</div>
      <div className="flex gap-2">
        <Input
          aria-label={`Input for ${terminal.terminalId}`}
          spellCheck={false}
          autoComplete="off"
          placeholder="Command or reply"
          className="font-mono"
          disabled={send.isPending}
          value={line}
          onChange={(e) => {
            setLine(e.target.value);
            send.reset();
          }}
        />
        <Button
          disabled={!line.trim() || line.length > 4096 || send.isPending}
          type="submit"
        >
          Send
        </Button>
      </div>
      {line.length > 4096 && <p role="alert">Use at most 4096 characters.</p>}
      {send.error && (
        <p className="text-destructive text-sm" role="alert">
          {send.error.message}
        </p>
      )}
      {send.isSuccess && (
        <output className="text-muted-foreground text-xs">
          Input sent. Check the terminal for output.
        </output>
      )}
    </form>
  );
};

export const OpenTerminals = ({ terminals }: { terminals: LiveTerminal[] }) => {
  const [open, setOpen] = useState(false);
  if (!terminals.length && !open) {
    return null;
  }
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <TerminalIcon />
        Open terminals · {terminals.length}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>Open terminals</DialogTitle>
          <DialogDescription>
            Send one line and Enter to the active prompt. Check what’s running
            there first. Avoid sending passwords.
          </DialogDescription>
          <div className="max-h-[60dvh] divide-y overflow-auto">
            {terminals.map((terminal) => (
              <SendLine key={terminal.terminalId} terminal={terminal} />
            ))}
            {!terminals.length && (
              <p className="text-muted-foreground text-sm">
                No open terminals.
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};
