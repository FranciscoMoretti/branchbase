import { useQueryClient } from "@tanstack/react-query";
import { ArrowUpRightIcon, GitBranchIcon } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import type { ProjectOverview } from "../../project/catalog-contract";
import type {
  DetectedService,
  Observation,
} from "../../project/discovery-contract";
import { RepositoryInitializeDialog } from "../components/repository-initialize-dialog";
import { Alert, AlertDescription } from "../components/ui/alert";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Disclosure } from "../components/ui/disclosure";
import { Field, FieldGroup, FieldLabel } from "../components/ui/field";
import { Input } from "../components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "../components/ui/popover";
import { ToggleGroup, ToggleGroupItem } from "../components/ui/toggle-group";
import { CodexTasksSection } from "../components/worktree-details";
import { useCodexIntegration } from "../queries";
import { ActivityPage } from "./activity-page";
import { FormFeedback } from "./async-state";
import { hrefFor, useProductCommand } from "./data";
import type { ProductLocation } from "./data";
import { DiskUsageMetric } from "./disk-usage-metric";
import { worktreeUsage } from "./inventory-metrics";
import { InventoryTable } from "./inventory-table";
import { ObservedWorktreeActions } from "./observed-worktree-actions";
import {
  Blank,
  CopyButton,
  countLabel,
  PageHeading,
  ResourceUsage,
  Status,
  Search,
} from "./primitives";
import { OverviewSectionHeading, RecentActivity } from "./repository-overview";

const WINDOWS_PATH_SEPARATOR = /[\\/]/u;

export const ServiceLink = ({ service }: { service: DetectedService }) => (
  <span className="product-actions product-service-link" title={service.cwd}>
    <code>:{service.port}</code>
    {service.url ? (
      <a
        aria-label={`Open port ${service.port}`}
        className="product-link"
        href={service.url}
        rel="noreferrer"
        target="_blank"
      >
        Open
        <ArrowUpRightIcon />
      </a>
    ) : (
      <span className="product-muted">TCP</span>
    )}
    <CopyButton
      label={`Copy address for port ${service.port}`}
      value={service.url ?? service.address}
    />
  </span>
);
export const ServiceOverflow = ({
  services,
}: {
  services: DetectedService[];
}) => {
  if (services.length === 0) {
    return null;
  }
  return (
    <Popover>
      <PopoverTrigger
        aria-label={`${services.length} more services`}
        render={<Button size="sm" variant="outline" />}
      >
        +{services.length}
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="max-h-[min(240px,var(--available-height))] w-auto min-w-45 overflow-auto"
        sideOffset={8}
      >
        <PopoverTitle className="sr-only">More detected services</PopoverTitle>
        {services.map((service) => (
          <ServiceLink
            key={`${service.pid}:${service.port}`}
            service={service}
          />
        ))}
      </PopoverContent>
    </Popover>
  );
};
const ServiceRow = ({ service }: { service: DetectedService }) => (
  <div className="product-detected-service">
    <div>
      <strong>{service.command}</strong>
      <p className="product-muted">
        Externally managed · PID {service.pid}
        {service.startedAt
          ? ` · Started ${new Date(service.startedAt).toLocaleString()}`
          : ""}
      </p>
    </div>
    <ResourceUsage usage={service.resources} />
    <ServiceLink service={service} />
  </div>
);
export const DetectedServicesSection = ({ data }: { data?: Observation }) => {
  if (!data) {
    return null;
  }
  const worktrees = data.worktrees.filter((worktree) =>
    worktree.services.some((service) => !service.managed)
  );
  if (!(worktrees.length || data.warning)) {
    return null;
  }
  return (
    <section className="product-detected-section">
      <h2>Detected services</h2>
      <p className="product-muted">
        Associated by working directory. These processes were started outside
        BranchBase; lifecycle and logs are managed by their launcher.
      </p>
      {data.warning ? (
        <Alert aria-atomic="true" aria-live="polite">
          <AlertDescription>{data.warning}</AlertDescription>
        </Alert>
      ) : null}
      {worktrees.map((worktree) => (
        <div key={worktree.id}>
          <h3>{worktree.branch}</h3>
          {worktree.services
            .filter((service) => !service.managed)
            .map((service) => (
              <ServiceRow
                key={`${service.pid}:${service.port}`}
                service={service}
              />
            ))}
        </div>
      ))}
    </section>
  );
};
const ObservedSettings = ({
  data,
  project,
  configure,
}: {
  data: Observation;
  project?: ProjectOverview;
  configure?: () => void;
}) => {
  const [name, setName] = useState<string | null>(null);
  const resolvedName =
    name ??
    project?.name ??
    data.repoPath.split(WINDOWS_PATH_SEPARATOR).at(-1) ??
    "Project";
  const command = useProductCommand();
  return (
    <>
      <PageHeading
        description="Project identity and app configuration"
        title="Settings"
      />
      <section className="product-settings-panel">
        <h2>General</h2>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="observed-project-name">
              Project name
            </FieldLabel>
            <Input
              disabled={command.isPending}
              id="observed-project-name"
              maxLength={100}
              onChange={(event) => {
                setName(event.target.value);
                command.reset();
              }}
              value={resolvedName}
            />
          </Field>
        </FieldGroup>
        <div className="product-actions product-path">
          <code>{data.repoPath}</code>
          <CopyButton label="Copy repository path" value={data.repoPath} />
        </div>
        <Button
          disabled={command.isPending || !resolvedName.trim()}
          onClick={() =>
            command.mutate({
              command: "save-project",
              name: resolvedName,
              repoPath: data.repoPath,
            })
          }
        >
          {command.isPending ? "Saving…" : "Save changes"}
        </Button>
        <span aria-atomic="true" aria-live="polite">
          {command.isSuccess ? " Project saved." : ""}
        </span>
        <FormFeedback error={command.error} />
      </section>
      {configure && (
        <section className="product-settings-panel">
          <h2>App groups</h2>
          <p className="product-muted">
            Add .branchbase.json to define apps, shared infrastructure, and
            commands for each worktree. Commands need your approval before
            BranchBase runs them.
          </p>
          <Button onClick={configure} variant="outline">
            Configure app groups
          </Button>
        </section>
      )}
    </>
  );
};
const observationTitle = (
  data: Observation,
  location: ProductLocation,
  project?: ProjectOverview
) => {
  if (location.worktree) {
    return (
      data.worktrees.find((item) => item.id === location.worktree)?.branch ??
      "Worktree unavailable"
    );
  }
  if (location.view === "workspace") {
    return project?.name ?? "Repository";
  }
  return location.view === "logs" ? "Logs" : "Worktrees";
};
const discoveryStatus = (
  pending: boolean,
  unavailable: boolean
): string | undefined => {
  if (pending) {
    return "Discovering tasks…";
  }
  if (unavailable) {
    return "Task discovery unavailable";
  }
  return undefined;
};

