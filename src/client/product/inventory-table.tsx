import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import type {
  ColumnDef,
  SortingState,
  Table as TableInstance,
  VisibilityState,
} from "@tanstack/react-table";
import {
  ArrowDownIcon,
  ArrowUpDownIcon,
  ArrowUpIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  SlidersHorizontalIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";

import type { LastActivity } from "../../project/catalog-contract";
import type { DiskUsage } from "../../project/disk-usage-contract";
import { Button } from "../components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "../components/ui/tooltip";
import { useLastActivity } from "./data";
import { diskSummary } from "./inventory-metrics";
import { useRepositoryDisk } from "./repository-disk";
import { formatBytes } from "./resource-format";

export interface InventoryItem {
  id: string;
  name: string;
  path: string;
  status: string;
  statusCell: ReactNode;
  actions: ReactNode;
  disk?: DiskUsage;
  diskWorktrees?: string[];
  usage?: { cpuPercent: number; memoryBytes: number } | null;
  tasks?: number;
  details?: ReactNode;
  notice?: ReactNode;
  repository?: ReactNode;
  links?: ReactNode;
  worktrees?: number;
  treeLink?: ReactNode;
  started?: string;
}

type Item = InventoryItem & {
  activity?: LastActivity;
  activityPending?: boolean;
  activityError?: boolean;
};
type Column = ColumnDef<Item> & { id: string; header: string };

const dateLabel = (time?: number) => {
  if (time === undefined) {
    return "—";
  }
  const date = new Date(time);
  return (
    <time dateTime={date.toISOString()} title={date.toLocaleString()}>
      {date.toLocaleString(undefined, {
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        month: "short",
      })}
    </time>
  );
};

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
const ago = (at: number) => {
  const seconds = (at - Date.now()) / 1000;
  const units = [
    ["day", 86_400],
    ["hour", 3600],
    ["minute", 60],
  ] as const;
  for (const [unit, scale] of units) {
    if (Math.abs(seconds) >= scale) {
      return relative.format(Math.trunc(seconds / scale), unit);
    }
  }
  return relative.format(0, "second");
};

const ActivityCell = ({ item }: { item: Item }) => {
  const entry = item.activity;
  if (!entry) {
    if (item.activityError) {
      return <span title="Could not load activity">Unavailable</span>;
    }
    return item.activityPending ? (
      <span className="product-muted" aria-label="Checking activity">
        …
      </span>
    ) : (
      <span title="No activity found">—</span>
    );
  }
  const date = new Date(entry.at);
  const when = date.toLocaleString();
  const description = [entry.message, ago(date.getTime())].join(" · ");
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto cursor-help px-0 font-normal text-inherit focus-visible:underline"
            aria-label={[description, entry.worktreeName, when]
              .filter(Boolean)
              .join(" · ")}
          />
        }
      >
        <time dateTime={entry.at}>
          {date.toLocaleString(undefined, {
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            month: "short",
          })}
        </time>
      </TooltipTrigger>
      <TooltipContent className="flex-col items-start gap-1 p-2.5">
        <span className="font-medium [overflow-wrap:anywhere]">
          {description}
        </span>
        <span className="[overflow-wrap:anywhere] opacity-80">
          {[entry.worktreeName, when].filter(Boolean).join(" · ")}
        </span>
      </TooltipContent>
    </Tooltip>
  );
};

const nameColumn: Column = {
  accessorKey: "name",
  cell: ({ row }) => {
    const open = row.getIsExpanded();
    return (
      row.original.repository ?? (
        <Button
          className="product-branch-button"
          aria-expanded={open}
          aria-label={`${open ? "Collapse" : "Expand"} ${row.original.name}`}
          onClick={row.getToggleExpandedHandler()}
          variant="ghost"
        >
          {open ? <ChevronDownIcon /> : <ChevronRightIcon />}
          <span className="worktree-name">{row.original.name}</span>
        </Button>
      )
    );
  },
  enableHiding: false,
  header: "Branch",
  id: "name",
  sortDescFirst: false,
};

