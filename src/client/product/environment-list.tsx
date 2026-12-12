import {
  BoxIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  PlayIcon,
  ListTodoIcon,
  SquareIcon,
} from "lucide-react";
import { useId, useState } from "react";
import type { ReactNode } from "react";

import { appGroupStatus } from "../../app-group/status";
import type { CodexIntegrationSnapshot } from "../../codex/codex-integration";
import { appGroupIsRunning } from "../../project/worktree-status-contract";
import type {
  AppGroupSnapshot,
  AppEndpointSnapshot,
  WorktreeSnapshot,
} from "../../project/worktree-status-contract";
import { AppGroupActionsMenu } from "../components/app-group-actions-menu";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Spinner } from "../components/ui/spinner";
import { WorktreeActionsMenu } from "../components/worktree-actions-menu";
import type { WorktreeCommandActions } from "../worktree-command-menu";
import { DiskUsageMetric } from "./disk-usage-metric";
import { worktreeUsage } from "./inventory-metrics";
import { InventoryTable } from "./inventory-table";
import type { InventoryItem } from "./inventory-table";
import type { ProductPanel } from "./location";
import { AppLink, Blank, Status } from "./primitives";
import {
  endpointRuntime,
  groupPortConflictLabel,
  runtimeSummary,
  worktreeRuntimeReasons,
} from "./runtime-summary";
import { useWorktreeListFocus } from "./use-worktree-list-focus";

export interface GroupControls {
  progress?: (
    worktree: WorktreeSnapshot,
    group: AppGroupSnapshot
  ) => string | undefined;
  blocked: (worktree: WorktreeSnapshot, group: AppGroupSnapshot) => boolean;
  inspect: (
    worktree: WorktreeSnapshot,
    group: AppGroupSnapshot,
    panel?: ProductPanel
  ) => void;
  restart: (worktree: WorktreeSnapshot, group: AppGroupSnapshot) => void;
  retry: (worktree: WorktreeSnapshot, group: AppGroupSnapshot) => void;
  review: (worktree: WorktreeSnapshot) => void;
  toggle: (worktree: WorktreeSnapshot, group: AppGroupSnapshot) => void;
}
const runtimeStatus = ({
  worktree,
  controls,
  inList = false,
}: {
  worktree: WorktreeSnapshot;
  controls: GroupControls;
  inList?: boolean;
}) => {
  const summary = runtimeSummary(worktree);
  const progress = worktree.appGroups
    .map((group) => controls.progress?.(worktree, group))
    .find(Boolean);
  if (progress) {
    return { label: `${progress}…`, value: "pending" };
  }
  if (inList && worktree.configuration.error) {
    return { label: "Configuration error", value: "partial" };
  }
  if (inList && worktree.endpointProfile?.error) {
    return { label: "Check ports", value: "partial" };
  }
  const showReadiness =
    inList &&
    summary.value === "partial" &&
    summary.ready > 0 &&
    summary.ready < summary.total &&
    !worktree.appGroups.some(
      (group) => group.cleanupOnly || groupPortConflictLabel(group)
    );
  return {
    label: showReadiness
      ? `${summary.ready} of ${summary.total} services ready`
      : summary.label,
    value: summary.value,
  };
};

export const WorktreeRuntimeStatus = (
  props: Parameters<typeof runtimeStatus>[0]
) => <Status {...runtimeStatus(props)} />;