const ObservedHeading = ({
  data,
  location,
  project,
  configure,
}: {
  data: Observation;
  location: ProductLocation;
  project?: ProjectOverview;
  configure?: () => void;
}) => {
  const selectedWorktree = data.worktrees.find(
    (worktree) => worktree.id === location.worktree
  );
  const services = data.worktrees.flatMap((worktree) => worktree.services);
  return (
    <PageHeading
      description={
        selectedWorktree
          ? selectedWorktree.path
          : `${countLabel(data.worktrees.length, "worktree")} · ${countLabel(services.length, "service")} detected`
      }
      title={observationTitle(data, location, project)}
    >
      <DiskUsageMetric
        usage={selectedWorktree ? selectedWorktree.disk : data.disk}
        aggregate={!selectedWorktree}
      />
      {selectedWorktree ? null : <ResourceUsage usage={data.resources} />}
      {configure && (
        <div className="flex flex-col gap-2">
          <Button onClick={configure} variant="outline">
            Configure app groups
          </Button>
          <p className="text-muted-foreground text-xs">
            Enable Start, Stop, and logs.
          </p>
        </div>
      )}
    </PageHeading>
  );
};

const visibleWorktrees = (
  data: Observation,
  location: ProductLocation,
  search: string,
  running: boolean,
  isOverview: boolean
) => {
  const selectedWorktree = data.worktrees.find(
    (worktree) => worktree.id === location.worktree
  );
  return selectedWorktree
    ? [selectedWorktree]
    : data.worktrees
        .filter(
          (worktree) =>
            (!location.worktree || worktree.id === location.worktree) &&
            `${worktree.branch} ${worktree.path}`
              .toLowerCase()
              .includes(isOverview ? "" : search.toLowerCase()) &&
            (!(running || isOverview) || worktree.services.length)
        )
        .toSorted(
          (a, b) =>
            Number(b.services.length > 0) - Number(a.services.length > 0)
        );
};

const ObservedEmpty = ({
  isOverview,
  invalid,
}: {
  isOverview: boolean;
  invalid: boolean;
}) => {
  if (!isOverview) {
    return (
      <Blank
        title="No matching worktrees"
        description="Try another search or choose All."
      />
    );
  }
  if (invalid) {
    return (
      <Blank
        title="No other services detected"
        description="Open Worktrees to browse every checkout."
      />
    );
  }
  return (
    <Blank
      title="No active worktrees"
      description="Open Worktrees to browse your repository or configure app groups to start services here."
    />
  );
};

