import {
  PlusIcon,
  RefreshCwIcon,
  GitBranchIcon,
  ListTodoIcon,
} from "lucide-react";
import { useState } from "react";

import { appGroupStatus } from "../../app-group/status";
import type { ProjectOverview } from "../../project/catalog-contract";
import type { Observation } from "../../project/discovery-contract";
import { appGroupIsRunning } from "../../project/worktree-status-contract";
import type {
  AppGroupSnapshot,
  WorkspaceSnapshot,
  WorktreeSnapshot,
} from "../../project/worktree-status-contract";
import { CreateWorktreeDialog } from "../components/create-worktree-dialog";
import { Button } from "../components/ui/button";
import { Disclosure } from "../components/ui/disclosure";
import { ToggleGroup, ToggleGroupItem } from "../components/ui/toggle-group";
import { CodexTasksSection } from "../components/worktree-details";
import { useCodexIntegration } from "../queries";
import { ActivityPage } from "./activity-page";
import type { ProductLocation, ProductRoute } from "./data";
import { DiskUsageMetric } from "./disk-usage-metric";
import { EnvironmentList, WorktreeRuntimeStatus } from "./environment-list";
import type { GroupControls } from "./environment-list";
import { GroupDetails } from "./group-details";
import { InfrastructurePage } from "./infrastructure-page";
import { hrefFor } from "./location";
import { DetectedServicesSection } from "./observed-project-page";
import {
  Status,
  Blank,
  PageHeading,
  ResourceUsage,
  Search,
} from "./primitives";
import {
  OverviewWorktrees,
  overviewWorktrees,
  worktreeNeedsAttention as needsAttention,
} from "./repository-overview";
import { groupRuntimeStatus, selectedAppGroup } from "./runtime-summary";
import { SettingsPage } from "./settings-page";
import { useWorktreeControls } from "./use-worktree-controls";
import {
  OccupiedPorts,
  WorktreeEndpointProfile,
} from "./worktree-endpoint-profile";
import { WorktreeProfile } from "./worktree-profile";

const isMissingEnvironment = (
  location: ProductLocation,
  selectedGroup: AppGroupSnapshot | undefined
): boolean =>
  location.view === "workspace" && Boolean(location.worktree) && !selectedGroup;
const isEnvironmentList = (location: ProductLocation): boolean =>
  (location.view === "workspace" ||
    location.view === "worktrees" ||
    location.view === "running") &&
  !location.worktree;

const WorkspaceHeading = ({
  data,
  project,
  view,
  onRefresh,
  onCreate,
}: {
  data: WorkspaceSnapshot;
  project?: ProjectOverview;
  view: ProductLocation["view"];
  onRefresh: () => void;
  onCreate: () => void;
}) => (
  <>
    {view === "running" ? null : (
      <PageHeading
        description={view === "worktrees" ? undefined : data.repoPath}
        title={
          view === "worktrees" ? "Worktrees" : (project?.name ?? data.repoName)
        }
      >
        <Disclosure className="usage-details" summary="Usage">
          <div>
            <DiskUsageMetric usage={data.disk} aggregate />
            <ResourceUsage usage={data.resources} />
          </div>
        </Disclosure>
        <Button
          aria-label="Refresh project"
          onClick={onRefresh}
          size="icon"
          variant="outline"
        >
          <RefreshCwIcon />
        </Button>
        <Button onClick={onCreate} variant="default">
          <PlusIcon />
          Create worktree
        </Button>
      </PageHeading>
    )}
    {view === "workspace" ? (
      <dl className="product-overview-summary">
        <div>
          <dt>Worktrees</dt>
          <dd>{data.worktrees.length}</dd>
        </div>
        <div>
          <dt>App groups running</dt>
          <dd>{data.globalRunningCount}</dd>
        </div>
        <div>
          <dt>Needs attention</dt>
          <dd>{data.worktrees.filter(needsAttention).length}</dd>
        </div>
      </dl>
    ) : null}
  </>
);