const statusColumn: Column = {
  accessorKey: "status",
  cell: ({ row }) => row.original.statusCell,
  header: "Status",
  id: "status",
  sortDescFirst: false,
};
const diskColumn: Column = {
  accessorFn: (item) => item.disk?.bytes ?? undefined,
  cell: ({ row }) => {
    const usage = row.original.disk;
    if (typeof usage?.bytes !== "number") {
      return (
        <span title={usage?.error ?? "No measurement available"}>
          {usage?.state === "pending" ? "Measuring…" : "—"}
        </span>
      );
    }
    return (
      <span
        title={
          usage.error ??
          (usage.measuredAt
            ? new Date(usage.measuredAt).toLocaleString()
            : undefined)
        }
      >
        {formatBytes(usage.bytes)}
        {usage.state === "pending" && " · updating"}
        {usage.state === "unavailable" && " · incomplete"}
      </span>
    );
  },
  header: "Disk usage",
  id: "disk",
  sortDescFirst: true,
};
const optionalMetrics: Column[] = [
  {
    accessorFn: (item) => item.usage?.cpuPercent,
    cell: ({ row }) =>
      row.original.usage ? `${row.original.usage.cpuPercent.toFixed(1)}%` : "—",
    header: "CPU",
    id: "cpu",
    sortDescFirst: true,
  },
  {
    accessorFn: (item) => item.usage?.memoryBytes,
    cell: ({ row }) =>
      row.original.usage ? formatBytes(row.original.usage.memoryBytes) : "—",
    header: "Memory",
    id: "memory",
    sortDescFirst: true,
  },
  {
    accessorFn: (item) =>
      item.activity ? Date.parse(item.activity.at) : undefined,
    cell: ({ row }) => <ActivityCell item={row.original} />,
    header: "Last activity",
    id: "activity",
    sortDescFirst: true,
  },
  {
    accessorKey: "path",
    cell: ({ row }) => (
      <span title={row.original.path}>{row.original.path}</span>
    ),
    header: "Path",
    id: "path",
    sortDescFirst: false,
  },
  {
    cell: ({ row }) => row.original.actions,
    enableHiding: false,
    header: "Actions",
    id: "actions",
  },
];
const worktreeColumns: Column[] = [
  nameColumn,
  statusColumn,
  diskColumn,
  {
    accessorKey: "tasks",
    cell: ({ row }) => row.original.tasks ?? "—",
    header: "Tasks",
    id: "tasks",
    sortDescFirst: true,
  },
  ...optionalMetrics,
];
const repositoryColumns: Column[] = [
  { ...nameColumn, header: "Repository" },
  statusColumn,
  {
    accessorKey: "worktrees",
    cell: ({ row }) => row.original.treeLink,
    header: "Worktrees",
    id: "worktrees",
    sortDescFirst: true,
  },
  diskColumn,
  { cell: ({ row }) => row.original.links, header: "Quick links", id: "links" },
  {
    accessorFn: (item) => (item.started ? Date.parse(item.started) : undefined),
    cell: ({ row }) =>
      dateLabel(
        row.original.started ? Date.parse(row.original.started) : undefined
      ),
    header: "Last started",
    id: "started",
    sortDescFirst: true,
  },
  ...optionalMetrics,
];

const defaults: VisibilityState = {
  activity: false,
  cpu: false,
  memory: false,
  path: false,
  started: false,
  tasks: false,
};

const repositoryDefaults: VisibilityState = { ...defaults, disk: false };
const readVisibility = (
  key: string,
  columns: Column[],
  initial: VisibilityState
) => {
  const result = { ...initial };
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) ?? "null");
    for (const column of columns) {
      if (
        column.enableHiding !== false &&
        typeof saved?.[column.id] === "boolean"
      ) {
        result[column.id] = saved[column.id];
      }
    }
  } catch {
    // The table also works when browser storage is disabled.
  }
  return result;
};

