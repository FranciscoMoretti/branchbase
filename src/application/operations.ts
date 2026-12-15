import { z } from "zod";

import { CodexIntegrationSnapshotSchema } from "../codex/codex-integration";
import {
  ActivityResponseSchema,
  LastActivityResponseSchema,
  ProjectsResponseSchema,
} from "../project/catalog-contract";
import {
  FoldersResponseSchema,
  ObservationSchema,
} from "../project/discovery-contract";
import { DiskUsageSchema } from "../project/disk-usage-contract";
import { remoteRequest, remoteResult } from "../project/remote-contract";
import { ProjectStatusSchema } from "../project/status-contract";
import { WorkspaceSnapshotSchema } from "../project/worktree-status-contract";
import { commandContracts } from "./command-contract";

const repo = z.strictObject({ repoPath: z.string().min(1) });
const empty = z.strictObject({});
const queries = {
  activity: { input: repo.partial(), result: ActivityResponseSchema },
  codex: { input: repo, result: CodexIntegrationSnapshotSchema },
  "development-folders": { input: empty, result: FoldersResponseSchema },
  "last-activity": {
    input: repo
      .partial()
      .extend({ mode: z.enum(["quick", "wait"]).optional() }),
    result: LastActivityResponseSchema,
  },
  logs: {
    input: repo.extend({
      appGroupName: z.string().min(1),
      worktreeId: z.string().min(1),
    }),
    result: z.object({ lines: z.array(z.string()) }),
  },
  observation: { input: repo, result: ObservationSchema },
  "project-disk": { input: repo, result: DiskUsageSchema },
  "project-status": { input: repo, result: ProjectStatusSchema },
  projects: {
    input: z.strictObject({ disk: z.enum(["include", "skip"]).optional() }),
    result: ProjectsResponseSchema,
  },
  workspace: { input: repo, result: WorkspaceSnapshotSchema },
} as const;

// Only product operations belong here. Handshakes and inbound hooks are transport details.
export const operations = {
  commands: commandContracts,
  queries,
  remote: { input: remoteRequest, result: remoteResult, stream: "attach" },
} as const;

export type QueryName = keyof typeof queries;
export type QueryInput<K extends QueryName> = z.infer<
  (typeof queries)[K]["input"]
>;
export type QueryResult<K extends QueryName> = z.infer<
  (typeof queries)[K]["result"]
>;
export const isQueryName = (name: string): name is QueryName =>
  Object.hasOwn(queries, name);
