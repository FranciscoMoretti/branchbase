import { useQueries } from "@tanstack/react-query";
import { CircleAlertIcon, TerminalIcon } from "lucide-react";
import { useState } from "react";

import type {
  ClaudeSession,
  RemoteView,
  TerminalRequest,
} from "../../project/remote-contract";
import { Button } from "../components/ui/button";
import { CopyButton } from "./primitives";
import { remoteAction } from "./remote-api";
import type { ConsoleTarget } from "./remote-terminal";

interface Props {
  machines: RemoteView[];
  busy: boolean;
  terminal: (target: ConsoleTarget) => void;
}
const labels = {
  attention: "Needs input",
  done: "Done",
  failed: "Failed",
  idle: "Idle",
  stopped: "Stopped",
  unknown: "Unknown",
  working: "Working",
};
const priority = {
  attention: 0,
  done: 5,
  failed: 1,
  idle: 3,
  stopped: 6,
  unknown: 4,
  working: 2,
};
const targetFor = (
  session: ClaudeSession
): TerminalRequest["target"] | undefined => {
  if (session.backgroundId) {
    return { claude: session.backgroundId };
  }
  if (session.pane) {
    return { pane: session.pane };
  }
  return undefined;
};
interface SessionRow {
  session: ClaudeSession;
  machine?: RemoteView;
}
const Session = ({
  session,
  machine,
  busy,
  terminal,
}: SessionRow & Pick<Props, "terminal" | "busy">) => {
  const target = targetFor(session);
  const label = session.name || session.cwd.split("/").at(-1) || "Claude Code";
  const remote = machine && target;
  const command =
    session.backgroundId && `claude attach ${session.backgroundId}`;
  const attention = priority[session.state] < 2;
  return (
    <div className="flex flex-wrap items-center gap-3 py-3 text-[13px]">
      <div className="min-w-40 flex-1 truncate">
        <div className="truncate font-medium" title={label}>
          {label}
        </div>
        <div
          className="text-muted-foreground truncate text-xs"
          title={session.cwd}
        >
          {machine?.name ?? "This Mac"} · {session.cwd}
        </div>
      </div>
      <span
        title={`Started ${new Date(session.startedAt).toLocaleString()}`}
        className={
          attention
            ? "flex items-center gap-1.5 font-medium text-amber-700 dark:text-amber-400"
            : "text-muted-foreground flex items-center gap-1.5"
        }
      >
        {attention && <CircleAlertIcon className="size-3.5" />}
        {session.state === "working" && (
          <span className="size-1.5 rounded-full bg-emerald-600" />
        )}
        {session.reason ?? labels[session.state]}
      </span>
      {machine && remote && (
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() =>
            terminal({
              host: machine.host,
              id: machine.id,
              label,
              target: remote,
            })
          }
        >
          <TerminalIcon />
          Attach
        </Button>
      )}
      {!machine && command && (
        <CopyButton value={command} label="Copy Claude attach command" />
      )}
      {!target && (
        <span className="text-muted-foreground text-xs">Original terminal</span>
      )}
    </div>
  );
};

const Listing = ({ machines, busy, terminal }: Props) => {
  const [focus, setFocus] = useState(false);
  const hosts = [undefined, ...machines.filter((m) => m.snapshot)];
  const states = useQueries({
    queries: hosts.map((machine) => ({
      gcTime: 0,
      queryFn: () => remoteAction({ action: "agents", id: machine?.id }),
      queryKey: [
        "claude-sessions",
        machine?.id ?? "local",
        machine?.host ?? "",
      ],
      refetchInterval: 6000,
      retry: false,
    })),
  });
  const sessions = states
    .flatMap((query, i) =>
      query.isError
        ? []
        : (query.data?.agents ?? []).map((session) => ({
            machine: hosts[i],
            session,
          }))
    )
    .toSorted(
      (a, b) =>
        priority[a.session.state] - priority[b.session.state] ||
        b.session.startedAt - a.session.startedAt
    );
  const attention = sessions.filter((item) => priority[item.session.state] < 2);
  const rows = focus ? attention : sessions;
  return (
    <div className="grid min-w-0 gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant={focus ? "ghost" : "secondary"}
          aria-pressed={!focus}
          onClick={() => setFocus(false)}
        >
          All sessions · {sessions.length}
        </Button>
        <Button
          size="sm"
          variant={focus ? "secondary" : "ghost"}
          aria-pressed={focus}
          onClick={() => setFocus(true)}
        >
          Needs attention · {attention.length}
        </Button>
        <span className="text-muted-foreground ml-auto text-xs">
          Updates every 6s
        </span>
      </div>
      {rows.length > 0 && (
        <div className="divide-y rounded-lg border px-4">
          {rows.map((item) => (
            <Session
              key={JSON.stringify([item.machine?.id, item.session.key])}
              {...item}
              terminal={terminal}
              busy={busy}
            />
          ))}
        </div>
      )}
      {!rows.length && (
        <output className="text-muted-foreground py-2 text-sm">
          {states.some((q) => q.isPending)
            ? "Checking Claude Code…"
            : "No matching sessions found."}
        </output>
      )}
      <div aria-live="polite" className="empty:hidden">
        {states.map(
          (q, i) =>
            q.error && (
              <p
                key={hosts[i]?.id ?? "local"}
                className="text-muted-foreground text-xs"
              >
                {hosts[i]?.name ?? "This Mac"} · {q.error.message}
              </p>
            )
        )}
      </div>
    </div>
  );
};
export const ClaudeSessions = (props: Props) => {
  const [visible, setVisible] = useState(false);
  return (
    <section className="grid min-w-0 gap-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-medium">Claude Code</h2>
          <p className="text-muted-foreground text-xs">
            Check session status on this Mac and connected machines.
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          aria-expanded={visible}
          onClick={() => setVisible(!visible)}
        >
          {visible ? "Hide sessions" : "Show sessions"}
        </Button>
      </div>
      {visible && <Listing {...props} />}
    </section>
  );
};
