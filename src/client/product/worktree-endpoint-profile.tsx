import { useState } from "react";

import { appGroupIsRunning } from "../../project/worktree-status-contract";
import type { WorktreeSnapshot } from "../../project/worktree-status-contract";
import { Button } from "../components/ui/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { useCommand } from "../mutations";
import { hrefFor } from "./location";
import { CopyButton, ErrorNotice } from "./primitives";

export const alternativePortProfiles = (
  worktree: WorktreeSnapshot,
  groupId: string,
  appId: string,
  currentPort: number | null
) =>
  worktree.endpointProfile?.choices.flatMap((choice) => {
    const port = choice.ports[groupId]?.[appId];
    return port && port !== currentPort
      ? [`${choice.name} assigns port ${port}`]
      : [];
  }) ?? [];

export const PortConfigurationSource = ({
  worktree,
  repoPath,
}: {
  worktree: WorktreeSnapshot;
  repoPath: string;
}) =>
  worktree.configuration.source === "project-default" ? (
    <a
      className="product-link"
      href={hrefFor({
        repo: repoPath,
        section: "configuration",
        view: "settings",
      })}
    >
      Edit project port configuration
    </a>
  ) : (
    <div>
      <span>Edit this checkout’s configuration file</span>
      <div className="inline-flex max-w-full items-center gap-2">
        <code className="min-w-0 break-all">{worktree.configuration.path}</code>
        <CopyButton
          label="Copy checkout configuration path"
          value={worktree.configuration.path}
        />
      </div>
    </div>
  );

export const OccupiedPorts = ({
  repoPath,
  worktree,
}: {
  repoPath: string;
  worktree: WorktreeSnapshot;
}) => {
  const conflicts = worktree.appGroups.flatMap((group) =>
    group.apps
      .filter((app) => app.ownership === "foreign")
      .map((app) => ({
        alternatives: alternativePortProfiles(
          worktree,
          group.id,
          app.id,
          app.port
        ),
        app,
        group,
      }))
  );
  if (!conflicts.length) {
    return null;
  }
  return (
    <div className="port-assignments">
      <h3>Occupied assignments</h3>
      {conflicts.map(({ app, group, alternatives }) => (
        <div key={JSON.stringify([group.id, app.id])}>
          <strong>
            {group.name} / {app.label} · port {app.port ?? "unknown"}
          </strong>
          {(app.foreignListeners ?? []).map(({ pid, name }) => (
            <p key={pid}>
              Held by {name ?? "process"} · PID {pid}
            </p>
          ))}
          <p>
            {alternatives.join(" · ") ||
              "No configured profile assigns a different port to this endpoint."}
          </p>
        </div>
      ))}
      {conflicts.some((conflict) => !conflict.alternatives.length) && (
        <p>
          Free the occupied port in its launcher and retry. For a different
          assignment, edit the configuration and restart the group once the old
          port is free.
        </p>
      )}
      <PortConfigurationSource worktree={worktree} repoPath={repoPath} />
    </div>
  );
};
const profileGroups = (worktree: WorktreeSnapshot) =>
  worktree.appGroups.filter(
    (group) =>
      !group.external &&
      group.category !== "infrastructure" &&
      group.instance.mode === "per-worktree"
  );

const profileBlocker = (worktree: WorktreeSnapshot): string | null => {
  if (!worktree.endpointProfile?.changeBlocked) {
    return null;
  }
  if (worktree.setupState === "running") {
    return "Worktree setup is running. Port changes become available when it finishes.";
  }
  const pending = worktree.appGroups.find((group) => group.pending);
  if (pending) {
    return `Wait for the current ${pending.name} operation to finish before changing ports.`;
  }
  const running = profileGroups(worktree).filter(appGroupIsRunning);
  if (running.length) {
    return `Stop ${running.map((group) => group.name).join(", ")} before changing port assignments.`;
  }
  return "A retained run or command still holds these assignments. Release its command context or stop the dependent run to change ports.";
};

const PortApplicationHint = ({
  worktree,
  occupied,
}: {
  worktree: WorktreeSnapshot;
  occupied: number[];
}) => {
  const blocker = profileBlocker(worktree);
  if (!(blocker || occupied.length)) {
    return null;
  }
  return (
    <div className="product-muted" aria-live="polite">
      {blocker && <p>{blocker}</p>}
      {occupied.length > 0 && (
        <p>
          Release {occupied.length === 1 ? "port" : "ports"}{" "}
          {occupied.join(", ")} in the owning launcher to enable Apply.
        </p>
      )}
    </div>
  );
};
export const WorktreeEndpointProfile = ({
  repoPath,
  worktree,
  onApplied,
}: {
  repoPath: string;
  worktree: WorktreeSnapshot;
  onApplied: (id: string | null) => void;
}) => {
  const change = useCommand("select-endpoint-profile", repoPath);
  const profile = worktree.endpointProfile;
  const [selection, setSelection] = useState<string | null | undefined>();
  if (!profile || (profile.choices.length === 0 && profile.id === null)) {
    return null;
  }
  const selected = selection === undefined ? profile.id : selection;
  const choice = profile.choices.find((item) => item.id === selected);
  const pins = Object.entries(choice?.ports ?? {}).flatMap(([groupId, apps]) =>
    Object.entries(apps).map(([appId, port]) => (
      <li key={JSON.stringify([groupId, appId])}>
        {groupId} / {appId}: port {port} (required)
      </li>
    ))
  );
  const blocked = profile.changeBlocked;
  const occupied = profileGroups(worktree).flatMap((group) =>
    group.apps.flatMap((app) =>
      app.ownership === "foreign" && app.port ? [app.port] : []
    )
  );
  return (
    <section
      className="product-settings-panel my-4"
      aria-label="Endpoint profile"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2>Endpoint profile</h2>
          <p className="product-muted">
            Choose this worktree’s local ports. Other worktrees keep their
            assignments.
          </p>
          <PortApplicationHint worktree={worktree} occupied={occupied} />
        </div>
        <Select
          value={selected === null ? "default" : `profile:${selected}`}
          disabled={blocked || change.isPending}
          onValueChange={(value) => {
            if (value) {
              setSelection(value === "default" ? null : value.slice(8));
              change.reset();
            }
          }}
        >
          <SelectTrigger aria-label="Choose endpoint profile">
            <SelectValue>
              {choice?.name ??
                (selected === null ? "Project default" : selected)}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="default">Project default</SelectItem>
              {profile.choices.map((item) => (
                <SelectItem key={item.id} value={`profile:${item.id}`}>
                  {item.name}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <Button
          variant="outline"
          disabled={
            blocked ||
            occupied.length > 0 ||
            change.isPending ||
            (selected !== null && !choice)
          }
          onClick={async () => {
            try {
              await change.mutateAsync({
                profileId: selected,
                repoPath,
                worktreeId: worktree.id,
              });
              onApplied(selected);
            } catch {
              // The mutation error is rendered below the profile controls.
            }
          }}
        >
          {change.isPending ? "Applying…" : "Apply endpoints"}
        </Button>
      </div>
      {pins.length > 0 ? <ul className="product-muted">{pins}</ul> : null}
      <p className="product-muted">
        {pins.length > 0 ? "Apps not listed use" : "Apps use"} their configured
        ports or stable automatic assignments.
      </p>
      {profile.error ? (
        <p role="alert" className="text-destructive">
          {profile.error}
        </p>
      ) : null}
      <ErrorNotice error={change.error} />
    </section>
  );
};