export const GroupToggle = ({
  group,
  worktree,
  controls,
}: {
  group: AppGroupSnapshot;
  worktree: WorktreeSnapshot;
  controls: GroupControls;
}) => {
  if (group.external) {
    return <span className="product-muted">Externally managed</span>;
  }
  const running = appGroupIsRunning(group);
  const busy = controls.blocked(worktree, group);
  const actionIcon = running ? <SquareIcon /> : <PlayIcon />;
  const actionLabel = running ? "Stop" : "Start";
  const progress =
    controls.progress?.(worktree, group) ??
    (group.pending ? "Updating" : undefined);
  return (
    <Button
      aria-label={`${progress ?? actionLabel} ${group.name} in ${worktree.branch}`}
      aria-busy={Boolean(progress)}
      data-lifecycle-action={actionLabel}
      disabled={busy}
      onClick={() => controls.toggle(worktree, group)}
      size="sm"
      title={`${running ? "Stop" : "Start"} ${group.name}`}
      variant={running || groupPortConflictLabel(group) ? "outline" : "default"}
    >
      {busy ? <Spinner /> : actionIcon}
      {progress ? `${progress}…` : actionLabel}
    </Button>
  );
};
const ServiceEndpoint = ({
  app,
  group,
  progress,
}: {
  app: AppEndpointSnapshot;
  group: AppGroupSnapshot;
  progress?: string;
}) => {
  const state = endpointRuntime(app, group, progress);
  if (state.value === "stopped" && appGroupStatus(group) === "stopped") {
    return app.label === group.name ? null : (
      <span className="product-service-endpoint product-muted">
        {app.label}
      </span>
    );
  }
  if (state.value === "pending") {
    return (
      <span className="product-service-endpoint">
        {app.label}
        <code>{state.label}</code>
      </span>
    );
  }
  const label =
    state.value === "running" && app.port ? `:${app.port}` : state.label;
  const showLink =
    (app.open && app.url) ||
    (app.readiness === "ready" && app.directUrl) ||
    app.label !== group.name;
  return (
    <span className="product-service-endpoint">
      {showLink ? <AppLink app={app} name={app.label !== group.name} /> : null}
      <code>{label}</code>
    </span>
  );
};
const GroupSummary = ({
  group,
  worktree,
  controls,
}: {
  group: AppGroupSnapshot;
  worktree: WorktreeSnapshot;
  controls: GroupControls;
}) => {
  const progress = controls.progress?.(worktree, group);
  const status = progress ? "pending" : appGroupStatus(group);
  const conflictLabel = progress ? undefined : groupPortConflictLabel(group);
  return (
    <div data-group-id={group.id} className="product-group-expanded">
      <div className="product-group-name">
        <Button
          onClick={() => controls.inspect(worktree, group)}
          size="sm"
          variant="ghost"
        >
          <BoxIcon />
          {group.name}
        </Button>
        {group.instance.mode === "selectable" && (
          <span className="product-instance-name">{group.instance.name}</span>
        )}
      </div>
      <div className="product-group-links">
        {group.apps.map((app) => (
          <ServiceEndpoint
            app={app}
            group={group}
            key={app.id}
            progress={progress}
          />
        ))}
        <Button
          onClick={() =>
            controls.inspect(
              worktree,
              group,
              conflictLabel ? "configuration" : "logs"
            )
          }
          size="sm"
          variant="link"
        >
          {conflictLabel ? "Inspect ports" : "Logs"}
        </Button>
      </div>
      <Status label={progress ?? conflictLabel} value={status} />
      <div className="product-actions">
        <GroupToggle controls={controls} group={group} worktree={worktree} />
        <AppGroupActionsMenu
          group={group}
          onRestart={() => controls.restart(worktree, group)}
          onRetry={() => controls.retry(worktree, group)}
          onToggle={() => controls.toggle(worktree, group)}
          pending={controls.blocked(worktree, group)}
          worktree={worktree}
        />
      </div>
    </div>
  );
};
const TaskSummary = ({
  tasks,
  onOpen,
  unavailable,
}: {
  tasks: CodexIntegrationSnapshot["worktrees"][string]["tasks"] | undefined;
  onOpen: () => void;
  unavailable: boolean;
}) => {
  const working = tasks?.some((task) => task.activity?.state === "working");
  const waiting = tasks?.some(
    (task) => task.activity?.state === "waiting-for-approval"
  );
  let label = tasks === undefined ? "Loading tasks…" : "No tasks";
  if (tasks?.length) {
    label = tasks.every((task) => task.activity?.state === "ready")
      ? "Ready"
      : "Activity unknown";
  }
  let status = "stopped";
  if (working) {
    label = "Working";
    status = "running";
  }
  if (waiting) {
    label = "Waiting for approval";
    status = "partial";
  }
  if (unavailable) {
    label = "Tasks unavailable";
    status = "partial";
  }
  return (
    <Button
      className="task-summary"
      onClick={onOpen}
      size="sm"
      variant="ghost"
      title={tasks?.[0]?.title ?? label}
      aria-label={`Worktree tasks · ${label} · ${tasks?.length ?? 0}`}
    >
      <ListTodoIcon />
      {tasks?.length
        ? `${tasks.length} ${tasks.length === 1 ? "task" : "tasks"} ·`
        : null}
      <Status label={label} value={status} />
    </Button>
  );
};
const hasTaskSummary = (
  tasks: CodexIntegrationSnapshot["worktrees"][string]["tasks"] | undefined,
  unavailable: boolean
) => Boolean(tasks?.length || unavailable);
const RuntimeReasons = ({ reasons }: { reasons: string[] }) =>
  reasons.length ? (
    <p className="product-runtime-reasons" title={reasons.join(" · ")}>
      {reasons.slice(0, 2).join(" · ")}
      {reasons.length > 2 ? ` · +${reasons.length - 2} more` : null}
    </p>
  ) : null;