const WorktreeHeading = ({
  worktree,
  groupId,
  repoPath,
  tasks,
  controls,
}: {
  worktree: WorktreeSnapshot;
  groupId: string;
  repoPath: string;
  tasks: boolean;
  controls: GroupControls;
}) => (
  <>
    <div className="product-worktree-heading">
      <h1>{tasks ? `Tasks for ${worktree.branch}` : worktree.branch}</h1>
      <WorktreeRuntimeStatus worktree={worktree} controls={controls} />
      {!tasks && (
        <Button
          size="sm"
          variant="outline"
          nativeButton={false}
          render={
            <a
              aria-label="Worktree tasks"
              href={hrefFor({
                panel: "tasks",
                repo: repoPath,
                worktree: worktree.id,
              })}
            />
          }
        >
          <ListTodoIcon /> Worktree tasks
        </Button>
      )}
    </div>
    <p className="product-muted product-detail-path">{worktree.path}</p>

    {!tasks && worktree.appGroups.length > 1 ? (
      <nav aria-label="App groups" className="product-group-navigation">
        {worktree.appGroups.map((group) => (
          <Button
            key={group.id}
            variant={group.id === groupId ? "secondary" : "ghost"}
            onClick={() => controls.inspect(worktree, group)}
            aria-current={group.id === groupId ? "page" : undefined}
          >
            {group.name}
            <Status
              {...groupRuntimeStatus(
                group,
                controls.progress?.(worktree, group)
              )}
            />
          </Button>
        ))}
      </nav>
    ) : null}
  </>
);

const CurrentPortAssignments = ({
  group,
  title,
}: {
  group: AppGroupSnapshot;
  title: string;
}) => (
  <div className="port-assignments" aria-live="polite">
    <h3>{title}</h3>
    <ul>
      {group.apps
        .filter((app) => app.port)
        .map((app) => (
          <li key={app.id}>
            {app.label} · port {app.port}
          </li>
        ))}
    </ul>
    {!appGroupIsRunning(group) && (
      <p>Start {group.name} to use these assignments.</p>
    )}
  </div>
);

const WorktreeProfiles = ({
  repoPath,
  selected,
  group,
}: {
  repoPath: string;
  selected: WorktreeSnapshot;
  group: AppGroupSnapshot;
}) => {
  const [applied, setApplied] = useState<{ id: string | null } | null>(null);
  const profile = selected.endpointProfile;
  const profileName =
    profile?.choices.find((choice) => choice.id === profile.id)?.name ??
    "Project default";
  const confirmed = applied !== null && applied.id === profile?.id;
  const recoveryLink = window.location.hash === "#local-ports";
  const occupied = selected.appGroups.some((item) =>
    item.apps.some((app) => app.ownership === "foreign")
  );
  const revealPorts = occupied || recoveryLink || Boolean(profile?.error);
  const [portsOpen, setPortsOpen] = useState(revealPorts);
  return (
    <>
      <div className="effective-config">
        <h2>Worktree configuration</h2>
        <p>
          {selected.configuration.source === "checkout"
            ? "Uses this checkout’s configuration"
            : "Inherits the project default"}{" "}
          · {selected.branch}
        </p>
      </div>
      {!occupied && (confirmed || recoveryLink) && (
        <CurrentPortAssignments
          group={group}
          title={
            confirmed ? `${profileName} applied` : "Current port assignments"
          }
        />
      )}
      <OccupiedPorts repoPath={repoPath} worktree={selected} />
      {selected.endpointProfile &&
        (selected.endpointProfile.choices.length > 0 ||
          selected.endpointProfile.id !== null) && (
          <Disclosure
            className="config-section"
            open={portsOpen}
            onOpenChange={setPortsOpen}
            summary={`Local ports · ${profileName}`}
          >
            <WorktreeEndpointProfile
              onApplied={(id) => setApplied({ id })}
              key={JSON.stringify([selected.id, selected.endpointProfile?.id])}
              repoPath={repoPath}
              worktree={selected}
            />
          </Disclosure>
        )}
      {selected.profile && (
        <Disclosure
          className="config-section"
          summary={`Resource connections · ${selected.profile.name}`}
        >
          <WorktreeProfile
            key={selected.id}
            repoPath={repoPath}
            worktree={selected}
          />
        </Disclosure>
      )}
    </>
  );
};

const emptyAttentionState = (
  view: ProductLocation["view"],
  filter: string,
  search: string,
  showAll: () => void
) => {
  if (view !== "worktrees" || filter !== "attention" || search.trim()) {
    return null;
  }
  return (
    <Blank
      title="No worktrees need attention"
      titleId="worktrees-attention-cleared"
      description="Open the full list to start or inspect a worktree."
    >
      <Button
        aria-describedby="worktrees-attention-cleared"
        data-show-all-worktrees=""
        onClick={showAll}
        variant="outline"
      >
        Show all worktrees
      </Button>
    </Blank>
  );
};

