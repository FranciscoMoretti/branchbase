import { queryOptions, useQueries } from "@tanstack/react-query";

import type { DiskUsage } from "../../project/disk-usage-contract";
import { sdk } from "../api";

const pending: DiskUsage = {
  bytes: null,
  error: null,
  measuredAt: null,
  state: "pending",
};
const unavailable: DiskUsage = {
  ...pending,
  error: "Could not measure this repository.",
  state: "unavailable",
};

interface Repository {
  path: string;
  diskWorktrees?: string[];
}

// Only subscribe for the filtered repository rows or an open details dialog.
// The same key deduplicates both and updates when a linked checkout changes.
export const useRepositoryDisk = (repositories: Repository[]) => {
  const results = useQueries({
    queries: repositories.map(({ path, diskWorktrees }) =>
      queryOptions({
        queryFn: ({ signal }) =>
          sdk.query("project-disk", { repoPath: path }, signal),
        queryKey: ["project-disk", path, diskWorktrees],
        refetchInterval: (query) =>
          query.state.data?.state === "pending" ? 1000 : 300_000,
        retry: false,
        staleTime: 30_000,
      })
    ),
  });
  return results.map(
    ({ data, isError }) => data ?? (isError ? unavailable : pending)
  );
};
