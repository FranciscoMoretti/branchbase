#!/usr/bin/env bun

import { spawn } from "node:child_process";
import { closeSync, mkdirSync, openSync, rmSync, writeFileSync } from "node:fs";
import pathModule from "node:path";

import {
  dashboardProfile,
  dashboardUrl,
  readDashboardRecord,
} from "../src/adapters/host/dashboard-profile";
import {
  processIsLive,
  processStartMarker,
} from "../src/adapters/host/process-inspection";
import {
  assertRuntimeUnchanged,
  readRuntimeIdentity,
} from "../src/adapters/host/runtime-identity";

const APP_ROOT = pathModule.dirname(import.meta.dirname);
const {
  development,
  directory: CONTROL_DIR,
  entry,
  pidFile: PID_FILE,
} = dashboardProfile(APP_ROOT);
const LOG_FILE = pathModule.join(CONTROL_DIR, "server.log");
const cliArgs = process.argv.slice(2);
const daemonArgs = cliArgs[0] === "daemon" ? cliArgs.slice(1) : cliArgs;
const [command] = daemonArgs;
// Capture the installation before importing executable application code.
// Stop deliberately bypasses identity checks so an upgrade cannot block recovery.
const runtime = command === "stop" ? undefined : readRuntimeIdentity(APP_ROOT);
const [
  { DaemonClient },
  { runCli },
  { currentHost },
  { pollUntil },
  { repositoryPathFromArgs, repositoryUrl },
] = await Promise.all([
  import("../src/adapters/cli/client"),
  import("../src/adapters/cli/run"),
  import("../src/adapters/host/host-adapter"),
  import("../src/adapters/host/polling"),
  import("../src/repository-context"),
]);
if (runtime) {
  assertRuntimeUnchanged(runtime);
}
const selectedRepoPath = repositoryPathFromArgs(
  daemonArgs.slice(1),
  process.env.INIT_CWD
);
const repoPath = selectedRepoPath ? pathModule.resolve(selectedRepoPath) : null;

const origin = (): string => {
  if (!development) {
    return `http://127.0.0.1:${process.env.BRANCHBASE_PORT ?? 3999}`;
  }
  const record = readDashboardRecord(PID_FILE);
  if (!record?.port) {
    throw new Error(
      "This checkout's development server is stopped. Run bun run dev."
    );
  }
  return `http://127.0.0.1:${record.port}`;
};
const appUrl = (): string => repositoryUrl(origin(), repoPath);

const browserUrl = async (pid: number | undefined) =>
  repositoryUrl(await dashboardUrl(origin(), development, pid), repoPath);

const openApp = (url: string): void => {
  if (process.env.BRANCHBASE_NO_OPEN === "1") {
    return;
  }
  currentHost().openUrl(url);
};

const waitForHealth = async (expectedPid: number): Promise<void> => {
  await pollUntil(
    async () => {
      try {
        if (development && readDashboardRecord(PID_FILE)?.pid !== expectedPid) {
          return false;
        }
        const response = await fetch(`${origin()}/api/health`, {
          signal: AbortSignal.timeout(2000),
        });
        const body = (await response.json()) as {
          pid?: number;
          service?: string;
        };
        return (
          response.ok &&
          body.service === "branchbase" &&
          body.pid === expectedPid
        );
      } catch {
        // The detached server is still starting.
        return false;
      }
    },
    {
      intervalMs: 100,
      message: `BranchBase did not become healthy; inspect ${LOG_FILE}`,
      timeoutMs: 15_000,
    }
  );
};

const start = async (): Promise<void> => {
  mkdirSync(CONTROL_DIR, { recursive: true });
  const existing = readDashboardRecord(PID_FILE)?.pid;
  if (existing && processIsLive(existing)) {
    await new DaemonClient(appUrl(), fetch, runtime).verifyRuntime(existing);
    console.log(
      `BranchBase is already running (pid ${existing}): ${await browserUrl(existing)}`
    );
    return;
  }
  if (!development) {
    rmSync(PID_FILE, { force: true });
  }
  const log = openSync(LOG_FILE, "a");
  const child = spawn(process.execPath, ["run", entry], {
    cwd: APP_ROOT,
    detached: true,
    env: {
      ...process.env,
      NODE_ENV: development ? "development" : "production",
    },
    stdio: ["ignore", log, log],
  });
  closeSync(log);
  if (!child.pid) {
    throw new Error("Failed to start BranchBase");
  }
  child.unref();
  if (!development) {
    writeFileSync(
      PID_FILE,
      `${JSON.stringify({ pid: child.pid, startMarker: processStartMarker(child.pid) })}\n`
    );
  }
  await waitForHealth(child.pid);
  await new DaemonClient(appUrl(), fetch, runtime).verifyRuntime(child.pid);
  console.log(`BranchBase started: ${await browserUrl(child.pid)}`);
};

const status = async (): Promise<void> => {
  const pid = readDashboardRecord(PID_FILE)?.pid;
  if (pid && processIsLive(pid)) {
    await new DaemonClient(appUrl(), fetch, runtime).verifyRuntime(pid);
    console.log(`BranchBase is running (pid ${pid})`);
    return;
  }
  console.log("BranchBase is stopped");
  process.exitCode = 1;
};

const stop = async (): Promise<void> => {
  const pid = readDashboardRecord(PID_FILE)?.pid;
  if (!(pid && processIsLive(pid))) {
    if (!development) {
      rmSync(PID_FILE, { force: true });
    }
    console.log("BranchBase is already stopped");
    return;
  }
  try {
    process.kill(pid, "SIGTERM");
  } catch {
    // The daemon may have exited after the liveness check.
  }
  if (development) {
    await pollUntil(() => !processIsLive(pid), {
      intervalMs: 100,
      message: "Development server is still shutting down.",
      timeoutMs: 15_000,
    });
  } else {
    rmSync(PID_FILE, { force: true });
  }
  console.log("BranchBase stopped");
};

try {
  if (command === "start") {
    await start();
  } else if (command === "status") {
    await status();
  } else if (command === "stop") {
    await stop();
  } else if (command === "dashboard") {
    await new DaemonClient(appUrl(), fetch, runtime).verifyRuntime();
    const url = await browserUrl(readDashboardRecord(PID_FILE)?.pid);
    openApp(url);
    console.log(url);
  } else {
    console.log(
      await runCli(
        cliArgs,
        new DaemonClient(
          command &&
            command !== "help" &&
            !cliArgs
              .slice(
                0,
                cliArgs.includes("--") ? cliArgs.indexOf("--") : cliArgs.length
              )
              .includes("--help")
            ? origin()
            : "",
          fetch,
          runtime
        ),
        process.cwd()
      )
    );
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
