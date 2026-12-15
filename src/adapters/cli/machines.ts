import { parseArgs } from "node:util";

import type { RemoteView } from "../../project/remote-contract";
import type { BranchBase } from "../../sdk";
import { remoteRoutes } from "./routes";
import { resolveMachine } from "./terminal";

const usage = {
  agents: "[--machine NAME]",
  connect: "--machine NAME",
  disconnect: "--machine NAME",
  list: "",
  preview: "--machine NAME --port PORT",
  remove: "--machine NAME",
  save: "--name NAME --host SSH_HOST [--repo REMOTE_PATH ...] [--machine EXISTING] [--clear-repos]",
  "stop-preview": "--machine NAME --port PORT",
} as const;
type Action = keyof typeof usage;
const actions = Object.keys(usage) as Action[];
export const machineHelp = actions.map((action) =>
  [remoteRoutes[action], usage[action]].join(" ").trim()
);

const flags = {
  "clear-repos": { type: "boolean" },
  host: { type: "string" },
  json: { type: "boolean" },
  machine: { type: "string" },
  name: { type: "string" },
  port: { type: "string" },
  repo: { multiple: true, type: "string" },
} as const;
const allowed: Record<Action, string[]> = {
  agents: ["machine"],
  connect: ["machine"],
  disconnect: ["machine"],
  list: [],
  preview: ["machine", "port"],
  remove: ["machine"],
  save: ["machine", "repo", "name", "host", "clear-repos"],
  "stop-preview": ["machine", "port"],
};
const parseFlags = (args: readonly string[], action: Action) => {
  const { values } = parseArgs({
    allowPositionals: false,
    args: args.slice(2),
    options: flags,
    strict: true,
  });
  for (const key of Object.keys(values)) {
    if (key !== "json" && !allowed[action].includes(key)) {
      throw new Error(`Unexpected flag --${key}`);
    }
  }
  return values;
};
const settingsFor = (
  values: ReturnType<typeof parseFlags>,
  saved?: RemoteView
) => {
  if (values["clear-repos"] && values.repo) {
    throw new Error("Choose --repo or --clear-repos.");
  }
  return {
    host: values.host ?? saved?.host ?? "",
    name: values.name ?? saved?.name ?? "",
    repositories: values["clear-repos"]
      ? []
      : (values.repo ?? saved?.repositories ?? []),
  };
};
export const runMachines = async (args: readonly string[], api: BranchBase) => {
  const action = actions.find(
    (key) => remoteRoutes[key] === args.slice(0, 2).join(" ")
  );
  if (!action) {
    return;
  }
  if (args[2] === "--help") {
    return `${remoteRoutes[action]} ${usage[action]}`;
  }
  const values = parseFlags(args, action);
  if (action === "list") {
    return api.remote({ action });
  }
  const name = values.machine;
  if (name === "") {
    throw new Error("--machine requires a value");
  }
  const saved = name ? await resolveMachine(api, name) : undefined;
  if (action === "save") {
    const settings = settingsFor(values, saved);
    return api.remote({ action, id: saved?.id, settings });
  }
  if (action === "agents") {
    return api.remote({ action, id: saved?.id });
  }
  if (!saved) {
    throw new Error("Specify --machine NAME");
  }
  const { id } = saved;
  if (action === "preview" || action === "stop-preview") {
    const result = await api.remote({ action, id, port: Number(values.port) });
    return values.json ? result : (result.url ?? "Preview stopped.");
  }
  return api.remote({ action, id });
};
