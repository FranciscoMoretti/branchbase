import { createHash } from "node:crypto";
import {
  existsSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import pathModule from "node:path";

import { delay } from "./polling";
import { processStartMarker } from "./process-inspection";

export const developmentDirectory = (appRoot: string, home = homedir()) => {
  const id = createHash("sha256")
    .update(realpathSync(appRoot))
    .digest("hex")
    .slice(0, 16);
  return pathModule.join(home, ".branchbase", "development", id);
};

// The source-only entry is excluded from npm's files list. Never infer the
// environment from cwd, which is often the repository being managed.
export const isDevelopmentCheckout = (appRoot: string) =>
  existsSync(pathModule.join(appRoot, "dev/server.ts"));

export const dashboardProfile = (appRoot: string, home = homedir()) => {
  const development = isDevelopmentCheckout(appRoot);
  const directory = development
    ? developmentDirectory(appRoot, home)
    : pathModule.join(home, ".branchbase");
  return {
    development,
    directory,
    entry: development ? "dev/server.ts" : "src/daemon/main.ts",
    pidFile: pathModule.join(directory, "server.pid"),
  };
};

export const readDashboardRecord = (file: string) => {
  try {
    const { pid, port, startMarker } = JSON.parse(readFileSync(file, "utf-8"));
    if (
      typeof pid === "number" &&
      Number.isInteger(pid) &&
      pid > 0 &&
      typeof startMarker === "string" &&
      startMarker &&
      processStartMarker(pid) === startMarker
    ) {
      return {
        pid,
        port:
          typeof port === "number" &&
          Number.isInteger(port) &&
          port > 0 &&
          port <= 65_535
            ? port
            : undefined,
      };
    }
  } catch {
    // An absent, stale or invalid record cannot identify a running server.
  }
  return null;
};

// Only the owner of the checkout's exclusive session may publish or remove it.
export const publishDevelopmentDashboard = (directory: string, url: string) => {
  const file = pathModule.join(directory, "server.pid");
  const record = {
    pid: process.pid,
    port: Number(new URL(url).port),
    startMarker: processStartMarker(process.pid),
  };
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(record), { mode: 0o600 });
  renameSync(temporary, file);
  return () => rmSync(file, { force: true });
};

// Only advertise a custom origin if this Mac maps it to loopback and
// Portless confirms that it routes to this exact dashboard.
export const dashboardUrl = async (
  direct: string,
  development: boolean,
  pid: number | undefined
): Promise<string> => {
  if (process.platform !== "darwin" || !pid) {
    return direct;
  }
  const host = development ? "dev.branchbase.local" : "branchbase.local";
  try {
    const entries = readFileSync("/etc/hosts", "utf-8")
      .split("\n")
      .map((line) => line.split("#")[0].trim().split(/\s+/u))
      .filter(([, ...names]) => names.includes(host));
    if (
      !entries.length ||
      entries.some(([ip]) => ip !== "127.0.0.1" && ip !== "::1")
    ) {
      return direct;
    }
    const signal = AbortSignal.timeout(1200);
    const probe = () =>
      fetch("http://127.0.0.1/api/health", {
        headers: { host },
        redirect: "error",
        signal,
      });
    let response = await probe();
    // A new route may still be registering immediately after listen().
    if (response.status === 404 && response.headers.has("x-portless")) {
      await response.body?.cancel();
      await delay(400);
      response = await probe();
    }
    if (response.ok && response.headers.has("x-portless")) {
      const data = (await response.json()) as {
        pid?: number;
        service?: string;
      };
      if (data.service === "branchbase" && data.pid === pid) {
        return `http://${host}/`;
      }
    }
  } catch {
    // An optional alias should never prevent a direct connection.
  }
  return direct;
};
