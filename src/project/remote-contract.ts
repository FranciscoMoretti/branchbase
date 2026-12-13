import { z } from "zod";

const directory = z
  .string()
  .trim()
  .max(1024)
  .regex(/^\/[^\p{Cc}]*$/u, "Enter an absolute remote path");
export const remoteSettings = z
  .object({
    host: z
      .string()
      .trim()
      .max(255)
      .regex(
        /^(?:[a-zA-Z0-9_][a-zA-Z0-9_.-]*@)?[a-zA-Z0-9][a-zA-Z0-9_.-]*$/u,
        "Use an SSH alias or user@hostname"
      ),
    name: z.string().trim().min(1).max(64),
    repositories: z.array(directory).max(16),
  })
  .strict();
const id = z.uuid();
const port = z.number().int().min(1024).max(65_535);
const session = z.string().regex(/^\$\d+$/u);
const size = {
  cols: z.number().int().min(2).max(500),
  rows: z.number().int().min(2).max(200),
};
const channel = z.string().regex(/^[a-f0-9]{32}$/u);

export const remoteMachine = remoteSettings.extend({ id });
export const remoteRequest = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("list") }),
  z.strictObject({
    action: z.literal("save"),
    id: id.optional(),
    settings: remoteSettings,
  }),
  z.strictObject({ action: z.enum(["connect", "disconnect", "remove"]), id }),
  z.strictObject({ action: z.enum(["preview", "stop-preview"]), id, port }),
  z.strictObject({
    action: z.literal("attach"),
    channel,
    id,
    ...size,
    target: z.union([
      z.strictObject({ session }),
      z.strictObject({ path: directory }),
    ]),
  }),
  z.strictObject({
    action: z.literal("input"),
    channel,
    data: z.string().min(1).max(8192),
  }),
  z.strictObject({ action: z.literal("resize"), channel, ...size }),
  z.strictObject({ action: z.enum(["detach", "heartbeat"]), channel }),
]);

export type RemoteRequest = z.infer<typeof remoteRequest>;
export type RemoteSettings = z.infer<typeof remoteSettings>;
export type RemoteMachine = z.infer<typeof remoteMachine>;
export type TerminalRequest = Extract<RemoteRequest, { action: "attach" }>;

export interface RemoteSnapshot {
  worktrees: {
    path: string;
    branch: string;
    repository: string;
    ports: number[];
  }[];
  sessions: { id: string; name: string; path: string; command: string }[];
  tmux: boolean;
  discovery: boolean;
}
export interface RemoteView extends RemoteMachine {
  snapshot?: RemoteSnapshot;
  reconnecting?: boolean;
  previews: { port: number; url: string; reconnecting?: boolean }[];
}
export interface RemoteResult {
  machines: RemoteView[];
  selected?: string;
  url?: string;
}
