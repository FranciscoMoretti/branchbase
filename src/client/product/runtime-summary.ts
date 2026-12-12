import { appGroupStatus, worktreeStatus } from "../../app-group/status";
import { appGroupIsRunning } from "../../project/worktree-status-contract";
import type {
  AppEndpointSnapshot,
  AppGroupSnapshot,
  WorktreeSnapshot,
} from "../../project/worktree-status-contract";

export const groupPortConflictLabel = (group: AppGroupSnapshot) => {
  if (!group.apps.some((app) => app.ownership === "foreign")) {
    return;
  }
  return appGroupIsRunning(group)
    ? "Port conflict"
    : "Start blocked · port conflict";
};

export const groupRuntimeStatus = (
  group: AppGroupSnapshot,
  progress?: string
) =>
  progress
    ? { label: progress, value: "pending" }
    : { label: groupPortConflictLabel(group), value: appGroupStatus(group) };

export const runtimeSummary = (worktree: WorktreeSnapshot) => {
  const apps = worktree.appGroups.flatMap((group) => group.apps);
  const ready = apps.filter((app) => app.readiness === "ready").length;
  let value = worktreeStatus(worktree);
  const groups = worktree.appGroups.map(appGroupStatus);
  if (value === "running" && groups.includes("stopped")) {
    value = "partial";
  }
  const applications = worktree.appGroups.filter(
    (group) => group.category !== "infrastructure"
  );
  const infrastructure = worktree.appGroups.filter(
    (group) => group.category === "infrastructure"
  );
  if (
    worktree.setupState === "idle" &&
    applications.length > 0 &&
    applications.every(
      (group) => appGroupStatus(group) === "stopped" && !group.cleanupOnly
    ) &&
    infrastructure.some((group) => appGroupStatus(group) === "running") &&
    infrastructure.every(
      (group) => appGroupStatus(group) !== "partial" && !group.cleanupOnly
    )
  ) {
    return {
      label: "Applications stopped · infrastructure running",
      ready,
      total: apps.length,
      value: "stopped" as const,
    };
  }
  if (value === "partial" && apps.some((app) => app.ownership === "foreign")) {
    return { label: "Port conflict", ready, total: apps.length, value };
  }
  const labels = {
    partial: "Partially running",
    running: "Running",
    "setting-up": "Setting up",
    "setup-failed": "Setup failed",
    stopped: "Stopped",
  };
  return { label: labels[value], ready, total: apps.length, value };
};

/** Describe observed endpoint state without inferring a process failure. */
export const endpointRuntime = (
  app: AppEndpointSnapshot,
  group: AppGroupSnapshot,
  progress?: string
) => {
  if (progress === "Stopping") {
    return { label: "Stopping…", value: "pending" };
  }
  if (progress && app.readiness !== "ready" && app.ownership !== "foreign") {
    return { label: "Waiting for readiness", value: "pending" };
  }
  if (app.ownership === "foreign") {
    return {
      label: app.port
        ? `Port ${app.port} in use by another process`
        : "Port in use by another process",
      value: "partial",
    };
  }
  if (app.readiness === "ready") {
    if (app.protocol === "http" && app.routeState === "conflict") {
      return { label: "Route conflict", value: "partial" };
    }
    if (app.protocol === "http" && app.routeState === "unavailable") {
      return { label: "Route unavailable", value: "partial" };
    }
    return { label: "Ready", value: "running" };
  }
  if (app.readiness === "waiting" && group.processRunning) {
    return { label: "Starting · waiting for readiness", value: "partial" };
  }
  if (app.listening) {
    return { label: "Listening · not ready", value: "partial" };
  }
  if (group.processRunning) {
    return { label: "Process running · not listening", value: "partial" };
  }
  return { label: "Stopped", value: "stopped" };
};

export const groupRuntimeReasons = (group: AppGroupSnapshot): string[] => {
  if (group.cleanupOnly) {
    return ["Previous configuration · cleanup required"];
  }
  const reasons = group.apps.flatMap((app) => {
    const state = endpointRuntime(app, group);
    return state.value === "running" ? [] : [`${app.label}: ${state.label}`];
  });
  if (reasons.length || appGroupStatus(group) === "running") {
    return reasons;
  }
  return [
    `${group.name}: ${group.processRunning ? "Process running · readiness unavailable" : "Stopped"}`,
  ];
};

const listRecoveryReasons = (group: AppGroupSnapshot): string[] => {
  const conflicts = group.apps.filter(
    (app) => app.ownership === "foreign" && app.port
  );
  if (!conflicts.length || appGroupIsRunning(group)) {
    return groupRuntimeReasons(group);
  }
  return conflicts.map((app) => {
    const holders = app.foreignListeners
      ?.map(({ name, pid }) => `${name ?? "Process"} (PID ${pid})`)
      .join(", ");
    const owner = holders ?? "another process";
    return `${app.label}: port ${app.port} is held by ${owner}. To keep this port, release it in its launcher and start ${group.name} here.`;
  });
};

export const worktreeRuntimeReasons = (
  worktree: WorktreeSnapshot,
  progress?: (
    worktree: WorktreeSnapshot,
    group: AppGroupSnapshot
  ) => string | undefined,
  visibleGroups: AppGroupSnapshot[] = []
): string[] =>
  runtimeSummary(worktree).value === "partial"
    ? worktree.appGroups
        .filter((group) => progress?.(worktree, group) !== "Stopping")
        // Visible endpoints already explain their own state. Keep recovery
        // instructions and causes from groups omitted by the Running filter.
        .filter(
          (group) =>
            !visibleGroups.includes(group) ||
            group.cleanupOnly ||
            !group.apps.length ||
            (!appGroupIsRunning(group) && groupPortConflictLabel(group))
        )
        .flatMap(listRecoveryReasons)
    : [];

/** Process supervision and detached resource health are separate observations. */
export const groupExecutionLabel = (group: AppGroupSnapshot): string => {
  if (group.external) {
    return "Externally managed";
  }
  if (group.processRunning) {
    return "Managed process running";
  }
  if (group.health === "running") {
    return "Running without a foreground process";
  }
  if (group.health === "partially-running" || group.run) {
    return "No foreground process · check endpoint status";
  }
  return "Stopped";
};

export const selectedAppGroup = (
  worktree: WorktreeSnapshot | undefined,
  groupId: string
) =>
  groupId
    ? worktree?.appGroups.find((group) => group.id === groupId)
    : (worktree?.appGroups.find(
        (group) => group.category === "application" && !group.cleanupOnly
      ) ??
      worktree?.appGroups.find(
        (group) => group.id === worktree.primaryAppGroup
      ) ??
      worktree?.appGroups[0]);

export const needsConfiguration = (worktree: WorktreeSnapshot): boolean =>
  Boolean(
    worktree.configuration.error ||
    !worktree.configuration.trusted ||
    worktree.endpointProfile?.error
  );

export const worktreeNeedsAttention = (worktree: WorktreeSnapshot): boolean =>
  needsConfiguration(worktree) ||
  worktree.setupState === "failed" ||
  runtimeSummary(worktree).value === "partial";
