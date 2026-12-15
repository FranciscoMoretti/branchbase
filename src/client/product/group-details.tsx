import { DownloadIcon, PinIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";

import { appGroupStatus } from "../../app-group/status";
import type { ProjectOverview } from "../../project/catalog-contract";
import { appGroupIsRunning } from "../../project/worktree-status-contract";
import type {
  AppEndpointSnapshot,
  AppGroupSnapshot,
  WorktreeSnapshot,
} from "../../project/worktree-status-contract";
import { AppGroupInstanceControl } from "../components/app-group-instance-control";
import { Alert, AlertDescription } from "../components/ui/alert";
import { Button } from "../components/ui/button";
import { Checkbox } from "../components/ui/checkbox";
import { Disclosure } from "../components/ui/disclosure";
import { ScrollArea } from "../components/ui/scroll-area";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "../components/ui/table";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "../components/ui/tabs";
import { WorktreeConfigurationSource } from "../components/worktree-details";
import { useLogs } from "../queries";
import { ActivityPage } from "./activity-page";
import { QueryContent } from "./async-state";
import { useProductCommand } from "./data";
import { GroupToggle } from "./environment-list";
import type { GroupControls } from "./environment-list";
import { isProductPanel } from "./location";
import type { ProductPanel } from "./location";
import {
  AppLink,
  Blank,
  CopyButton,
  countLabel,
  ErrorNotice,
  PageHeading,
  ResourceUsage,
  Search,
  Status,
} from "./primitives";
import {
  endpointRuntime,
  groupExecutionLabel,
  groupRuntimeStatus,
  groupRuntimeReasons,
} from "./runtime-summary";
import { alternativePortProfiles } from "./worktree-endpoint-profile";
import { WorktreeTerminal } from "./worktree-terminal";

const RunContext = ({
  group,
  progress,
}: {
  group: AppGroupSnapshot;
  progress?: string;
}) => (
  <div className="product-run-context">
    <ResourceUsage usage={group.resources} />
    <span>
      <span className="product-muted">Instance</span> {group.instance.name}
    </span>
    <span>
      <span className="product-muted">Execution</span>{" "}
      {progress ?? groupExecutionLabel(group)}
    </span>
    {group.run ? (
      <span>
        <span className="product-muted">Run created</span>{" "}
        <time dateTime={group.run.startedAt}>
          {new Date(group.run.startedAt).toLocaleString()}
        </time>
      </span>
    ) : null}
  </div>
);

const endpointReadinessLabel = (
  app: AppEndpointSnapshot,
  state: ReturnType<typeof endpointRuntime>
) =>
  state.value !== "pending" &&
  app.readiness === "ready" &&
  app.ownership !== "foreign"
    ? "Ready"
    : state.label;

const GroupHeading = ({
  controls,
  group,
  worktree,
}: {
  controls: GroupControls;
  group: AppGroupSnapshot;
  worktree: WorktreeSnapshot;
}) => (
  <PageHeading level={2} title={`${group.name} services`}>
    <Status
      {...groupRuntimeStatus(group, controls.progress?.(worktree, group))}
    />
    <GroupToggle controls={controls} group={group} worktree={worktree} />
    {group.external ? null : (
      <Button
        disabled={
          controls.blocked(worktree, group) ||
          (!group.processRunning && group.health === "not-running") ||
          group.cleanupOnly
        }
        onClick={() => controls.restart(worktree, group)}
        variant="outline"
      >
        Restart
      </Button>
    )}
  </PageHeading>
);

const GroupRecovery = ({
  worktree,
  group,
  blocked,
  onRetry,
  onConfigure,
}: {
  group: AppGroupSnapshot;
  blocked: boolean;
  worktree: WorktreeSnapshot;
  onRetry: () => void;
  onConfigure: () => void;
}) => (
  <Alert>
    <AlertDescription>
      {groupRuntimeReasons(group).join(" · ")}
      {group.apps.some((app) => app.ownership === "foreign") && (
        <div className="port-guidance">
          <p>
            Inspect the listener on this Mac. Release its port in the launcher
            before starting the group again.
          </p>
          {group.apps
            .filter((app) => app.ownership === "foreign" && app.port)
            .map((app) => (
              <div className="product-actions" key={app.id}>
                <p className="basis-full">
                  {alternativePortProfiles(
                    worktree,
                    group.id,
                    app.id,
                    app.port
                  ).join(" · ") ||
                    "No alternate port profile is configured for this endpoint. Edit its configuration or free the port before retrying."}
                </p>
                <code>lsof -nP -iTCP:{app.port} -sTCP:LISTEN</code>
                <CopyButton
                  value={`lsof -nP -iTCP:${app.port} -sTCP:LISTEN`}
                  label={`Copy inspection command for port ${app.port}`}
                />
              </div>
            ))}
          <Button onClick={() => onConfigure()} variant="outline">
            Change or inspect ports
          </Button>
        </div>
      )}
      {appGroupIsRunning(group) && (
        <Button disabled={blocked} onClick={() => onRetry()} variant="link">
          Retry readiness and routes
        </Button>
      )}
    </AlertDescription>
  </Alert>
);

export const GroupDetails = ({
  tab,
  onTabChange,
  repoPath,
  worktree,
  group,
  controls,
  profiles,
  project,
  onCreateInstance,
  onSelectInstance,
  onConfigSource,
  onClearLogs,
}: {
  tab: ProductPanel;
  onTabChange: (value: ProductPanel) => void;
  repoPath: string;
  worktree: WorktreeSnapshot;
  group: AppGroupSnapshot;
  controls: GroupControls;
  profiles?: ReactNode;
  project?: ProjectOverview;
  onCreateInstance: (name: string) => Promise<void>;
  onSelectInstance: (id: string) => void;
  onConfigSource: (source: "checkout" | "project-default") => void;
  onClearLogs: () => void;
}) => {
  const progress = controls.progress?.(worktree, group);
  const logs = useLogs(repoPath, worktree.id, group.id);
  const save = useProductCommand();
  const [search, setSearch] = useState("");
  const [follow, setFollow] = useState(true);
  const logViewport = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (follow && logs.data && logViewport.current) {
      logViewport.current.scrollTop = logViewport.current.scrollHeight;
    }
  }, [follow, logs.data]);
  const filtered = (logs.data ?? []).filter((line) =>
    line.toLowerCase().includes(search.toLowerCase())
  );
  return (
    <>
      <GroupHeading controls={controls} group={group} worktree={worktree} />

      <ErrorNotice error={save.error} />
      {!group.external &&
        progress !== "Stopping" &&
        appGroupStatus(group) === "partial" &&
        !(
          tab === "configuration" &&
          group.apps.some((app) => app.ownership === "foreign")
        ) && (
          <GroupRecovery
            worktree={worktree}
            group={group}
            blocked={controls.blocked(worktree, group)}
            onRetry={() => controls.retry(worktree, group)}
            onConfigure={() => onTabChange("configuration")}
          />
        )}
      <div className="service-shortcuts">
        {group.apps
          .filter((app) => progress !== "Stopping" && app.open && app.url)
          .map((app) => (
            <AppLink key={app.id} app={app} />
          ))}
      </div>
      <Disclosure
        className="runtime-disclosure"
        summary={`Endpoint details · ${countLabel(group.apps.length, "endpoint")}`}
      >
        <RunContext group={group} progress={progress} />
        <Table
          aria-label={`${group.name} endpoints`}
          containerClassName="product-endpoints"
          className="min-w-[640px]"
        >
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Endpoint</TableHead>
              <TableHead scope="col">Readiness</TableHead>
              <TableHead scope="col">Access</TableHead>
              <TableHead scope="col">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {group.apps.map((app) => {
              const state = endpointRuntime(app, group, progress);
              const host = app.host?.includes(":")
                ? `[${app.host}]`
                : (app.host ?? "127.0.0.1");
              const address =
                app.url ??
                app.directUrl ??
                (app.port ? `${host}:${app.port}` : "Not allocated");
              const pin = {
                appId: app.id,
                groupId: group.id,
                worktreeId: worktree.id,
              };
              const pinned = project?.pins.some(
                (item) =>
                  item.appId === pin.appId &&
                  item.groupId === pin.groupId &&
                  item.worktreeId === pin.worktreeId
              );
              return (
                <TableRow key={app.id}>
                  <TableHead scope="row">{app.label}</TableHead>
                  <TableCell>
                    <Status
                      label={endpointReadinessLabel(app, state)}
                      value={state.value}
                    />
                  </TableCell>
                  <TableCell>
                    <div className="product-endpoint-address">
                      <code>{address}</code>
                      {state.value !== "pending" &&
                      app.protocol === "http" &&
                      app.readiness === "ready" &&
                      !app.open ? (
                        <span className="product-warning">
                          Route {app.routeState}
                        </span>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="product-actions">
                      {app.protocol === "http" ? (
                        <AppLink
                          app={app}
                          name={false}
                          stopping={progress === "Stopping"}
                        />
                      ) : (
                        <span className="product-muted">TCP</span>
                      )}
                      <CopyButton
                        label={`Copy ${app.label} endpoint`}
                        value={app.port ? address : ""}
                      />
                      <Button
                        aria-label={`${pinned ? "Unpin" : "Pin"} ${app.label} on Projects`}
                        disabled={save.isPending || !project}
                        onClick={() =>
                          save.mutate({
                            command: "save-project",
                            pins: pinned
                              ? project?.pins.filter(
                                  (item) =>
                                    !(
                                      item.appId === pin.appId &&
                                      item.groupId === pin.groupId &&
                                      item.worktreeId === pin.worktreeId
                                    )
                                )
                              : [...(project?.pins ?? []), pin],
                            repoPath,
                          })
                        }
                        size="icon-sm"
                        title={`${pinned ? "Unpin" : "Pin"} ${app.label} on Projects`}
                        variant={pinned ? "secondary" : "ghost"}
                      >
                        <PinIcon />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Disclosure>
      <Tabs
        onValueChange={(value) => {
          if (isProductPanel(value)) {
            onTabChange(value);
          }
        }}
        value={tab}
      >
        <TabsList aria-label="Group details" variant="line">
          {["logs", "activity", "configuration"].map((value) => (
            <TabsTrigger key={value} value={value}>
              {value.charAt(0).toUpperCase() + value.slice(1)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="logs">
          <div className="product-filterbar">
            <Search
              onChange={setSearch}
              placeholder="Search managed logs…"
              value={search}
            />
            <label className="product-check" htmlFor="follow-logs">
              <Checkbox
                checked={follow}
                id="follow-logs"
                onCheckedChange={setFollow}
              />
              Follow
            </label>
            <WorktreeTerminal
              repoPath={repoPath}
              worktreeId={worktree.id}
              branch={worktree.branch}
            />
            <CopyButton label="Copy logs" value={filtered.join("\n")} />
            <Button
              disabled={!filtered.length}
              onClick={() => {
                const url = URL.createObjectURL(
                  new Blob([filtered.join("\n")], { type: "text/plain" })
                );
                const link = document.createElement("a");
                link.href = url;
                link.download = "branchbase.log";
                link.click();
                URL.revokeObjectURL(url);
              }}
              size="sm"
              variant="outline"
            >
              <DownloadIcon />
              Download
            </Button>
            <Button
              disabled={controls.blocked(worktree, group)}
              onClick={onClearLogs}
              variant="ghost"
            >
              Clear logs
            </Button>
          </div>
          <QueryContent
            compact
            label="Logs"
            query={logs}
            resetKey={JSON.stringify([repoPath, worktree.id, group.id])}
          >
            <ScrollArea
              className="product-logs"
              scrollbars={["vertical", "horizontal"]}
              viewportRef={logViewport}
            >
              <pre>{filtered.join("\n") || "No matching log output."}</pre>
            </ScrollArea>
          </QueryContent>
        </TabsContent>
        <TabsContent value="activity">
          <ActivityPage
            groupId={group.id}
            repoPath={repoPath}
            worktreeId={worktree.id}
          />
        </TabsContent>
        <TabsContent value="configuration">
          {profiles}
          <Disclosure
            className="config-section"
            summary="Configuration source, instance and commands"
          >
            <div className="product-settings-panel">
              <WorktreeConfigurationSource
                disabled={
                  worktree.configuration.changeBlocked ||
                  controls.blocked(worktree, group)
                }
                onSelect={onConfigSource}
                worktree={worktree}
              />
              <div className="product-setting-row">
                <div>
                  <h2>App-group instance</h2>
                  <p className="product-muted">
                    {group.instance.mode === "selectable"
                      ? "Select an existing instance or create a named alternative."
                      : "This group has its own instance for this worktree."}
                  </p>
                </div>
                {worktree.profile?.connections.some(
                  (connection) => connection.groupId === group.id
                ) ? (
                  <p className="product-muted">
                    Managed by this worktree’s resource profile.
                  </p>
                ) : (
                  <AppGroupInstanceControl
                    disabled={controls.blocked(worktree, group)}
                    group={group}
                    onCreate={onCreateInstance}
                    onSelect={onSelectInstance}
                  />
                )}
              </div>
              <Button
                onClick={() => controls.review(worktree)}
                variant="outline"
              >
                Review worktree commands
              </Button>
              <pre className="product-command-preview">
                {worktree.configuration.trustCommands.join("\n")}
              </pre>
            </div>
          </Disclosure>
        </TabsContent>
      </Tabs>
      {group.dependencies?.length ? (
        <section className="product-settings-panel">
          <h2>Dependencies</h2>
          <p className="product-muted">
            Instances referenced by this group&apos;s environment or start
            command.
          </p>
          {group.dependencies.map((dependency) => {
            const selected = worktree.appGroups.find(
              (item) => item.instance.id === dependency.instanceId
            );
            return (
              <div className="product-setting-row" key={dependency.instanceId}>
                <span>
                  {dependency.groupId} · {dependency.name}
                </span>
                {selected ? (
                  <>
                    <Status
                      {...groupRuntimeStatus(
                        selected,
                        controls.progress?.(worktree, selected)
                      )}
                    />
                    <Button
                      onClick={() => controls.inspect(worktree, selected)}
                      variant="link"
                    >
                      View instance
                    </Button>
                  </>
                ) : (
                  <span className="product-muted">
                    Binding differs from the current selection
                  </span>
                )}
              </div>
            );
          })}
        </section>
      ) : null}
      {group.cleanupOnly ? (
        <Blank
          description="This group remains available for cleanup. Stop it before using its replacement configuration."
          title="Previous configuration"
        />
      ) : null}
    </>
  );
};
