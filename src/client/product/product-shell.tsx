import {
  ServerIcon,
  ActivityIcon,
  BoxesIcon,
  ChevronsUpDownIcon,
  FolderGit2Icon,
  GitBranchIcon,
  ChevronRightIcon,
  LayoutGridIcon,
  ListIcon,
  LogsIcon,
  SettingsIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";

import type { Observation } from "../../project/discovery-contract";
import type { WorkspaceSnapshot } from "../../project/worktree-status-contract";
import { BrandMark } from "../components/brand-mark";
import { Badge } from "../components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarSeparator,
  SidebarTrigger,
  useSidebar,
} from "../components/ui/sidebar";
import {
  groupOperation,
  usePendingCommandScopes,
} from "../use-worktree-command-actions";
import { hrefFor } from "./data";
import type { ProductLocation } from "./data";
import { RepositoryIcon } from "./primitives";
import { runtimeCounts } from "./runtime-counts";
import { selectedAppGroup, runtimeSummary } from "./runtime-summary";
import { SidebarSearch } from "./sidebar-search";
import type { SearchCatalog } from "./sidebar-search";

interface ShellProps {
  children: ReactNode;
  location: ProductLocation;
  name?: string;
  projects: SearchCatalog;
  workspace?: WorkspaceSnapshot;
  observation?: Observation;
}
const NavigationLink = ({
  href,
  label,
  icon: Icon,
  active,
  detail,
}: {
  href: string;
  label: string;
  icon?: typeof LayoutGridIcon;
  active?: boolean;
  detail?: string;
}) => {
  const { setOpenMobile } = useSidebar();
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={active}
        tooltip={detail ? `${label} · ${detail}` : label}
        render={
          <a
            aria-label={detail ? `${label} · ${detail}` : label}
            aria-current={active ? "page" : undefined}
            href={href}
            onClick={() => setOpenMobile(false)}
          />
        }
      >
        {Icon ? <Icon /> : <RepositoryIcon name={label} />}
        <span className={detail ? "product-sidebar-runtime" : undefined}>
          {label}
          {detail ? <small>{detail}</small> : null}
        </span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
};
const useShortcutWorktrees = (
  workspace?: WorkspaceSnapshot,
  observation?: Observation
) => {
  const pending = usePendingCommandScopes(workspace?.repoPath ?? "");
  return (
    workspace?.worktrees.map((worktree) => {
      const progress = worktree.appGroups
        .map((group) =>
          groupOperation(pending, workspace.worktrees, worktree, group)
        )
        .find(Boolean);
      return {
        ...worktree,
        status: progress
          ? { label: progress, value: "pending" }
          : runtimeSummary(worktree),
      };
    }) ??
    observation?.worktrees.map((worktree) => ({
      ...worktree,
      status: {
        label: worktree.services.length
          ? "Services detected"
          : "No listeners detected",
        value: worktree.services.length ? "running" : "stopped",
      },
    })) ??
    []
  );
};
const Navigation = ({
  location,
  name,
  projects,
  workspace,
  observation,
}: Omit<ShellProps, "children">) => {
  const { setOpenMobile } = useSidebar();
  const scoped =
    Boolean(location.repo) &&
    location.view !== "machine" &&
    location.view !== "running";
  const counts = projects.data ? runtimeCounts(projects.data) : undefined;
  const unavailableCounts = projects.error
    ? "Counts unavailable"
    : "Loading counts…";
  const worktrees = useShortcutWorktrees(workspace, observation);
  const runningLink = (
    <NavigationLink
      active={location.view === "running"}
      detail={
        counts
          ? `${counts.managedGroups} managed · ${counts.detectedServices} detected${projects.error ? " · Last known" : ""}`
          : unavailableCounts
      }
      href={hrefFor({ view: "running" })}
      icon={ActivityIcon}
      label="Running"
    />
  );
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="BranchBase"
              render={
                <a
                  href="/?"
                  onClick={() => setOpenMobile(false)}
                  aria-label="BranchBase"
                />
              }
            >
              <BrandMark />
              <span>BranchBase</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <SidebarMenuButton
                    className="product-repository-switcher"
                    size="lg"
                  />
                }
                aria-label="Switch repository"
              >
                {scoped && name ? (
                  <RepositoryIcon name={name} />
                ) : (
                  <FolderGit2Icon />
                )}
                <span className="truncate">
                  {scoped ? (name ?? "Repository") : "All repositories"}
                </span>
                <ChevronsUpDownIcon className="ml-auto" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="max-h-96 w-64 overflow-y-auto"
                sideOffset={8}
              >
                <DropdownMenuGroup>
                  <DropdownMenuItem
                    render={
                      <a
                        aria-label="All repositories"
                        href="/?"
                        onClick={() => setOpenMobile(false)}
                      />
                    }
                  >
                    <LayoutGridIcon />
                    All repositories
                  </DropdownMenuItem>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  {projects.data?.map((project) => (
                    <DropdownMenuItem
                      key={project.path}
                      render={
                        <a
                          aria-label={project.name}
                          href={hrefFor({ repo: project.path })}
                          onClick={() => setOpenMobile(false)}
                        />
                      }
                    >
                      <RepositoryIcon name={project.name} />
                      <span className="truncate">{project.name}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
        <SidebarMenu>
          <SidebarSearch projects={projects} />
        </SidebarMenu>
      </SidebarHeader>
      <SidebarGroup className="shrink-0">
        <SidebarMenu>
          {scoped ? (
            <>
              <NavigationLink
                active={location.view === "workspace" && !location.worktree}
                href={hrefFor({ repo: location.repo })}
                icon={LayoutGridIcon}
                label="Overview"
              />
              <NavigationLink
                active={location.view === "worktrees"}
                href={hrefFor({ repo: location.repo, view: "worktrees" })}
                icon={GitBranchIcon}
                label="Worktrees"
              />
              <NavigationLink
                active={location.view === "logs"}
                href={hrefFor({ repo: location.repo, view: "logs" })}
                icon={LogsIcon}
                label="Logs"
              />
              <NavigationLink
                active={location.view === "infrastructure"}
                href={hrefFor({
                  repo: location.repo,
                  view: "infrastructure",
                })}
                icon={BoxesIcon}
                label="Infrastructure"
              />
              <NavigationLink
                active={location.view === "activity"}
                href={hrefFor({ repo: location.repo, view: "activity" })}
                icon={ListIcon}
                label="Activity"
              />
              <NavigationLink
                active={location.view === "settings"}
                href={hrefFor({ repo: location.repo, view: "settings" })}
                icon={SettingsIcon}
                label="Settings"
              />
            </>
          ) : (
            <>
              <NavigationLink
                active={location.view === "workspace"}
                href="/?"
                icon={LayoutGridIcon}
                label="Repositories"
              />
              {runningLink}
              <NavigationLink
                active={location.view === "activity"}
                href={hrefFor({ view: "activity" })}
                icon={ListIcon}
                label="Activity"
              />
            </>
          )}
        </SidebarMenu>
      </SidebarGroup>
      <SidebarSeparator />
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>
            {scoped ? "Worktree shortcuts" : "Repository shortcuts"}
          </SidebarGroupLabel>
          <SidebarMenu>
            {scoped
              ? worktrees.map((worktree) => (
                  <SidebarMenuItem key={worktree.id}>
                    <SidebarMenuButton
                      isActive={location.worktree === worktree.id}
                      tooltip={`${worktree.branch} · ${worktree.status.label}`}
                      render={
                        <a
                          aria-label={`${worktree.branch} · ${worktree.status.label}`}
                          aria-current={
                            location.worktree === worktree.id
                              ? "page"
                              : undefined
                          }
                          href={hrefFor({
                            repo: location.repo,
                            worktree: worktree.id,
                          })}
                          onClick={() => setOpenMobile(false)}
                        />
                      }
                    >
                      <GitBranchIcon />
                      <span className="branch-shortcut" title={worktree.branch}>
                        <span>
                          {worktree.branch.length > 22
                            ? worktree.branch.slice(0, -9)
                            : worktree.branch}
                        </span>
                        {worktree.branch.length > 22 && (
                          <span>{worktree.branch.slice(-9)}</span>
                        )}
                      </span>
                      <span
                        aria-label={worktree.status.label}
                        className="product-runtime-dot"
                        title={worktree.status.label}
                        data-status={worktree.status.value}
                      />
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))
              : projects.data?.map((project) => (
                  <NavigationLink
                    href={hrefFor({ repo: project.path })}
                    key={project.path}
                    label={project.name}
                  />
                ))}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarSeparator />
        <SidebarMenu>
          {scoped && runningLink}
          <NavigationLink
            active={location.view === "machines"}
            href={hrefFor({ view: "machines" })}
            icon={ServerIcon}
            label="Machines"
          />
          <NavigationLink
            active={location.view === "machine"}
            href={hrefFor({ view: "machine" })}
            icon={SettingsIcon}
            label="BranchBase settings"
          />
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
};
const MobileSearch = ({ projects }: { projects: SearchCatalog }) => {
  const { isMobile, openMobile } = useSidebar();
  if (!isMobile || openMobile) {
    return null;
  }
  return (
    <SidebarMenu className="mobile-search">
      <SidebarSearch projects={projects} />
    </SidebarMenu>
  );
};

const titles = {
  activity: "Activity",
  infrastructure: "Infrastructure",
  logs: "Logs",
  machine: "Settings",
  machines: "Machines",
  running: "Running",
  settings: "Settings",
  workspace: "Overview",
  worktrees: "Worktrees",
};
export const Shell = (props: ShellProps) => {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem("branchbase:sidebar") !== "collapsed";
    } catch {
      return true;
    }
  });
  const { location, name, children, workspace, observation } = props;
  const tree = workspace?.worktrees.find(
    (item) => item.id === location.worktree
  );
  const branch =
    tree?.branch ??
    observation?.worktrees.find((item) => item.id === location.worktree)
      ?.branch;
  const group = selectedAppGroup(tree, location.group);
  const scoped =
    Boolean(location.repo) &&
    location.view !== "machine" &&
    location.view !== "running";
  const pageTitle = branch ?? titles[location.view];
  useEffect(() => {
    document.title = [
      import.meta.env.DEV ? "Dev" : undefined,
      !scoped && location.view === "workspace" ? "Repositories" : pageTitle,
      scoped ? name : undefined,
      "BranchBase",
    ]
      .filter(Boolean)
      .join(" · ");
  }, [pageTitle, scoped, name, location.view]);
  return (
    <SidebarProvider
      className="product-shell"
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        try {
          localStorage.setItem(
            "branchbase:sidebar",
            value ? "expanded" : "collapsed"
          );
        } catch {
          /* Navigation remains usable without storage. */
        }
      }}
    >
      <a className="skip-navigation" href="#main-content">
        Skip to content
      </a>
      <Navigation {...props} />
      <SidebarInset>
        <header className="product-header">
          <SidebarTrigger />
          <nav aria-label="Breadcrumb" className="product-breadcrumb">
            <a
              href="/?"
              aria-current={
                !scoped && location.view === "workspace" ? "page" : undefined
              }
            >
              Repositories
            </a>
            {scoped && (
              <>
                <ChevronRightIcon />
                <a
                  className="product-crumb"
                  href={hrefFor({ repo: location.repo })}
                >
                  {name ?? "Repository"}
                </a>
              </>
            )}
            {branch ? (
              <>
                <ChevronRightIcon />
                <a
                  className="product-crumb"
                  href={hrefFor({ repo: location.repo, view: "worktrees" })}
                >
                  Worktrees
                </a>
                <ChevronRightIcon />
                <span className="product-crumb">{branch}</span>
                {(location.panel === "tasks" || group) && (
                  <>
                    <ChevronRightIcon />
                    <span className="product-crumb" aria-current="page">
                      {location.panel === "tasks" ? "Tasks" : group?.name}
                    </span>
                  </>
                )}
              </>
            ) : (
              location.view !== "workspace" && (
                <>
                  <ChevronRightIcon />
                  <span aria-current="page">{titles[location.view]}</span>
                </>
              )
            )}
          </nav>
          {import.meta.env.DEV && (
            <Badge
              className="ml-auto rounded-md bg-amber-100 text-amber-900 dark:bg-amber-400/15 dark:text-amber-300"
              title="Development server · isolated from the installed app"
              variant="secondary"
            >
              Dev
            </Badge>
          )}
          <MobileSearch projects={props.projects} />
        </header>
        <div className="product-content" id="main-content" tabIndex={-1}>
          {children}
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
};
