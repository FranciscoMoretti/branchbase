import pathModule from "node:path";

import {
  isBranchBaseCommandName,
  parseCommandInput,
} from "../../application/command-contract";
import { runBoundCommand } from "../host/resource-status";
import type { DaemonClient } from "./client";
import { machineHelp, runMachines } from "./machines";
import { routeHelp, runNamed } from "./routes";
import { runTerminal, TERMINAL_HELP } from "./terminal";

export const CLI_HELP = `BranchBase

  branchbase daemon <start|status|stop>
  branchbase dashboard [--repo PATH]
  branchbase exec --repo PATH --worktree ID --group ID -- COMMAND [ARGS...]
  branchbase execute COMMAND --input JSON

Operations
  branchbase ${[...routeHelp, ...machineHelp].toSorted().join("\n  branchbase ")}

${TERMINAL_HELP}

Use --json for structured output. Commands use the same validation and approval
rules as the dashboard. Start the daemon before querying or executing commands.`;

const option = (args: readonly string[], name: string): string | undefined => {
  const index = args.indexOf(name);
  if (index === -1) {
    return undefined;
  }
  const value = args[index + 1];
  if (!value || value.startsWith("--")) {
    throw new Error(`${name} requires a value`);
  }
  return value;
};

export const runCli = async (
  args: readonly string[],
  client: DaemonClient,
  cwd: string
): Promise<string> => {
  const [command, action] = args;
  if (!command || command === "help" || command === "--help") {
    return CLI_HELP;
  }
  // oxlint-disable-next-line no-use-before-define -- Keep the public entrypoint first.
  const result = await runCommand(command, action, args, client, cwd);
  if (!args.includes("--json") && typeof result === "string") {
    return result;
  }
  if (
    !args.includes("--json") &&
    result &&
    typeof result === "object" &&
    "message" in result &&
    typeof result.message === "string"
  ) {
    return result.message;
  }
  return JSON.stringify(result, null, 2);
};

const runCommand = async (
  command: string,
  action: string | undefined,
  args: readonly string[],
  client: DaemonClient,
  cwd: string
): Promise<unknown> => {
  if (command === "terminal") {
    return runTerminal(args.slice(1), client.sdk, cwd);
  }
  if (command === "exec") {
    const separator = args.indexOf("--");
    const options = args.slice(0, separator === -1 ? args.length : separator);
    const worktreeId = option(options, "--worktree");
    const appGroupName = option(options, "--group");
    if (
      !worktreeId ||
      !appGroupName ||
      separator === -1 ||
      !args[separator + 1]
    ) {
      throw new Error(
        "exec requires --worktree ID --group ID -- COMMAND [ARGS...]"
      );
    }
    const context = await client.sdk.execute("resource-command-context", {
      appGroupName,
      repoPath: pathModule.resolve(cwd, option(options, "--repo") ?? "."),
      worktreeId,
    });
    await runBoundCommand(args.slice(separator + 1), context, () =>
      client.sdk.execute("release-command-context", {
        leaseId: context.leaseId,
      })
    );
    return "";
  }
  if (command === "execute" && action) {
    if (!isBranchBaseCommandName(action)) {
      throw new Error(`Unknown command: ${action}`);
    }
    const input = parseCommandInput(
      action,
      JSON.parse(option(args, "--input") ?? "{}")
    );
    return client.sdk.execute(action, input);
  }
  const route =
    command === "project" && action === "inspect"
      ? ["project", "status", ...args.slice(2)]
      : args;
  const result =
    (await runNamed(route, client.sdk, cwd)) ??
    (await runMachines(route, client.sdk));
  if (result === undefined) {
    throw new Error(CLI_HELP);
  }
  return result;
};