const SortMenu = ({ table }: { table: TableInstance<Item> }) => {
  const [sort] = table.getState().sorting;
  const directionIcon = sort?.desc ? ArrowDownIcon : ArrowUpIcon;
  const Icon = sort ? directionIcon : ArrowUpDownIcon;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            aria-label="Sort by"
            title="Sort by"
            className="inventory-sort"
            variant={sort ? "secondary" : "outline"}
            size="icon-sm"
          />
        }
      >
        <Icon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Sort by</DropdownMenuLabel>
          {table
            .getAllLeafColumns()
            .filter((column) => column.getCanSort())
            .map((column) => (
              <DropdownMenuItem
                key={column.id}
                onClick={() => {
                  column.toggleVisibility(true);
                  column.toggleSorting();
                }}
              >
                {column.columnDef.header as string}
                {column.getIsSorted() === "desc" && <ArrowDownIcon />}
                {column.getIsSorted() === "asc" && <ArrowUpIcon />}
              </DropdownMenuItem>
            ))}
          <DropdownMenuItem onClick={() => table.resetSorting()}>
            Default order
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

const DisplayMenu = ({ table }: { table: TableInstance<Item> }) => (
  <DropdownMenu>
    <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
      <SlidersHorizontalIcon data-icon="inline-start" />
      Display
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-48">
      <DropdownMenuGroup>
        <DropdownMenuLabel>Columns</DropdownMenuLabel>
        {table
          .getAllLeafColumns()
          .filter((column) => column.getCanHide())
          .map((column) => (
            <DropdownMenuCheckboxItem
              key={column.id}
              checked={column.getIsVisible()}
              closeOnClick={false}
              onCheckedChange={(checked) => {
                if (!checked && column.getIsSorted()) {
                  column.clearSorting();
                }
                column.toggleVisibility(checked);
              }}
            >
              {column.columnDef.header as string}
            </DropdownMenuCheckboxItem>
          ))}
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuItem
          onClick={() => {
            table.resetColumnVisibility();
            table.resetSorting();
          }}
        >
          Reset display
        </DropdownMenuItem>
      </DropdownMenuGroup>
    </DropdownMenuContent>
  </DropdownMenu>
);

const InventoryHeader = ({ table }: { table: TableInstance<Item> }) => (
  <TableHeader>
    {table.getHeaderGroups().map((group) => (
      <TableRow key={group.id}>
        {group.headers.map((header) => {
          const { column } = header;
          const direction = column.getIsSorted();
          const Icon = direction
            ? { asc: ArrowUpIcon, desc: ArrowDownIcon }[direction]
            : ArrowUpDownIcon;
          const order = { asc: "ascending", desc: "descending" } as const;
          const label = flexRender(
            column.columnDef.header,
            header.getContext()
          );
          return (
            <TableHead
              key={header.id}
              scope="col"
              data-column={column.id}
              aria-sort={direction ? order[direction] : undefined}
            >
              {column.getCanSort() ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={column.getToggleSortingHandler()}
                >
                  {label}
                  <Icon data-icon="inline-end" aria-hidden="true" />
                </Button>
              ) : (
                <span
                  className={column.id === "actions" ? "sr-only" : undefined}
                >
                  {label}
                </span>
              )}
            </TableHead>
          );
        })}
      </TableRow>
    ))}
  </TableHeader>
);

const InventoryFooter = ({
  rows,
  repoPath,
}: {
  rows: InventoryItem[];
  repoPath?: string;
}) => {
  const total = diskSummary(rows);
  const noun = repoPath ? "worktree" : "repository";
  const plural = repoPath ? "worktrees" : "repositories";
  return (
    <div className="inventory-footer product-muted">
      <span>
        {rows.length} {rows.length === 1 ? noun : plural}
      </span>
      {total.measured ? (
        <span title="Sum of visible folder sizes. Shared files can affect how much space deletion frees.">
          {formatBytes(total.bytes)} on disk
          {total.incomplete && " · incomplete"}
        </span>
      ) : null}
    </div>
  );
};

