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
export const agentId = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/u);
const session = z.string().regex(/^\$\d+$/u);
const size = {
  cols: z.number().int().min(2).max(500),
  rows: z.number().int().min(2).max(200),
};
const terminalId = z.string().regex(/^[a-f0-9]{12}$/u);
const channel = z.string().regex(/^[a-f0-9]{32}$/u);

const terminalTarget = z.union([
  z.strictObject({
    repoPath: directory,
    worktreeId: z.string().min(1).max(2048).optional(),
  }),
  z.strictObject({ session }),
  z.strictObject({ claude: agentId }),
  z.strictObject({ pane: z.string().regex(/^%\d+$/u) }),
  z.strictObject({ path: directory }),
]);
export const remoteMachine = remoteSettings.extend({ id });
export const remoteRequest = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("list") }),
  z.strictObject({
    action: z.literal("send-line"),
    line: z
      .string()
      .min(1)
      .max(4096)
      .regex(
        /^[^\p{Cc}\p{Zl}\p{Zp}]+$/u,
        "Enter one line without control characters"
      ),
    terminalId,
  }),
  z.strictObject({ action: z.literal("agents"), id: id.optional() }),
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
    id: z.union([id, z.literal("local")]),
    ...size,
    target: terminalTarget,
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

const snapshot = z.object({
  discovery: z.boolean(),
  sessions: z.array(
    z.object({
      command: z.string(),
      id: session,
      name: z.string(),
      path: z.string(),
    })
  ),
  tmux: z.boolean(),
  worktrees: z.array(
    z.object({
      branch: z.string(),
      path: z.string(),
      ports: z.array(port),
      repository: z.string(),
    })
  ),
});
const view = remoteMachine.extend({
  previews: z.array(
    z.object({ port, reconnecting: z.boolean().optional(), url: z.string() })
  ),
  reconnecting: z.boolean().optional(),
  snapshot: snapshot.optional(),
});
const agent = z.object({
  backgroundId: agentId.optional(),
  cwd: z.string(),
  key: z.string(),
  kind: z.enum(["interactive", "background"]),
  name: z.string().optional(),
  pane: z
    .string()
    .regex(/^%\d+$/u)
    .optional(),
  reason: z.string().optional(),
  startedAt: z.number(),
  state: z.enum([
    "working",
    "idle",
    "attention",
    "done",
    "failed",
    "stopped",
    "unknown",
  ]),
});
const terminal = z.object({
  host: z.string(),
  target: terminalTarget,
  terminalId,
});
export const remoteResult = z.object({
  agents: z.array(agent).optional(),
  machines: z.array(view),
  selected: id.optional(),
  terminals: z.array(terminal).optional(),
  url: z.string().optional(),
});
export type RemoteSnapshot = z.infer<typeof snapshot>;
export type RemoteView = z.infer<typeof view>;
export type ClaudeSession = z.infer<typeof agent>;
export type LiveTerminal = z.infer<typeof terminal>;
export type RemoteResult = z.infer<typeof remoteResult>;
export const terminalLabel = ({ target }: LiveTerminal) => {
  if ("path" in target) {
    return target.path;
  }
  if ("session" in target) {
    return `tmux ${target.session}`;
  }
  if ("pane" in target) {
    return `tmux pane ${target.pane}`;
  }
  if ("claude" in target) {
    return `Claude ${target.claude}`;
  }
  return target.repoPath;
};