const ObservedRuntimeView = ({
  view,
  repoPath,
  initialize,
}: {
  view: ProductLocation["view"];
  repoPath: string;
  initialize?: () => void;
}) => {
  if (view !== "infrastructure" && view !== "logs") {
    return null;
  }
  if (!initialize) {
    return (
      <PageHeading
        title={view === "logs" ? "Logs" : "Infrastructure"}
        description="Available when the project configuration is valid."
      />
    );
  }
  if (view === "infrastructure") {
    return (
      <>
        <PageHeading
          description="Shared services across worktrees"
          title="Infrastructure"
        />
        <Blank
          description="Detected services appear in Worktrees. Configure app groups to describe shared databases and other infrastructure, and give them managed controls."
          title="Shared infrastructure is not configured"
        >
          <Button onClick={initialize} variant="outline">
            Configure app groups
          </Button>
        </Blank>
      </>
    );
  }
  return (
    <>
      <PageHeading
        title="Logs"
        description="Output from apps started by BranchBase"
      />
      <Blank
        title="Logs need configured app groups"
        description="Their logs stay in the terminal or tool that launched them. Configure app groups to start apps and read their logs here."
      >
        <Button onClick={initialize}>Configure app groups</Button>
        <a
          className="product-link"
          href={hrefFor({ repo: repoPath, view: "worktrees" })}
        >
          View worktrees
        </a>
      </Blank>
    </>
  );
};

