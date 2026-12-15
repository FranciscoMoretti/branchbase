import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type {
  BranchBaseCommandName,
  BranchBaseCommandInput,
} from "../../application/command-contract";
import { sdk, runCommand } from "../api";
import { invalidateCommandQueries } from "../command-invalidation";

export const useObservation = (repoPath: string) =>
  useQuery({
    enabled: Boolean(repoPath),
    queryFn: () => sdk.query("observation", { repoPath }),
    queryKey: ["observation", repoPath],
    refetchInterval: 5000,
  });
export const useDevelopmentFolders = () =>
  useQuery({
    queryFn: async () => {
      const { folders } = await sdk.query("development-folders", {});
      return folders;
    },
    queryKey: ["development-folders"],
    refetchInterval: 30_000,
  });
export const useProjects = (poll = true) =>
  useQuery({
    queryFn: async () => {
      const { projects } = await sdk.query("projects", { disk: "skip" });
      return projects;
    },
    queryKey: ["projects"],
    refetchInterval: poll ? 5000 : false,
  });
export const useLastActivity = (
  repoPath: string | undefined,
  enabled: boolean
) =>
  useQuery({
    enabled,
    queryFn: () => sdk.query("last-activity", { mode: "quick", repoPath }),
    queryKey: ["activity", repoPath ?? "all", "latest"],
    refetchInterval: (query) => (query.state.data?.pending ? 1000 : 5000),
  });
export const useActivity = (repoPath?: string, enabled = true) =>
  useQuery({
    enabled,
    queryFn: async () => {
      const { events } = await sdk.query(
        "activity",
        repoPath ? { repoPath } : {}
      );
      return events;
    },
    queryKey: ["activity", repoPath ?? "all"],
    refetchInterval: 5000,
  });
export type ProductCommandInput = {
  [Name in BranchBaseCommandName]: {
    command: Name;
  } & BranchBaseCommandInput<Name>;
}[BranchBaseCommandName];

export const useProductCommand = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ command, ...input }: ProductCommandInput) =>
      runCommand(command, input),
    onSettled: (_result, _error, { command, ...input }) =>
      invalidateCommandQueries(client, command, input),
  });
};
export { hrefFor, readLocation } from "./location";
export type { ProductLocation, ProductRoute, ProductView } from "./location";
