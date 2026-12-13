import pathModule from "node:path";

import { dashboardProfile } from "../adapters/host/dashboard-profile";
import {
  assertRuntimeUnchanged,
  readRuntimeIdentity,
} from "../adapters/host/runtime-identity";

const appRoot = pathModule.dirname(pathModule.dirname(import.meta.dirname));
if (dashboardProfile(appRoot).development) {
  throw new Error("Run bun run dev from a source checkout.");
}
const runtime = readRuntimeIdentity(appRoot);
const { createDaemon } = await import("./bootstrap");
const server = await createDaemon({
  appRoot,
  ...(process.env.BRANCHBASE_CODEX_CONTROL_DIR
    ? { codexControlDirectory: process.env.BRANCHBASE_CODEX_CONTROL_DIR }
    : {}),
  development: false,
  host: "127.0.0.1",
  port: Number(process.env.BRANCHBASE_PORT ?? 3999),
  runtime,
});

try {
  assertRuntimeUnchanged(runtime);
  console.log(`BranchBase: ${await server.listen()}`);
} catch (error) {
  await server.close();
  throw error;
}

const closeOnSignal = async (): Promise<void> => {
  try {
    await server.close();
  } catch {
    process.exitCode = 1;
  }
};

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void closeOnSignal();
  });
}
