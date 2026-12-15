import {
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import {
  ArrowUpRightIcon,
  ArrowUpDownIcon,
  GitBranchIcon,
  MonitorIcon,
  ServerIcon,
  TerminalIcon,
} from "lucide-react";
import { useState } from "react";

import type { RemoteView } from "../../project/remote-contract";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../components/ui/table";
import { ClaudeSessions } from "./claude-sessions";
import { useProjects } from "./data";
import { machineInventory } from "./machine-inventory";
import type { MachineRow } from "./machine-inventory";
import type { ConsoleTarget } from "./remote-terminal";
import { WorktreeTerminal } from "./worktree-terminal";

const direction = (sort: false | "asc" | "desc") => {
  if (!sort) {
    return "none";
  }
  return sort === "asc" ? "ascending" : "descending";
};
const columns = ["branch", "repo", "machine"].map((key, i) => ({
  accessorKey: key,
  header: ["Branch", "Repository", "Machine"][i],
}));
interface Props {
  machines: RemoteView[];
  busy: boolean;
  choose: (id: string) => void;
  connect: (id: string) => void;
  open: (port: number, id: string) => void;
  terminal: (target: ConsoleTarget) => void;
}

const Actions = ({
  tree,
  busy,
  terminal,
  open,
}: Pick<Props, "busy" | "terminal" | "open"> & { tree: MachineRow }) => {
  const { remote, local } = tree;
  return (
    <div className="flex items-center justify-end gap-1">
      {tree.links.map(({ port, label, url }) =>
        url ? (
          <Button
            key={port}
            size="sm"
            variant="link"
            nativeButton={false}
            render={
              <a
                aria-label={`Open ${tree.branch} on ${port}`}
                href={url}
                target="_blank"
                rel="noreferrer"
              />
            }
          >
            {label}
            <ArrowUpRightIcon />
          </Button>
        ) : (
          <Button
            key={port}
            size="sm"
            variant="link"
            disabled={busy}
            onClick={() => remote && open(port, remote.id)}
          >
            {label}
            <ArrowUpRightIcon />
          </Button>
        )
      )}
      {local && (
        <Button
          size="sm"
          variant="outline"
          nativeButton={false}
          render={<a aria-label={`Inspect ${tree.branch}`} href={local} />}
        >
          Inspect
        </Button>
      )}
      {tree.localTarget && (
        <WorktreeTerminal {...tree.localTarget} branch={tree.branch} />
      )}
      {remote?.snapshot?.tmux && (
        <Button
          disabled={busy}
          size="sm"
          variant="outline"
          onClick={() =>
            terminal({
              host: remote.host,
              id: remote.id,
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
  );
};

export const MachineDashboard = (props: Props) => {
  const { machines, choose, busy, connect } = props;
  const projects = useProjects();
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState("all");
  const data = machineInventory(
    projects.data ?? [],
    scope === "all" ? machines : [],
    search
  );
  // oxlint-disable-next-line react/incompatible-library -- Read the current TanStack v8 table instance on every render.
  const table = useReactTable({
    autoResetAll: false,
    columns,
    data,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (tree) => tree.id,
    getSortedRowModel: getSortedRowModel(),
  });
  const terms = search.toLowerCase().trim().split(/\s+/u);
  const offline = machines.filter(
    (m) =>
      !m.snapshot &&
      terms.every((term) =>
        [m.name, m.host, ...m.repositories]
          .join(" ")
          .toLowerCase()
          .includes(term)
      )
  );
  return (
    <div className="mt-5 grid min-w-0 gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant={scope === "all" ? "secondary" : "ghost"}
          aria-pressed={scope === "all"}
          onClick={() => setScope("all")}
        >
          All machines
        </Button>
        <Button
          variant={scope === "local" ? "secondary" : "ghost"}
          aria-pressed={scope === "local"}
          onClick={() => setScope("local")}
        >
          <MonitorIcon />
          This Mac
        </Button>
        {machines.map((m) => (
          <Button
            key={m.id}
            disabled={busy}
            variant="ghost"
            onClick={() => choose(m.id)}
          >
            <ServerIcon />
            {m.name}
            <span className="text-muted-foreground text-xs">
              {m.reconnecting ? "Reconnecting" : ""}
            </span>
          </Button>
        ))}
      </div>
      {scope === "all" && offline.length > 0 && (
        <div className="divide-y rounded-lg border px-4">
          {offline.map((m) => (
            <div className="flex items-center gap-2 py-2 text-sm" key={m.id}>
              <Button
                disabled={busy}
                variant="link"
                onClick={() => choose(m.id)}
                className="truncate font-medium hover:underline"
              >
                {m.name}
              </Button>
              <span className="text-muted-foreground text-xs">
                Disconnected
              </span>
              <Button
                className="ml-auto"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => connect(m.id)}
              >
                Connect
              </Button>
            </div>
          ))}
        </div>
      )}
      <ClaudeSessions
        machines={scope === "all" ? machines : []}
        busy={busy}
        terminal={props.terminal}
      />
      {projects.error && (
        <p role="alert">
          Local inventory unavailable. {projects.error.message}
        </p>
      )}
      <Input
        value={search}
        type="search"
        aria-label="Search all worktrees"
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search branches, repositories, machines or ports…"
      />
      <div className="min-w-0 overflow-hidden rounded-lg border">
        <Table aria-label="Worktrees across machines" className="text-[13px]">
          <TableHeader>
            <TableRow>
              {table.getFlatHeaders().map(({ column }) => (
                <TableHead
                  key={column.id}
                  aria-sort={direction(column.getIsSorted())}
                >
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={column.getToggleSortingHandler()}
                  >
                    {String(column.columnDef.header)}
                    <ArrowUpDownIcon className="size-3" />
                  </Button>
                </TableHead>
              ))}
              <TableHead className="pr-4 text-right">Open</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.map(({ original: tree }) => (
              <TableRow key={tree.id}>
                <TableCell
                  className="max-w-64 py-3 pl-4 font-medium"
                  title={tree.path}
                >
                  <span className="flex items-center gap-2">
                    <GitBranchIcon className="text-muted-foreground size-4 shrink-0" />
                    <span className="truncate">{tree.branch}</span>
                  </span>
                </TableCell>
                <TableCell className="max-w-48 truncate pl-4">
                  {tree.repo}
                </TableCell>
                <TableCell className="pl-4">
                  {tree.remote ? (
                    <Button
                      variant="link"
                      className="px-0"
                      disabled={busy}

                      onClick={() => choose(tree.remote?.id ?? "")}
                    >
                      {tree.machine}
                    </Button>
                  ) : (
                    tree.machine
                  )}
                </TableCell>
                <TableCell className="pr-3">
                  <Actions tree={tree} {...props} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {data.length === 0 && (
          <div className="text-muted-foreground p-8 text-center text-sm">
            {projects.isPending && "Loading worktrees…"}
            {!projects.isPending && search && "No matching worktrees."}
            {!projects.isPending && !search && (
              <>
                Add a{" "}
                <a href="/?" className="underline">
                  local repository
                </a>{" "}
                or connect a machine with a repository path.
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
