import path from "node:path";
import { parseArgs } from "node:util";

import { z } from "zod";

import type { RemoteRequest } from "../../project/remote-contract";
import { operations } from "../../sdk";
import type { BranchBase, BranchBaseCommandName, QueryName } from "../../sdk";

export const commandRoutes = {
  "add-development-folder": "folder add",
  "approve-managed-resource": "resource approve",
  "build-managed-resource": "resource build",
  "clear-logs": "logs clear",
  "create-app-group-instance": "instance create",
  "create-worktree": "worktree create",
  "delete-worktree": "worktree delete",
  "enable-resource-profiles": "profile enable",
  "initialize-repository": "project init",
  "operate-managed-resource": "resource operate",
  "pick-repository": "project pick",
  "preview-repository-config": "config preview",
  "preview-resource-profile": "profile preview",
  "register-managed-resource": "resource register-managed",
  "register-resource": "resource register",
  "release-command-context": "context release",
  "remove-development-folder": "folder remove",
  "remove-project": "project remove",
  "resource-command-context": "context acquire",
  "restart-apps": "app restart",
  "restart-running-apps": "app restart-running",
  "retry-apps": "app retry",
  "revoke-trust": "project revoke-trust",
  "save-project": "project save",
  "scan-development-folders": "folder scan",
  "select-app-group-instance": "instance select",
  "select-endpoint-profile": "endpoint select",
  "select-resource-profile": "profile select",
  "select-worktree-config-source": "worktree config-source",
  "setup-all-apps": "app setup-all",
  "start-all-apps": "app start-all",
  "start-apps": "app start",
  "stop-all-apps": "app stop-all",
  "stop-apps": "app stop",
  "trust-repository": "project trust",
  "update-repository-config": "config update",
} as const satisfies Record<BranchBaseCommandName, string>;

export const queryRoutes = {
  activity: "activity",
  codex: "codex list",
  "development-folders": "folder list",
  "last-activity": "last-activity",
  logs: "logs",
  observation: "project observe",
  "project-disk": "project disk",
  "project-status": "project status",
  projects: "project list",
  workspace: "project workspace",
} as const satisfies Record<QueryName, string>;

export const remoteRoutes = {
  agents: "claude list",
  attach: "terminal",
  connect: "machine connect",
  detach: "terminal",
  disconnect: "machine disconnect",
  heartbeat: "terminal",
  input: "terminal",
  list: "machine list",
  preview: "preview open",
  remove: "machine remove",
  resize: "terminal",
  save: "machine save",
  "send-line": "terminal send",
  "stop-preview": "preview stop",
} as const satisfies Record<RemoteRequest["action"], string>;

const flagNames: Record<string, string> = {
  appGroupName: "group",
  repoPath: "repo",
  worktreeId: "worktree",
};
const flag = (name: string) =>
  flagNames[name] ?? name.replaceAll(/[A-Z]/gu, (c) => `-${c.toLowerCase()}`);

const valueFor = (
  schema: z.core.$ZodType,
  value: string,
  cwd: string,
  key: string
): unknown => {
  if (schema instanceof z.ZodOptional) {
    return valueFor(schema.unwrap(), value, cwd, key);
  }
  if (schema instanceof z.ZodNullable) {
    return value === "null" ? null : valueFor(schema.unwrap(), value, cwd, key);
  }
  if (
    schema instanceof z.ZodBoolean ||
    schema instanceof z.ZodObject ||
    schema instanceof z.ZodArray
  ) {
    return JSON.parse(value);
  }
  return key === "repoPath" || key === "definitionPath"
    ? path.resolve(cwd, value)
    : value;
};

type Shape = Record<string, z.ZodType>;
const hint = (field: string, schema: z.core.$ZodType): string => {
  if (schema instanceof z.ZodOptional) {
    return hint(field, schema.unwrap());
  }
  if (schema instanceof z.ZodNullable) {
    return `${hint(field, schema.unwrap())}|null`;
  }
  if (schema instanceof z.ZodArray || schema instanceof z.ZodObject) {
    return "JSON";
  }
  if (schema instanceof z.ZodBoolean) {
    return "true|false";
  }
  if (schema instanceof z.ZodEnum) {
    return schema.options.join("|");
  }
  if (field.endsWith("Path")) {
    return "PATH";
  }
  return field.endsWith("Id") || field === "appGroupName"
    ? "ID"
    : flag(field).toUpperCase().replaceAll("-", "_");
};
const usage = (route: string, shape: Shape, query = false) =>
  [
    route,
    ...Object.entries(shape).map(([field, schema]) => {
      const option = `--${flag(field)} ${hint(field, schema)}`;
      return schema instanceof z.ZodOptional || (query && field === "repoPath")
        ? `[${option}]`
        : option;
    }),
  ].join(" ");

const readFlags = (
  shape: Shape,
  args: readonly string[],
  cwd: string,
  query: boolean
) => {
  const fields = Object.entries(shape);
  const options: Record<string, { type: "string" | "boolean" }> = {
    input: { type: "string" },
    json: { type: "boolean" },
  };
  for (const [name] of fields) {
    options[flag(name)] = { type: "string" };
  }
  const { values } = parseArgs({
    allowPositionals: false,
    args: [...args],
    options,
    strict: true,
  });
  if (typeof values.input === "string") {
    if (fields.some(([key]) => values[flag(key)] !== undefined)) {
      throw new Error("Choose --input or individual flags.");
    }
    return JSON.parse(values.input) as unknown;
  }
  const input: Record<string, unknown> = {};
  for (const [key, schema] of fields) {
    const value = values[flag(key)];
    if (typeof value === "string") {
      if (!value) {
        throw new Error(`--${flag(key)} requires a value`);
      }
      input[key] = valueFor(schema, value, cwd, key);
    } else if (
      query &&
      key === "repoPath" &&
      !(schema instanceof z.ZodOptional)
    ) {
      input[key] = cwd;
    } else if (!(schema instanceof z.ZodOptional)) {
      throw new Error(`Missing --${flag(key)}`);
    }
  }
  return input;
};

const names = <T extends string>(routes: Record<T, string>) =>
  Object.keys(routes) as T[];
const find = <T extends string>(
  routes: Record<T, string>,
  args: readonly string[]
) =>
  names(routes).find(
    (key) =>
      routes[key] === args.slice(0, 2).join(" ") || routes[key] === args[0]
  );
export const routeHelp = [
  ...names(commandRoutes).map((key) =>
    usage(commandRoutes[key], operations.commands.input[key].shape)
  ),
  ...names(queryRoutes).map((key) =>
    usage(queryRoutes[key], operations.queries[key].input.shape, true)
  ),
].toSorted();

export const runNamed = async (
  args: readonly string[],
  api: BranchBase,
  cwd: string
) => {
  const command = find(commandRoutes, args);
  if (command) {
    const schema = operations.commands.input[command];
    if (args[2] === "--help") {
      return usage(commandRoutes[command], schema.shape);
    }
    const input = schema.parse(
      readFlags(schema.shape, args.slice(2), cwd, false)
    );
    return api.execute(command, input);
  }
  const query = find(queryRoutes, args);
  if (!query) {
    return;
  }
  const schema = operations.queries[query].input;
  const route = queryRoutes[query];
  const rest = args.slice(route.split(" ").length);
  if (rest[0] === "--help") {
    return usage(route, schema.shape, true);
  }
  const input = schema.parse(readFlags(schema.shape, rest, cwd, true));
  const result = await api.query(query, input);
  if (query === "logs" && "lines" in result && !args.includes("--json")) {
    return result.lines.join("\n");
  }
  return result;
};