const LogPicker = ({ data }: { data: WorkspaceSnapshot }) => {
  const [logSearch, setLogSearch] = useState("");
  const query = logSearch.trim().toLowerCase();
  return (
    <>
      <PageHeading
        title="Logs"
        description="Select an app group to open its logs."
      />
      <div className="product-filterbar">
        <Search
          value={logSearch}
          onChange={setLogSearch}
          placeholder="Search branches and app groups…"
        />
      </div>
      <div className="product-log-picker">
        {data.worktrees.map((worktree) => {
          const groups = worktree.appGroups.filter((group) =>
            `${worktree.branch} ${group.name}`.toLowerCase().includes(query)
          );
          return groups.length ? (
            <section key={worktree.id}>
              <h2>
                <GitBranchIcon />
                {worktree.branch}
              </h2>
              <div className="log-groups">
                {groups.map((group) => (
                  <a
                    key={group.id}
                    aria-label={`View ${group.name} logs in ${worktree.branch} · ${appGroupStatus(group)}`}
                    href={hrefFor({
                      group: group.id,
                      panel: "logs",
                      repo: data.repoPath,
                      worktree: worktree.id,
                    })}
                  >
                    <Status value={appGroupStatus(group)} label={group.name} />
                  </a>
                ))}
              </div>
            </section>
          ) : null;
        })}
        <div className="hidden only:block">
          <Blank
            title="No matching app groups"
            description="Try another branch or app group name."
          />
        </div>
      </div>
    </>
  );
};
export const WorkspacePage = ({
  observation,
  data,
  project,
  location,
  navigate,
  refresh,
}: {
  observation?: Observation;
  data: WorkspaceSnapshot;
  project?: ProjectOverview;
  location: ProductLocation;
  navigate: (value: ProductRoute) => void;
  refresh: () => void;
}) => {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [create, setCreate] = useState(false);
  const codex = useCodexIntegration(data.repoPath);
  const codexUnavailable = codex.isError && codex.data === undefined;
  const { actions, controls, trust, onDelete, feedback } = useWorktreeControls({
    data,
    onInspect: (worktree, group, panel = "logs") =>
      navigate({
        group: panel === "tasks" ? undefined : group.id,
        panel,
        repo: data.repoPath,
        view: "workspace",
        worktree: worktree.id,
      }),
  });
  const selected = data.worktrees.find(
    (worktree) => worktree.id === location.worktree
  );
  const selectedGroup = selectedAppGroup(selected, location.group);
  const active = data.worktrees.filter((worktree) =>
    worktree.appGroups.some(appGroupIsRunning)
  );
  const visible = data.worktrees.filter(
    (worktree) =>
      `${worktree.name} ${worktree.branch} ${worktree.path} ${codex.data?.worktrees[worktree.id]?.tasks.map((task) => task.title).join(" ") ?? ""}`
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      ((location.view !== "running" && filter === "all") ||
        (location.view === "running" &&
          worktree.appGroups.some(appGroupIsRunning)) ||
        (filter === "running" && worktree.appGroups.some(appGroupIsRunning)) ||
        (filter === "attention" && needsAttention(worktree)))
  );
  return (
    <>
      {feedback}
      {location.view === "settings" ? (
        <SettingsPage
          data={data}
          onSectionChange={(section) =>
            navigate({ repo: data.repoPath, section, view: "settings" })
          }
          project={project}
          review={() =>
            trust.requestTrust(
              "Review commands",
              () => {
                // Trust approval does not need a follow-up action.
              },
              {
                approvals: [{ fingerprint: data.trustFingerprint }],
                commands: data.trustCommands,
                trusted: false,
              }
            )
          }
          section={location.section}
        />
      ) : null}
      {location.view === "activity" ? (
        <ActivityPage repoPath={data.repoPath} />
      ) : null}
      {location.view === "infrastructure" ? (
        <InfrastructurePage controls={controls} data={data} />
      ) : null}
      {location.view === "workspace" && selected && selectedGroup ? (
        <>
          <WorktreeHeading
            worktree={selected}
            repoPath={data.repoPath}
            tasks={location.panel === "tasks"}
            groupId={selectedGroup.id}
            controls={controls}
          />
          {location.panel === "tasks" ? (
            <>
              <a
                className="product-link mb-4"
                href={hrefFor({ repo: data.repoPath, worktree: selected.id })}
              >
                Back to worktree services
              </a>
              <CodexTasksSection
                discoveryUnavailable={codexUnavailable}
                loading={codex.isPending}
                tasks={codex.data?.worktrees[selected.id]?.tasks ?? []}
                worktreePath={selected.path}
              />
            </>
          ) : (
            <GroupDetails
              profiles={
                <WorktreeProfiles
                  group={selectedGroup}
                  repoPath={data.repoPath}
                  selected={selected}
                />
              }
              controls={controls}
              group={selectedGroup}
              key={`${selected.id}:${selectedGroup.id}`}
              onClearLogs={() =>
                actions.commands.clearLogs.mutate({
                  appGroupName: selectedGroup.id,
                  repoPath: data.repoPath,
                  worktreeId: selected.id,
                })
              }
              onConfigSource={(source) =>
                actions.commands.selectWorktreeConfigSource.mutate({
                  repoPath: data.repoPath,
                  source,
                  worktreeId: selected.id,
                })
              }
              onCreateInstance={(name) =>
                actions.createAppGroupInstance(selected, selectedGroup, name)
              }
              onSelectInstance={(id) =>
                actions.selectAppGroupInstance(selected, selectedGroup, id)
              }
              onTabChange={(panel) =>
                navigate({
                  group: panel === "tasks" ? undefined : selectedGroup.id,
                  panel,
                  repo: data.repoPath,
                  worktree: selected.id,
                })
              }
              project={project}
              repoPath={data.repoPath}
              tab={location.panel}
              worktree={selected}
            />
          )}
        </>
      ) : null}
      {isMissingEnvironment(location, selectedGroup) ? (
        <Blank
          description="This link refers to an environment that is no longer in the current configuration."
          title="Worktree or app group no longer available"
        >
          <Button
            onClick={() => navigate({ repo: data.repoPath, view: "worktrees" })}
            variant="outline"
          >
            Back to worktrees
          </Button>
        </Blank>
      ) : null}
      {location.view === "logs" && <LogPicker data={data} />}
      {isEnvironmentList(location) ? (
        <>
          <WorkspaceHeading
            data={data}
            project={project}
            view={location.view}
            onCreate={() => setCreate(true)}
            onRefresh={() => {
              refresh();
              codex.refetch();
            }}
          />
          <OverviewWorktrees
            worktrees={data.worktrees}
            repoPath={data.repoPath}
            overview={location.view === "workspace"}
          >
            <EnvironmentList
              table={
                location.view === "worktrees"
                  ? {
                      repoPath: data.repoPath,
                      toolbar: (
                        <>
                          <Search
                            onChange={setSearch}
                            placeholder="Search worktrees…"
                            value={search}
                          />
                          <ToggleGroup
                            aria-label="Filter worktrees"
                            className="flex-wrap"
                            onValueChange={(values) => {
                              if (values[0]) {
                                setFilter(values[0]);
                              }
                            }}
                            value={[filter]}
                            variant="outline"
                          >
                            {[
                              ["all", `All ${data.worktrees.length}`],
                              ["running", `Running ${active.length}`],
                              [
                                "attention",
                                `Needs attention ${data.worktrees.filter(needsAttention).length}`,
                              ],
                            ].map(([value, label]) => (
                              <ToggleGroupItem
                                id={`worktree-filter-${value}`}
                                key={value}
                                value={value}
                              >
                                {label}
                              </ToggleGroupItem>
                            ))}
                          </ToggleGroup>
                        </>
                      ),
                    }
                  : undefined
              }
              codex={codex.data}
              codexError={codexUnavailable}
              filter={location.view === "worktrees" ? filter : undefined}
              emptyState={emptyAttentionState(
                location.view,
                filter,
                search,
                () => setFilter("all")
              )}
              commandActions={actions.commandActions}
              controls={controls}
              onDelete={onDelete}
              worktrees={
                location.view === "workspace"
                  ? overviewWorktrees(data.worktrees)
                  : visible
              }
              runningOnly={location.view === "running"}
            />
          </OverviewWorktrees>
          {location.view === "running" ? null : (
            <DetectedServicesSection data={observation} />
          )}
        </>
      ) : null}
      {create ? (
        <CreateWorktreeDialog
          mutation={actions.commands.createWorktree}
          onClose={() => setCreate(false)}
          repoPath={data.repoPath}
          requestRepositoryTrust={trust.requestTrust}
        />
      ) : null}
    </>
  );
};
