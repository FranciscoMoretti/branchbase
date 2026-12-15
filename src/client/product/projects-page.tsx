import {
  CircleAlertIcon,
  GitBranchIcon,
  MoreHorizontalIcon,
  PlusIcon,
  ListFilterIcon,
} from "lucide-react";
import { useState } from "react";

import type { ProjectOverview } from "../../project/catalog-contract";
import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../components/ui/dropdown-menu";
import { useCommand } from "../mutations";
import { FormFeedback, QueryContent } from "./async-state";
import { hrefFor, useProjects } from "./data";
import { DiscoveryDialog } from "./discovery-dialog";
import { DiskUsageMetric } from "./disk-usage-metric";
import { InventoryTable } from "./inventory-table";
import type { InventoryItem } from "./inventory-table";
import { ServiceLink, ServiceOverflow } from "./observed-project-page";
import {
  AppLink,
  Blank,
  countLabel,
  PageHeading,
  ResourceUsage,
  RepositoryIcon,
  Search,
  Status,
} from "./primitives";
import {
  projectDiskUsage,
  projectIsActive,
  selectProjects,
} from "./project-list";
import type { ProjectFilter } from "./project-list";
import { useRepositoryDisk } from "./repository-disk";
import { runtimeCounts } from "./runtime-counts";
import { needsConfiguration, worktreeNeedsAttention } from "./runtime-summary";

export { projectIsActive } from "./project-list";

const projectStateLabel = (project: ProjectOverview) => {
  if (projectIsActive(project)) {
    return project.workspace?.globalRunningCount
      ? "Managed · Running"
      : "Detected · Running";
  }
  return project.workspace ? "Stopped" : "Observing";
};
const projectResources = (project: ProjectOverview) =>
  project.workspace?.resources ?? project.observation?.resources;
const attentionNotice = (
  project: ProjectOverview,
  warning:
    | NonNullable<ProjectOverview["workspace"]>["worktrees"][number]
    | undefined
) => {
  if (project.observation?.warning) {
    return {
      href: hrefFor({ repo: project.path, view: "activity" }),
      label: project.observation.warning,
    };
  }
  if (warning) {
    return {
      href: hrefFor({
        group: warning.primaryAppGroup,
        panel: needsConfiguration(warning) ? "configuration" : "logs",
        repo: project.path,
        worktree: warning.id,
      }),
      label: warning.configuration.trusted
        ? `Needs attention · ${warning.branch}`
        : "Review commands",
    };
  }
  return null;
};

const externalServices = (project: ProjectOverview) =>
  project.observation?.worktrees.flatMap((worktree) =>
    worktree.services
      .filter((service) => !service.managed)
      .map((service) => ({ ...service, branch: worktree.branch }))
  ) ?? [];

const projectAttention = (project: ProjectOverview) => {
  const warning = project.workspace?.worktrees.find(worktreeNeedsAttention);
  return attentionNotice(project, warning);
};
const treeLabel = (count?: number) => (count === 1 ? "worktree" : "worktrees");
type ProjectDialogKind = "pins" | "remove" | "details";
const diskWorktrees = (project: ProjectOverview) =>
  (project.workspace?.worktrees ?? project.observation?.worktrees)?.map(
    ({ path }) => path
  );
