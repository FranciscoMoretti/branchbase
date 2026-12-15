import type { ProjectOverview } from "../../project/catalog-contract";
import type { RemoteView } from "../../project/remote-contract";
import { hrefFor } from "./location";

export interface MachineRow {
  id: string;
  machine: string;
  repo: string;
  path: string;
  branch: string;
  links: { label: string; url?: string; port: number }[];
  local?: string;
  localTarget?: { repoPath: string; worktreeId: string };
  remote?: RemoteView;
}

const localRows = (project: ProjectOverview): MachineRow[] => {
  const observed = project.observation?.worktrees ?? [];
  const trees = project.workspace?.worktrees ?? observed;
  return trees.map((tree) => {
    const urls = new Map<number, string>();
    for (const service of observed.find((w) => w.path === tree.path)
      ?.services ?? []) {
      if (service.url) {
        urls.set(service.port, service.url);
      }
    }
    if ("apps" in tree) {
      for (const app of tree.apps) {
        if (app.open && app.url && app.port) {
          urls.set(app.port, app.url);
        }
      }
    }
    return {
      branch: tree.branch,
      id: JSON.stringify(["local", project.path, tree.path]),
      links: Array.from(urls, ([port, url]) => ({
        label: `:${port}`,
        port,
        url,
      })),
      local: hrefFor({ repo: project.path, worktree: tree.id }),
      localTarget: { repoPath: project.path, worktreeId: tree.id },
      machine: "This Mac",
      path: tree.path,
      repo: project.name,
    };
  });
};
const remoteRows = (remote: RemoteView): MachineRow[] =>
  (remote.snapshot?.worktrees ?? []).map((tree) => ({
    branch: tree.branch,
    id: JSON.stringify([remote.id, tree.path]),
    links: tree.ports.map((port) => ({ label: `:${port}`, port })),
    machine: remote.name,
    path: tree.path,
    remote,
    repo: tree.repository.split("/").findLast(Boolean) ?? tree.repository,
  }));

export const machineInventory = (
  projects: ProjectOverview[],
  remotes: RemoteView[],
  search: string
) => {
  const terms = search.toLowerCase().split(/\s+/u).filter(Boolean);
  return [
    ...projects.flatMap(localRows),
    ...remotes.flatMap(remoteRows),
  ].filter((row) => {
    const text = [
      row.machine,
      row.repo,
      row.branch,
      row.path,
      row.remote?.host,
      ...row.links.map((l) => l.label),
    ]
      .join(" ")
      .toLowerCase();
    return terms.every((t) => text.includes(t));
  });
};
