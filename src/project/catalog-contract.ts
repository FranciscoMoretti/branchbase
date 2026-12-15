import { z } from "zod";

import { ObservationSchema } from "./discovery-contract";
import { DiskUsageSchema } from "./disk-usage-contract";
import { WorkspaceSnapshotSchema } from "./worktree-status-contract";

export const AppPinSchema = z.strictObject({
  appId: z.string().min(1),
  groupId: z.string().min(1),
  worktreeId: z.string().min(1),
});
export const ProjectRecordSchema = z.strictObject({
  addedAt: z.iso.datetime({ offset: true }),
  lastStartedAt: z.iso.datetime({ offset: true }).optional(),
  name: z.string().trim().min(1).max(100),
  path: z.string().min(1),
  pins: z.array(AppPinSchema).max(24),
});
export const ActivityEventSchema = z.strictObject({
  at: z.string(),
  groupId: z.string().optional(),
  id: z.string(),
  kind: z.enum(["command", "runtime", "discovery", "configuration"]),
  message: z.string(),
  repoPath: z.string(),
  severity: z.enum(["info", "success", "warning"]),
  worktreeId: z.string().optional(),
  worktreeName: z.string().optional(),
});
export const LastActivitySchema = z.object({
  at: z.iso.datetime({ offset: true }),
  message: z.string(),
  repoPath: z.string(),
  source: z.enum(["branchbase", "commit", "file", "codex", "claude"]),
  worktreeId: z.string().optional(),
  worktreeName: z.string().optional(),
});
export type LastActivity = z.infer<typeof LastActivitySchema>;
export const LastActivityResponseSchema = z.object({
  items: z.array(LastActivitySchema),
  pending: z.boolean(),
});
export const ProjectOverviewSchema = ProjectRecordSchema.extend({
  disk: DiskUsageSchema.optional(),
  error: z.string().nullable(),
  observation: ObservationSchema.nullable().optional(),
  workspace: WorkspaceSnapshotSchema.nullable(),
});
export const ProjectsResponseSchema = z.object({
  projects: z.array(ProjectOverviewSchema),
});
export const ActivityResponseSchema = z.object({
  events: z.array(ActivityEventSchema),
});
export type AppPin = z.infer<typeof AppPinSchema>;
export type ProjectRecord = z.infer<typeof ProjectRecordSchema>;
export type ProjectOverview = z.infer<typeof ProjectOverviewSchema>;
export type ActivityEvent = z.infer<typeof ActivityEventSchema>;