const projectRow = (
  project: ProjectOverview,
  open: (dialog: ProjectDialogKind) => void
): InventoryItem => {
  const { workspace } = project;
  const detected = externalServices(project);
  const treeCount =
    workspace?.worktrees.length ?? project.observation?.worktrees.length;
  const attention = projectAttention(project);
  return {
    actions: (
      <div className="product-actions">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                aria-label={`Actions for ${project.name}`}
                size="icon-sm"
                variant="ghost"
              />
            }
          >
            <MoreHorizontalIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={() => open("details")}>
                Repository details
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  open("pins");
                }}
              >
                Manage pinned apps ({project.pins.length})
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  open("remove");
                }}
              >
                Remove from BranchBase…
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    ),
    diskWorktrees: diskWorktrees(project),
    id: project.path,
    links: (
      <div className="product-project-summary">
        <div className="product-actions">
          {project.pins.slice(0, 2).map((pin) => {
            const worktree = workspace?.worktrees.find(
              (item) => item.id === pin.worktreeId
            );
            const app = worktree?.appGroups
              .find((group) => group.id === pin.groupId)
              ?.apps.find((item) => item.id === pin.appId);
            return app ? (
              <span
                className="product-pin"
                key={`${pin.worktreeId}:${pin.groupId}:${pin.appId}`}
              >
                <AppLink app={app} />
                <small>{worktree?.branch}</small>
              </span>
            ) : null;
          })}
          {project.pins.length > 2 ? (
            <Button
              onClick={() => {
                open("pins");
              }}
              size="sm"
              variant="link"
            >
              +{project.pins.length - 2} apps
            </Button>
          ) : null}
          {detected.slice(0, 2).map((service) => (
            <span
              className="product-pin"
              key={`${service.pid}:${service.port}`}
            >
              <ServiceLink service={service} />
              <small title={service.branch}>{service.branch}</small>
            </span>
          ))}
          <ServiceOverflow services={detected.slice(2)} />
        </div>
      </div>
    ),
    name: project.name,
    path: project.path,
    repository: (
      <div className="inventory-repo">
        <RepositoryIcon name={project.name} />
        <div className="product-project-identity">
          <a href={hrefFor({ repo: project.path })} title={project.path}>
            {project.name}
          </a>
        </div>
      </div>
    ),
    started: project.lastStartedAt,
    status: project.error ?? attention?.label ?? projectStateLabel(project),
    statusCell: (
      <div className="product-project-condition">
        {project.error ? (
          <span className="product-warning">{project.error}</span>
        ) : null}
        {!project.error && attention ? (
          <a className="product-warning" href={attention.href}>
            <CircleAlertIcon aria-hidden="true" />
            {attention.label}
          </a>
        ) : null}
        {project.error || attention ? null : (
          <Status
            label={projectStateLabel(project)}
            value={projectIsActive(project) ? "running" : "stopped"}
          />
        )}
      </div>
    ),
    treeLink: (
      <a
        className="repository-tree-count"
        href={hrefFor({ repo: project.path, view: "worktrees" })}
        aria-label={`Open worktrees in ${project.name}`}
      >
        <GitBranchIcon />
        {treeCount ?? "—"}{" "}
        <span className="md:sr-only">{treeLabel(treeCount)}</span>
      </a>
    ),
    usage: projectResources(project),
    worktrees: treeCount,
  };
};