export const ObservedProjectPage = ({
  data,
  project,
  location,
  invalidConfiguration = false,
  notice,
}: {
  invalidConfiguration?: boolean;
  notice?: ReactNode;
  data: Observation;
  project?: ProjectOverview;
  location: ProductLocation;
}) => {
  const [search, setSearch] = useState("");
  const [running, setRunning] = useState(false);
  const [configure, setConfigure] = useState(false);
  const client = useQueryClient();
  const initialize = invalidConfiguration
    ? undefined
    : () => setConfigure(true);
  const codex = useCodexIntegration(data.repoPath);
  const taskDiscoveryStatus = discoveryStatus(
    codex.isPending,
    codex.isError && codex.data === undefined
  );
  const isOverview = location.view === "workspace" && !location.worktree;
  const selectedWorktree = data.worktrees.find(
    (worktree) => worktree.id === location.worktree
  );
  const visible = visibleWorktrees(data, location, search, running, isOverview);
  const showWorktrees =
    location.view === "workspace" || location.view === "worktrees";
  return (
    <>
      {!showWorktrees && notice}
      {location.view === "activity" ? (
        <ActivityPage repoPath={data.repoPath} />
      ) : null}
      {location.view === "settings" ? (
        <ObservedSettings
          configure={initialize}
          data={data}
          project={project}
        />
      ) : null}
      <ObservedRuntimeView
        view={location.view}
        repoPath={data.repoPath}
        initialize={initialize}
      />
      {showWorktrees ? (
        <>
          <ObservedHeading
            data={data}
            location={location}
            project={project}
            configure={initialize}
          />
          {notice}
          {isOverview ? (
            <OverviewSectionHeading
              title={
                invalidConfiguration
                  ? "Worktrees with detected services"
                  : "Active worktrees"
              }
              href={hrefFor({ repo: data.repoPath, view: "worktrees" })}
              linkLabel={`View all ${data.worktrees.length} worktrees`}
            />
          ) : null}
          {data.warning ? (
            <Alert aria-atomic="true" aria-live="polite">
              <AlertDescription>{data.warning}</AlertDescription>
            </Alert>
          ) : null}
          {!isOverview && !selectedWorktree ? (
            <InventoryTable
              key={data.repoPath}
              repoPath={data.repoPath}
              empty={
                <ObservedEmpty
                  isOverview={false}
                  invalid={invalidConfiguration}
                />
              }
              toolbar={
                <>
                  <Search
                    onChange={setSearch}
                    placeholder="Search worktrees…"
                    value={search}
                  />
                  <ToggleGroup
                    aria-label="Filter worktrees"
                    onValueChange={(values) => {
                      if (values.length > 0) {
                        setRunning(values[0] === "running");
                      }
                    }}
                    value={[running ? "running" : "all"]}
                  >
                    <ToggleGroupItem value="all">
                      All {data.worktrees.length}
                    </ToggleGroupItem>
                    <ToggleGroupItem value="running">
                      With services{" "}
                      {
                        data.worktrees.filter(
                          (worktree) => worktree.services.length
                        ).length
                      }
                    </ToggleGroupItem>
                  </ToggleGroup>
                </>
              }
              rows={visible.map((worktree) => {
                const status = worktree.services.length
                  ? countLabel(worktree.services.length, "service")
                  : "No services";
                return {
                  actions: (
                    <ObservedWorktreeActions
                      repoPath={data.repoPath}
                      worktree={worktree}
                    />
                  ),
                  details: (
                    <div className="product-observed-details">
                      <div className="product-worktree-meta">
                        <a
                          className="product-link"
                          href={hrefFor({
                            repo: data.repoPath,
                            worktree: worktree.id,
                          })}
                        >
                          View details
                        </a>
                        {worktree.isMain && (
                          <Badge variant="outline">Main worktree</Badge>
                        )}
                        <span>{worktree.path}</span>
                        <CopyButton
                          label={`Copy path for ${worktree.branch}`}
                          value={worktree.path}
                        />
                      </div>
                      {worktree.services.map((service) => (
                        <ServiceRow
                          key={`${service.pid}:${service.port}`}
                          service={service}
                        />
                      ))}
                      <CodexTasksSection
                        discoveryUnavailable={
                          codex.isError && codex.data === undefined
                        }
                        loading={codex.isPending}
                        tasks={codex.data?.worktrees[worktree.id]?.tasks ?? []}
                        worktreePath={worktree.path}
                      />
                    </div>
                  ),
                  disk: worktree.disk,
                  id: worktree.id,
                  name: worktree.branch,
                  path: worktree.path,
                  status,
                  statusCell: (
                    <Status
                      label={status}
                      value={worktree.services.length ? "running" : "stopped"}
                    />
                  ),
                  tasks: codex.data
                    ? (codex.data.worktrees[worktree.id]?.tasks.length ?? 0)
                    : undefined,
                  usage: worktreeUsage(worktree),
                };
              })}
            />
          ) : (
            <>
              <div className="product-observed-worktrees">
                {(isOverview ? visible.slice(0, 4) : visible).map(
                  (worktree) => (
                    <article
                      className="product-observed-worktree"
                      key={worktree.id}
                    >
                      <div className="product-observed-worktree-heading">
                        <GitBranchIcon />
                        <div className="product-observed-identity">
                          <h2>
                            {selectedWorktree ? (
                              worktree.branch
                            ) : (
                              <a
                                href={hrefFor({
                                  repo: data.repoPath,
                                  worktree: worktree.id,
                                })}
                              >
                                {worktree.branch}
                              </a>
                            )}
                            {worktree.isMain ? (
                              <Badge variant="outline">Main worktree</Badge>
                            ) : null}
                          </h2>
                          <div className="product-path">
                            <span title={worktree.path}>{worktree.path}</span>
                            <CopyButton
                              label={`Copy path for ${worktree.branch}`}
                              value={worktree.path}
                            />
                          </div>
                        </div>
                        {!selectedWorktree && (
                          <DiskUsageMetric usage={worktree.disk} />
                        )}
                        <ObservedWorktreeActions
                          repoPath={data.repoPath}
                          worktree={worktree}
                        />
                        {!selectedWorktree && (
                          <div className="product-observed-links">
                            {worktree.services.slice(0, 2).map((service) => (
                              <ServiceLink
                                key={`${service.pid}:${service.port}`}
                                service={service}
                              />
                            ))}
                            <ServiceOverflow
                              services={worktree.services.slice(2)}
                            />
                            {worktree.services.length === 0 ? (
                              <span className="product-muted">
                                No listeners detected
                              </span>
                            ) : null}
                          </div>
                        )}
                      </div>
                      <Disclosure
                        className="product-observed-details"
                        open={Boolean(selectedWorktree)}
                        summary={`${countLabel(worktree.services.length, "service")} · ${taskDiscoveryStatus ?? countLabel(codex.data?.worktrees[worktree.id]?.tasks.length ?? 0, "task")} · Details`}
                      >
                        {worktree.services.map((service) => (
                          <ServiceRow
                            key={`${service.pid}:${service.port}`}
                            service={service}
                          />
                        ))}
                        <CodexTasksSection
                          discoveryUnavailable={
                            codex.isError && codex.data === undefined
                          }
                          loading={codex.isPending}
                          tasks={
                            codex.data?.worktrees[worktree.id]?.tasks ?? []
                          }
                          worktreePath={worktree.path}
                        />
                      </Disclosure>
                    </article>
                  )
                )}
              </div>
              {visible.length === 0 && (
                <ObservedEmpty
                  isOverview={isOverview}
                  invalid={invalidConfiguration}
                />
              )}
            </>
          )}
          {isOverview ? <RecentActivity repoPath={data.repoPath} /> : null}
        </>
      ) : null}
      {configure ? (
        <RepositoryInitializeDialog
          onClose={() => setConfigure(false)}
          onCreated={async () => {
            setConfigure(false);
            await Promise.all([
              client.invalidateQueries({ queryKey: ["observation"] }),
              client.invalidateQueries({ queryKey: ["projects"] }),
              client.invalidateQueries({ queryKey: ["workspace"] }),
            ]);
          }}
          repoPath={data.repoPath}
        />
      ) : null}
    </>
  );
};
