import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRightIcon,
  GitBranchIcon,
  PlusIcon,
  RefreshCwIcon,
  TerminalIcon,
  XIcon,
  SettingsIcon,
} from "lucide-react";
import { lazy, Suspense, useState } from "react";

import { remoteSettings } from "../../project/remote-contract";
import type { RemoteSettings, RemoteView } from "../../project/remote-contract";
import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogHeader,
  DialogDescription,
  DialogFooter,
} from "../components/ui/dialog";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { MachineDashboard } from "./machine-dashboard";
import { OpenTerminals } from "./open-terminals";
import { Blank, PageHeading, CopyButton } from "./primitives";
import { remoteAction } from "./remote-api";
import type { ConsoleTarget } from "./remote-terminal";

const Console = lazy(() => import("./remote-terminal"));
const key = ["remote-machines"];
const MachineForm = ({
  machine,
  onSave,
  onRemove,
  pending,
  error,
  close,
}: {
  machine?: RemoteView;
  onSave: (settings: RemoteSettings) => void;
  onRemove: () => void;
  pending: boolean;
  error?: string;
  close: () => void;
}) => {
  const [name, setName] = useState(machine?.name ?? "");
  const [host, setHost] = useState(machine?.host ?? "");
  const [paths, setPaths] = useState(machine?.repositories.join("\n") ?? "");
  const [issue, setIssue] = useState("");
  const [remove, setRemove] = useState(false);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) {
          close();
        }
      }}
    >
      <DialogContent showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle>{machine ? "Edit machine" : "Add machine"}</DialogTitle>
          <DialogDescription>
            Use a trusted host you can already reach with SSH. BranchBase uses
            your local keys and SSH config.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            const value = remoteSettings.safeParse({
              host,
              name,
              repositories: paths
                .split("\n")
                .map((p) => p.trim())
                .filter(Boolean),
            });
            if (!value.success) {
              setIssue(value.error.issues[0].message);
              return;
            }
            setIssue("");
            onSave(value.data);
          }}
        >
          <label htmlFor="remote-name" className="grid gap-1.5">
            Name
            <Input
              id="remote-name"
              value={name}
              required
              maxLength={64}
              placeholder="Cloud PC"
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label htmlFor="remote-host" className="grid gap-1.5">
            SSH host
            <Input
              id="remote-host"
              value={host}
              required
              spellCheck={false}
              autoComplete="off"
              placeholder="user@hostname or SSH alias"
              onChange={(e) => setHost(e.target.value)}
            />
          </label>
          <label htmlFor="remote-paths" className="grid gap-1.5">
            Repository paths (optional)
            <Textarea
              id="remote-paths"
              value={paths}
              onChange={(e) => setPaths(e.target.value)}
              spellCheck={false}
              placeholder="/home/alex/code/atlas"
            />
            <span className="text-muted-foreground text-xs">
              One absolute path per line on the remote machine.
            </span>
          </label>
          {machine && (
            <p className="text-muted-foreground text-xs">
              Saving detaches open terminals and closes this machine’s previews.
            </p>
          )}
          {(issue || error) && (
            <p className="text-destructive break-words" role="alert">
              {issue || error}
            </p>
          )}
          <DialogFooter>
            {machine && (
              <Button
                className="text-destructive mr-auto"
                type="button"
                variant="ghost"
                disabled={pending}
                onClick={() => {
                  if (remove) {
                    onRemove();
                  } else {
                    setRemove(true);
                  }
                }}
              >
                {remove ? "Confirm removal" : "Remove"}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={close}
            >
              Cancel
            </Button>
            <Button disabled={pending} type="submit">
              {pending ? "Checking…" : "Save and connect"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

const PreviewForm = ({
  machine,
  onOpen,
  pending,
}: {
  machine: RemoteView;
  onOpen: (port: number) => void;
  pending: boolean;
}) => {
  const [port, setPort] = useState("");
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        onOpen(Number(port));
      }}
    >
      <Input
        className="w-28"
        type="number"
        min={1024}
        max={65_535}
        required
        aria-label={`Remote port on ${machine.name}`}
        value={port}
        placeholder="Port"
        onChange={(e) => setPort(e.target.value)}
      />
      <Button disabled={pending} variant="outline" type="submit">
        <ArrowUpRightIcon />
        Open preview
      </Button>
    </form>
  );
};
const row = "flex flex-wrap items-center gap-3 border-b py-3 last:border-0";
const detail = "min-w-36 flex-1 truncate";
const subtle = "text-muted-foreground truncate text-xs";
const section = "mb-2 text-sm font-medium";
const panel = "rounded-lg border px-4";
const Sessions = ({
  busy,
  snapshot,
  selected,
  onAttach,
}: {
  snapshot: NonNullable<RemoteView["snapshot"]>;
  selected: RemoteView;
  busy: boolean;
  onAttach: (value: ConsoleTarget) => void;
}) => {
  if (!snapshot.tmux) {
    return (
      <p className={subtle}>
        Install tmux on the remote machine, then refresh.
      </p>
    );
  }
  return snapshot.sessions.length === 0 ? (
    <p className="text-muted-foreground">
      Open a worktree terminal or run <code>tmux new -s code</code> on the
      machine, then refresh. Run <code>claude</code> inside the session to keep
      it available.
    </p>
  ) : (
    <div className={panel}>
      {snapshot.sessions.map((item) => (
        <div key={item.id} className={row}>
          <TerminalIcon className="text-muted-foreground size-4" />
          <div className={detail}>
            <div className="truncate font-medium">
              {item.name.startsWith("bb-")
                ? (snapshot.worktrees.find((tree) => tree.path === item.path)
                    ?.branch ?? item.name)
                : item.name}{" "}
              <span className="text-muted-foreground font-normal">
                · {item.command}
              </span>
            </div>
            <div className={subtle} title={item.path}>
              {item.path}
            </div>
          </div>
          <Button
            disabled={busy}
            variant="outline"
            onClick={() =>
              onAttach({
                host: selected.host,
                id: selected.id,
                label: item.name,
                target: { session: item.id },
              })
            }
          >
            Attach
          </Button>
        </div>
      ))}
    </div>
  );
};
const ConnectedMachine = ({
  selected,
  snapshot,
  busy,
  edit,
  open,
  setCurrent,
  stop,
}: {
  selected: RemoteView;
  snapshot: NonNullable<RemoteView["snapshot"]>;
  busy: boolean;
  edit: () => void;
  open: (port: number) => void;
  setCurrent: (value: ConsoleTarget) => void;
  stop: (port: number) => void;
}) => (
  <>
    <section>
      <h2 className={section}>Worktrees</h2>
      {snapshot.worktrees.length === 0 ? (
        <Button variant="outline" onClick={() => edit()}>
          Add repository paths
        </Button>
      ) : (
        <div className={panel}>
          {snapshot.worktrees.map((tree) => (
            <div key={tree.path} className={row}>
              <GitBranchIcon className="text-muted-foreground size-4" />
              <div className={detail}>
                <div className="truncate font-medium">{tree.branch}</div>
                <div title={tree.path} className={subtle}>
                  {tree.path}
                </div>
              </div>
              {tree.ports.map((port) => (
                <Button
                  key={port}
                  disabled={busy}
                  variant="ghost"
                  onClick={() => open(port)}
                >
                  :{port}
                  <ArrowUpRightIcon />
                </Button>
              ))}
              {snapshot.tmux && (
                <Button
                  disabled={busy}
                  variant="outline"
                  onClick={() =>
                    setCurrent({
                      host: selected.host,
                      id: selected.id,
                      label: tree.branch,
                      target: { path: tree.path },
                    })
                  }
                >
                  <TerminalIcon />
                  Terminal
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
    <section>
      <h2 className={section}>Terminal sessions</h2>
      <Sessions
        busy={busy}
        snapshot={snapshot}
        selected={selected}
        onAttach={setCurrent}
      />
    </section>
    <section>
      <h2 className={section}>Private previews</h2>
      <p className="text-muted-foreground mb-3">
        {snapshot.discovery
          ? "Open a remote web app by port."
          : "Install lsof to detect ports or enter one here."}{" "}
        Disconnecting closes this machine’s previews.
      </p>
      <PreviewForm
        key={selected.id}
        machine={selected}
        onOpen={open}
        pending={busy}
      />
      {selected.previews.map((item) => (
        <div key={item.port} className={row}>
          <span>
            {item.reconnecting ? "Reconnecting…" : `Port ${item.port}`}
          </span>
          <a
            href={item.url}
            target="_blank"
            rel="noreferrer"
            className="text-blue-600 hover:underline dark:text-blue-400"
          >
            {item.url}
          </a>
          <CopyButton value={item.url} label="Copy preview URL" />
          <Button
            className="ml-auto"
            variant="ghost"
            aria-label={`Close preview ${item.port}`}
            onClick={() => stop(item.port)}
          >
            <XIcon />
          </Button>
        </div>
      ))}
    </section>
  </>
);
const useMachines = () => {
  const client = useQueryClient();
  const [id, setId] = useState("");
  const [form, setForm] = useState<"add" | "edit" | null>(null);
  const [current, setCurrent] = useState<ConsoleTarget | null>(null);
  const query = useQuery({
    queryFn: () => remoteAction({ action: "list" }),
    queryKey: key,
    refetchInterval: 10_000,
    retry: false,
  });
  const machines = query.data?.machines ?? [];
  const selected = machines.find((item) => item.id === id);
  const snapshot = selected?.snapshot;
  const action = useMutation({
    mutationFn: remoteAction,
    onSuccess: async (result, variables) => {
      await client.cancelQueries({ queryKey: key });
      client.setQueryData(key, result);
      if (variables.action === "remove") {
        setId("");
      }
      if (variables.action === "save" && result.selected) {
        setId(result.selected);
      }
      setForm(null);
    },
  });
  const busy = action.isPending;
  const connectLabel = busy ? "Connecting…" : "Connect";
  const open = (port: number, machineId = id) => {
    const popup = window.open("about:blank", "_blank");
    if (popup) {
      popup.opener = null;
    }
    action.mutate(
      { action: "preview", id: machineId, port },
      {
        onError: () => popup?.close(),
        onSuccess: (result) => {
          if (popup && result.url) {
            popup.location.replace(result.url);
          }
        },
      }
    );
  };
  const startForm = (type: "add" | "edit") => {
    action.reset();
    setForm(type);
  };
  return {
    action,
    busy,
    connectLabel,
    current,
    form,
    machines,
    open,
    query,
    selected,
    setCurrent,
    setForm,
    setId,
    snapshot,
    startForm,
    terminals: query.data?.terminals ?? [],
  };
};
const connectionText = (machine: RemoteView) =>
  machine.reconnecting
    ? `${machine.host} · Reconnecting · Showing last known state`
    : machine.host;
const MachinesPage = () => {
  const {
    action,
    busy,
    connectLabel,
    current,
    form,
    machines,
    terminals,
    open,
    query,
    selected,
    setCurrent,
    setForm,
    setId,
    snapshot,
    startForm,
  } = useMachines();
  const dialog = form && (
    <MachineForm
      machine={form === "edit" ? selected : undefined}
      pending={busy}
      error={action.error?.message}
      close={() => {
        action.reset();
        setForm(null);
      }}
      onSave={(settings) =>
        action.mutate({
          action: "save",
          id: form === "edit" ? selected?.id : undefined,
          settings,
        })
      }
      onRemove={() =>
        selected && action.mutate({ action: "remove", id: selected.id })
      }
    />
  );
  return (
    <>
      <PageHeading
        title="Machines"
        description="Worktrees on this Mac and your connected SSH hosts."
      >
        <OpenTerminals terminals={terminals} />
        <Button onClick={() => startForm("add")} disabled={busy}>
          <PlusIcon />
          Add machine
        </Button>
      </PageHeading>
      {query.error && (
        <p role="alert" className="text-destructive">
          {query.error.message}
        </p>
      )}
      {query.isPending && <output className={subtle}>Loading machines…</output>}
      {!selected && (
        <>
          <MachineDashboard
            busy={busy}
            machines={machines}
            choose={(id) => {
              setId(id);
              action.reset();
            }}
            connect={(id) => action.mutate({ action: "connect", id })}
            open={open}
            terminal={setCurrent}
          />
          {!form && action.error && (
            <p role="alert" className="text-destructive">
              {action.error.message}
            </p>
          )}
        </>
      )}
      {selected && (
        <div className="mt-5 grid min-w-0 gap-7 text-[13px]">
          <Button
            className="justify-self-start"
            variant="ghost"
            onClick={() => {
              setId("");
              action.reset();
            }}
            disabled={busy}
          >
            ← All machines
          </Button>
          <div className="flex flex-wrap items-center gap-2 border-b pb-4">
            <div className={detail}>
              <h2 className="truncate text-base font-semibold">
                {selected.name}
              </h2>
              <div className={subtle}>{connectionText(selected)}</div>
            </div>
            {snapshot && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Refresh machine"
                disabled={busy}
                onClick={() =>
                  action.mutate({ action: "connect", id: selected.id })
                }
              >
                <RefreshCwIcon className={busy ? "animate-spin" : ""} />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Edit machine"
              disabled={busy}
              onClick={() => startForm("edit")}
            >
              <SettingsIcon />
            </Button>
            <Button
              variant={snapshot ? "outline" : "default"}
              disabled={busy}
              onClick={() =>
                action.mutate({
                  action: snapshot ? "disconnect" : "connect",
                  id: selected.id,
                })
              }
            >
              {snapshot ? "Disconnect" : connectLabel}
            </Button>
          </div>
          {!form && action.error && (
            <p role="alert" className="text-destructive break-words">
              {action.error.message}
            </p>
          )}
          {!snapshot && (
            <Blank
              title="Disconnected"
              description="Connect to see this machine’s worktrees and tmux sessions."
            />
          )}
          {snapshot && (
            <ConnectedMachine
              busy={busy}
              selected={selected}
              snapshot={snapshot}
              edit={() => startForm("edit")}
              open={open}
              setCurrent={setCurrent}
              stop={(port) =>
                action.mutate({ action: "stop-preview", id: selected.id, port })
              }
            />
          )}
        </div>
      )}
      {dialog}
      {current && (
        <Suspense fallback={<p>Opening terminal…</p>}>
          <Console
            selection={current}
            close={() => {
              setCurrent(null);
              action.mutate({ action: "connect", id: current.id });
            }}
          />
        </Suspense>
      )}
    </>
  );
};

export default MachinesPage;