const ProjectDialog = ({
  project,
  dialog,
  close,
}: {
  project: ProjectOverview;
  dialog: ProjectDialogKind;
  close: () => void;
}) => {
  const { workspace } = project;
  const [size] = useRepositoryDisk(
    dialog === "details"
      ? [{ diskWorktrees: diskWorktrees(project), path: project.path }]
      : []
  );
  const pins = useCommand("save-project");
  const remove = useCommand("remove-project");
  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open && !pins.isPending && !remove.isPending) {
          close();
        }
      }}
      open
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {
              {
                details: project.name,
                pins: "Pinned apps",
                remove: `Remove ${project.name}?`,
              }[dialog]
            }
          </DialogTitle>
          <DialogDescription>
            {
              {
                details: project.path,
                pins: "Pinned links are qualified by worktree. Only ready apps can be opened.",
                remove:
                  "Repository files and worktrees stay on disk. Stop owned resources before removing this repository.",
              }[dialog]
            }
          </DialogDescription>
        </DialogHeader>
        <FormFeedback error={dialog === "pins" ? pins.error : remove.error} />
        {dialog === "details" && (
          <div className="product-settings-panel">
            <div className="product-actions">
              <DiskUsageMetric
                usage={size ?? projectDiskUsage(project)}
                aggregate
              />
              <ResourceUsage usage={projectResources(project)} />
            </div>
            <div className="product-setting-row">
              <span>Last started</span>
              <span>
                {project.lastStartedAt
                  ? new Date(project.lastStartedAt).toLocaleString()
                  : "No recorded starts"}
              </span>
            </div>
          </div>
        )}
        {dialog === "pins" && (
          <div>
            {project.pins.map((pin, index) => {
              const worktree = workspace?.worktrees.find(
                (item) => item.id === pin.worktreeId
              );
              const app = worktree?.appGroups
                .find((group) => group.id === pin.groupId)
                ?.apps.find((item) => item.id === pin.appId);
              return (
                <div
                  className="product-setting-row"
                  key={`${pin.worktreeId}:${pin.groupId}:${pin.appId}`}
                >
                  <div>
                    {app ? (
                      <AppLink app={app} />
                    ) : (
                      <span>{pin.appId} · Unavailable</span>
                    )}
                    <p className="product-muted">
                      {worktree?.branch ?? "Worktree no longer available"}
                    </p>
                  </div>
                  <Button
                    aria-label={`Unpin ${app?.label ?? pin.appId}`}
                    disabled={pins.isPending}
                    onClick={() =>
                      pins.mutate({
                        pins: project.pins.filter(
                          (_, position) => position !== index
                        ),
                        repoPath: project.path,
                      })
                    }
                    variant="ghost"
                  >
                    Unpin
                  </Button>
                </div>
              );
            })}
            {project.pins.length === 0 ? (
              <p className="product-muted">
                Pin an app from its group details.
              </p>
            ) : null}
          </div>
        )}
        {dialog === "remove" && (
          <DialogFooter>
            <Button
              disabled={remove.isPending}
              onClick={close}
              variant="outline"
            >
              Cancel
            </Button>
            <Button
              disabled={remove.isPending}
              onClick={async () => {
                try {
                  await remove.mutateAsync({
                    repoPath: project.path,
                  });
                  close();
                } catch {
                  /* The dialog presents the error. */
                }
              }}
              variant="destructive"
            >
              Remove project
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
};
const projectsSummary = (projects: ProjectOverview[]) => {
  if (!projects.length) {
    return;
  }
  const { managedGroups, detectedServices } = runtimeCounts(projects);
  return [
    `${projects.length} ${projects.length === 1 ? "repository" : "repositories"}`,
    countLabel(managedGroups, "running group"),
    countLabel(detectedServices, "detected service"),
  ].join(" · ");
};
const ProjectToolbar = ({
  search,
  setSearch,
  filter,
  setFilter,
}: {
  search: string;
  setSearch: (value: string) => void;
  filter: ProjectFilter;
  setFilter: (value: ProjectFilter) => void;
}) => (
  <>
    <Search
      onChange={setSearch}
      placeholder="Search repositories…"
      value={search}
    />
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            aria-label="Filter repositories"
            variant={filter === "all" ? "outline" : "secondary"}
            size="sm"
          >
            <ListFilterIcon />{" "}
            {
              {
                all: "Filters",
                attention: "Needs attention",
                running: "Running",
                stopped: "Stopped",
              }[filter]
            }
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Filter by</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={filter}
            onValueChange={(value) => {
              if (
                value === "all" ||
                value === "running" ||
                value === "stopped" ||
                value === "attention"
              ) {
                setFilter(value);
              }
            }}
          >
            <DropdownMenuRadioItem closeOnClick value="all">
              All repositories
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem closeOnClick value="running">
              Running
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem closeOnClick value="stopped">
              Stopped
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem closeOnClick value="attention">
              Needs attention
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  </>
);
export const ProjectsPage = () => {
  const projects = useProjects();
  const [search, setSearch] = useState("");
  const [add, setAdd] = useState<"project" | "folder" | null>(null);
  const [filter, setFilter] = useState<ProjectFilter>("all");
  const [dialog, setDialog] = useState<{
    path: string;
    kind: ProjectDialogKind;
  } | null>(null);
  const selected = projects.data?.find((item) => item.path === dialog?.path);
  const unavailableSummary = projects.error
    ? "Project summary unavailable"
    : "Loading project summary…";
  const items = selectProjects(projects.data ?? [], search, filter, "priority");
  return (
    <>
      <PageHeading
        description={
          projects.data === undefined
            ? unavailableSummary
            : projectsSummary(projects.data)
        }
        title="Repositories"
      >
        <Button onClick={() => setAdd("project")}>
          <PlusIcon data-icon="inline-start" /> Add repository
        </Button>
      </PageHeading>
      <QueryContent label="Projects" query={projects}>
        <InventoryTable
          rows={items.map((project) =>
            projectRow(project, (kind) =>
              setDialog({ kind, path: project.path })
            )
          )}
          toolbar={
            projects.data?.length ? (
              <ProjectToolbar
                search={search}
                setSearch={setSearch}
                filter={filter}
                setFilter={setFilter}
              />
            ) : null
          }
          feedback={
            search || filter !== "all" ? (
              <div className="mb-4 flex items-center gap-3">
                {projects.data === undefined ? null : (
                  <output className="product-muted">
                    {items.length} matching{" "}
                    {items.length === 1 ? "repository" : "repositories"}
                  </output>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSearch("");
                    setFilter("all");
                  }}
                >
                  Clear filters
                </Button>
              </div>
            ) : null
          }
          empty={
            <Blank
              description={
                search || filter !== "all"
                  ? "Try another search or choose All to see your saved projects."
                  : "Add an existing repository to manage its worktrees and apps."
              }
              title={
                search || filter !== "all"
                  ? "No matching repositories"
                  : "No repositories yet"
              }
            >
              {!search && filter === "all" && (
                <Button onClick={() => setAdd("folder")} variant="outline">
                  Discover a development folder
                </Button>
              )}
            </Blank>
          }
        />
      </QueryContent>
      {dialog && selected && (
        <ProjectDialog
          project={selected}
          dialog={dialog.kind}
          close={() => setDialog(null)}
        />
      )}
      {add ? (
        <DiscoveryDialog initialKind={add} onClose={() => setAdd(null)} />
      ) : null}
    </>
  );
};
