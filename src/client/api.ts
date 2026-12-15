import { createBranchBase } from "../sdk";

export { BranchBaseApiError } from "../sdk";
export const sdk = createBranchBase();
export const runCommand = sdk.execute;
export const fetchProjectStatus = (repoPath: string) =>
  sdk.query("project-status", { repoPath });
export const fetchWorkspace = (repoPath: string) =>
  sdk.query("workspace", { repoPath });
export const fetchCodexIntegration = (repoPath: string) =>
  sdk.query("codex", { repoPath });
export const fetchLogs = async (
  repoPath: string,
  worktreeId: string,
  appGroupName: string
) => {
  const { lines } = await sdk.query("logs", {
    appGroupName,
    repoPath,
    worktreeId,
  });
  return lines;
};
export const pickRepository = async (): Promise<string | null> => {
  const result = await runCommand("pick-repository", {});
  return result.path;
};

export const previewRepositoryConfig = (repoPath: string) =>
  runCommand("preview-repository-config", { repoPath });

export const initializeRepository = (repoPath: string) =>
  runCommand("initialize-repository", { repoPath });