export const InventoryTable = ({
  rows,
  repoPath,
  toolbar,
  feedback,
  empty,
}: {
  rows: InventoryItem[];
  repoPath?: string;
  toolbar: ReactNode;
  feedback?: ReactNode;
  empty: ReactNode;
}) => {
  const name = repoPath ? "Worktrees" : "Repositories";
  const key = `branchbase:columns:${name}:v1`;
  const columns = repoPath ? worktreeColumns : repositoryColumns;
  const initial = repoPath ? defaults : repositoryDefaults;
  const [columnVisibility, setColumnVisibility] = useState(() =>
    readVisibility(key, columns, initial)
  );
  const [sorting, setSorting] = useState<SortingState>([]);
  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(columnVisibility));
    } catch {
      // Keep the in-memory selection for this session.
    }
  }, [key, columnVisibility]);
  const activity = useLastActivity(
    repoPath,
    columnVisibility.activity === true
  );
  const times = new Map(
    activity.data?.items.map((item) => [
      repoPath ? item.worktreeId : item.repoPath,
      item,
    ])
  );
  const showDisk = columnVisibility.disk !== false;
  const sizes = useRepositoryDisk(!repoPath && showDisk ? rows : []);
  const visibleRows = rows.map((item, index) => ({
    ...item,
    activity: times.get(item.id),
    activityError: activity.isError,
    activityPending: activity.isPending || activity.data?.pending,
    disk: showDisk ? (sizes[index] ?? item.disk) : undefined,
  }));
  // oxlint-disable-next-line react/incompatible-library -- TanStack v8 mutates the table instance. Read its current state on every render.
  const table = useReactTable<Item>({
    autoResetAll: false,
    columns,
    data: visibleRows,
    defaultColumn: { sortUndefined: "last" },
    enableMultiSort: false,
    getCoreRowModel: getCoreRowModel(),
    getRowCanExpand: (row) => Boolean(row.original.details),
    getRowId: (item) => item.id,
    getSortedRowModel: getSortedRowModel(),
    initialState: { columnVisibility: initial },
    onColumnVisibilityChange: setColumnVisibility,
    onSortingChange: setSorting,
    state: { columnVisibility, sorting },
  });
  return (
    <div className="inventory" data-inventory={name}>
      {toolbar && (
        <div className="inventory-toolbar">
          {toolbar}
          <SortMenu table={table} />
          <DisplayMenu table={table} />
        </div>
      )}
      {feedback}
      {rows.length ? (
        <>
          <Table
            aria-label={name}
            className="inventory-table"
            containerClassName="inventory-scroll"
          >
            <InventoryHeader table={table} />
            {table.getRowModel().rows.map((row) => (
              <TableBody
                key={row.id}
                data-worktree-id={repoPath ? row.id : undefined}
              >
                <TableRow
                  className={
                    repoPath ? "inventory-tree" : "product-project-row"
                  }
                  data-expanded={row.getIsExpanded()}
                >
                  {row.getVisibleCells().map((cell) => (
                    <TableCell
                      key={cell.id}
                      data-column={cell.column.id}
                      data-label={cell.column.columnDef.header}
                    >
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext()
                      )}
                    </TableCell>
                  ))}
                </TableRow>
                {(row.original.notice || row.getIsExpanded()) && (
                  <TableRow className="inventory-detail">
                    <TableCell colSpan={row.getVisibleCells().length}>
                      {row.original.notice}
                      {row.getIsExpanded() && row.original.details}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            ))}
          </Table>
          <InventoryFooter rows={visibleRows} repoPath={repoPath} />
        </>
      ) : (
        empty
      )}
    </div>
  );
};
