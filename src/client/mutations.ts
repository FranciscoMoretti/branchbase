import { hashKey, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import type {
  BranchBaseCommandName,
  BranchBaseCommandInput,
} from "../application/command-contract";
import type { ProjectStatus } from "../project/status-contract";
import { runCommand } from "./api";
import { invalidateCommandQueries } from "./command-invalidation";

const completedOperations = new Map<unknown, string>([
  ["restart-apps", "Restarted"],
  ["retry-apps", "Retried"],
  ["start-apps", "Started"],
  ["stop-apps", "Stopped"],
]);

export const useCommand = <Name extends BranchBaseCommandName>(
  command: Name,
  repoPath?: string
) => {
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: (input: BranchBaseCommandInput<Name>) =>
      runCommand(command, input),
    mutationKey: ["command", command, repoPath],
    onSettled: async (_result, error, input) => {
      invalidateCommandQueries(client, command, input);
      const verb = completedOperations.get(command);
      if (
        error ||
        !verb ||
        !("worktreeId" in input) ||
        !("appGroupName" in input)
      ) {
        return;
      }
      // Keep the old action disabled until the active view has received its post-command snapshot.
      const key = ["project-status", input.repoPath];
      const active = client
        .getQueryCache()
        .find({ exact: true, queryKey: key })
        ?.isActive();
      await client.refetchQueries(
        { exact: true, queryKey: active ? key : ["projects"], type: "active" },
        { cancelRefetch: false }
      );
      const project = client.getQueryData<ProjectStatus>([
        "project-status",
        input.repoPath,
      ]);
      const tree = project?.workspace?.worktrees.find(
        (item) => item.id === input.worktreeId
      );
      const group = tree?.appGroups.find(
        (item) => item.id === input.appGroupName
      );
      toast.success(`${verb} ${group?.name ?? input.appGroupName}`, {
        description: tree?.branch,
      });
    },
  });
  // React may paint disabled controls after a second activation. The mutation
  // cache claims the first request synchronously and follows it across routes.
  const mutate: typeof mutation.mutate = (input, options) => {
    if (completedOperations.has(command)) {
      const signature = hashKey([input]);
      const pending = client.isMutating({
        mutationKey: ["command"],
        predicate: (other) =>
          completedOperations.has(other.options.mutationKey?.[1]) &&
          hashKey([other.state.variables]) === signature,
      });
      if (pending) {
        return;
      }
    }
    mutation.mutate(input, options);
  };
  return { ...mutation, mutate };
};

export const useCommands = (repoPath: string) => {
  const clearLogs = useCommand("clear-logs", repoPath);
  const createAppGroupInstance = useCommand(
    "create-app-group-instance",
    repoPath
  );
  const setupAllApps = useCommand("setup-all-apps", repoPath);
  const startApps = useCommand("start-apps", repoPath);
  const startAllApps = useCommand("start-all-apps", repoPath);
  const restartApps = useCommand("restart-apps", repoPath);
  const retryApps = useCommand("retry-apps", repoPath);
  const restartRunningApps = useCommand("restart-running-apps", repoPath);
  const selectAppGroupInstance = useCommand(
    "select-app-group-instance",
    repoPath
  );
  const selectWorktreeConfigSource = useCommand(
    "select-worktree-config-source",
    repoPath
  );
  const stopApps = useCommand("stop-apps", repoPath);
  const stopAllApps = useCommand("stop-all-apps", repoPath);
  const trustRepository = useCommand("trust-repository", repoPath);
  const updateRepositoryConfig = useCommand(
    "update-repository-config",
    repoPath
  );
  const createWorktree = useCommand("create-worktree", repoPath);
  const deleteWorktree = useCommand("delete-worktree", repoPath);
  const mutations = {
    clearLogs,
    createAppGroupInstance,
    createWorktree,
    deleteWorktree,
    restartApps,
    restartRunningApps,
    retryApps,
    selectAppGroupInstance,
    selectWorktreeConfigSource,
    setupAllApps,
    startAllApps,
    startApps,
    stopAllApps,
    stopApps,
    trustRepository,
    updateRepositoryConfig,
  };
  // Dialogs present their own errors next to the submitted fields.
  const [latest] = Object.entries(mutations)
    .filter(
      ([name]) =>
        ![
          "createWorktree",
          "deleteWorktree",
          "trustRepository",
          "updateRepositoryConfig",
        ].includes(name)
    )
    .filter(([, mutation]) => mutation.error)
    .map(([, mutation]) => mutation)
    .toSorted((a, b) => b.submittedAt - a.submittedAt);
  return { ...mutations, error: latest?.error ?? null };
};