const trustNotice = (worktree: WorktreeSnapshot, controls: GroupControls) => {
  if (
    worktree.configuration.trusted ||
    worktree.appGroups.some(
      (group) => controls.progress?.(worktree, group) === "Starting"
    )
  ) {
    return null;
  }
  return (
    <div className="product-trust-notice">
      <span>Commands need approval</span>
      <Button
        onClick={() => controls.review(worktree)}
        size="sm"
        variant="link"
      >
        Review commands
      </Button>
    </div>
  );
};

const EnvironmentDetails = ({
  worktree,
  groups,
  controls,
  tasks,
  codexError,
}: {
  worktree: WorktreeSnapshot;
  groups: AppGroupSnapshot[];
  controls: GroupControls;
  tasks?: CodexIntegrationSnapshot["worktrees"][string]["tasks"];
  codexError: boolean;
}) => {
  const primary =
    worktree.appGroups.find((group) => group.id === worktree.primaryAppGroup) ??
    worktree.appGroups[0];
  return (
    <div className="product-worktree-details">
      <div className="product-worktree-meta">
        {worktree.isMain && <Badge variant="secondary">Primary worktree</Badge>}
        <DiskUsageMetric usage={worktree.disk} />
        {hasTaskSummary(tasks, codexError) && primary ? (
          <TaskSummary
            onOpen={() => controls.inspect(worktree, primary, "tasks")}
            tasks={tasks}
            unavailable={codexError}
          />
        ) : null}
      </div>
      <RuntimeReasons
        reasons={worktreeRuntimeReasons(worktree, controls.progress, groups)}
      />
      {worktree.endpointProfile?.error && primary && (
        <div className="product-trust-notice">
          <span>{worktree.endpointProfile.error}</span>
          <Button
            size="sm"
            variant="link"
            onClick={() => controls.inspect(worktree, primary, "configuration")}
          >
            Inspect ports
          </Button>
        </div>
      )}
      {worktree.configuration.error || worktree.setupState !== "idle" ? (
        <p className="product-row-notice">
          {worktree.configuration.error ??
            (worktree.setupState === "running"
              ? "Setting up this worktree…"
              : "Setup failed. Run setup again from the worktree menu.")}
        </p>
      ) : null}
      {groups.map((group) => (
        <GroupSummary
          controls={controls}
          group={group}
          key={`${group.id}:${group.instance.id}`}
          worktree={worktree}
        />
      ))}
    </div>
  );
};
const EnvironmentRow = ({
  item,
  expanded,
  setExpanded,
}: {
  item: InventoryItem;
  expanded: boolean;
  setExpanded: (value: boolean) => void;
}) => {
  const statusId = useId();
  return (
    <article
      className="product-environment"
      data-expanded={expanded}
      data-worktree-id={item.id}
    >
      <div className="product-environment-heading">
        <Button
          className="product-branch-button"
          aria-expanded={expanded}
          aria-label={`${expanded ? "Collapse" : "Expand"} ${item.name}`}
          aria-describedby={statusId}
          onClick={() => setExpanded(!expanded)}
          variant="ghost"
        >
          {expanded ? <ChevronDownIcon /> : <ChevronRightIcon />}
          <span className="worktree-name">{item.name}</span>
          <span className="worktree-state" id={statusId}>
            {item.statusCell}
          </span>
        </Button>
        {item.actions}
      </div>
      {item.notice}
      {expanded && item.details}
    </article>
  );
};
export const EnvironmentList = ({
  worktrees,
  controls,
  commandActions,
  onDelete,
  codex,
  expandedIds,
  onExpand,
  runningOnly = false,
  emptyState,
  table,
  filter,
  codexError,
}: {
  worktrees: WorktreeSnapshot[];
  controls: GroupControls;
  commandActions: WorktreeCommandActions;
  onDelete: (worktree: WorktreeSnapshot) => void;
  codex?: CodexIntegrationSnapshot;
  codexError: boolean;
  expandedIds?: string[];
  onExpand?: (id: string, expanded: boolean) => void;
  runningOnly?: boolean;
  emptyState?: ReactNode;
  table?: { repoPath: string; toolbar: ReactNode };
  filter?: string;
}) => {
  const focus = useWorktreeListFocus(filter, worktrees);
  // Running is a service control surface. Worktree lists start closed.
  const [toggledIds, setToggledIds] = useState<string[]>([]);
  const expand =
    onExpand ??
    ((id: string, expanded: boolean) =>
      setToggledIds((current) =>
        expanded === runningOnly
          ? current.filter((value) => value !== id)
          : [...new Set([...current, id])]
      ));
  const seen = new Set<string>();
  const rows = worktrees.flatMap((worktree): InventoryItem[] => {
    const groups = runningOnly
      ? worktree.appGroups.filter((group) => {
          if (!appGroupIsRunning(group) || seen.has(group.instance.id)) {
            return false;
          }
          seen.add(group.instance.id);
          return true;
        })
      : worktree.appGroups;
    if (runningOnly && !groups.length) {
      return [];
    }
    const primary =
      worktree.appGroups.find(
        (group) => group.id === worktree.primaryAppGroup
      ) ?? worktree.appGroups[0];
    const status = runtimeStatus({ controls, inList: true, worktree });
    const tasks = codex
      ? (codex.worktrees[worktree.id]?.tasks ?? [])
      : undefined;
    return [
      {
        actions: (
          <WorktreeActionsMenu
            commandActions={commandActions}
            includeLifecycle={false}
            onDelete={() => onDelete(worktree)}
            onInspect={() => controls.inspect(worktree, primary)}
            pending={worktree.setupState === "running"}
            worktree={worktree}
          />
        ),
        details: (
          <EnvironmentDetails
            worktree={worktree}
            controls={controls}
            groups={groups}
            tasks={tasks}
            codexError={codexError}
          />
        ),
        disk: worktree.disk,
        id: worktree.id,
        name: worktree.branch,
        notice: trustNotice(worktree, controls),
        path: worktree.path,
        status: status.label,
        statusCell: <Status {...status} />,
        tasks: tasks?.length,
        usage: table ? worktreeUsage(worktree) : undefined,
      },
    ];
  });
  const empty = emptyState ?? (
    <Blank
      description="Try another search or filter."
      title="No matching worktrees"
    />
  );
  return (
    <div className="product-environments" {...focus}>
      {table ? (
        <InventoryTable
          key={table.repoPath}
          {...table}
          rows={rows}
          empty={empty}
        />
      ) : (
        rows.map((item) => (
          <EnvironmentRow
            key={item.id}
            item={item}
            expanded={
              expandedIds?.includes(item.id) ??
              runningOnly !== toggledIds.includes(item.id)
            }
            setExpanded={(value) => expand(item.id, value)}
          />
        ))
      )}
      {!table && !worktrees.length && empty}
    </div>
  );
};
