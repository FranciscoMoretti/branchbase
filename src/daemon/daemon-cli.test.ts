import { expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import pathModule from "node:path";

import { developmentDirectory } from "../adapters/host/dashboard-profile";
import { processStartMarker } from "../adapters/host/process-inspection";
import { readRuntimeIdentity } from "../adapters/host/runtime-identity";

test.each(["matching", "mismatched", "legacy"])(
  "daemon start and status verify a %s live daemon without replacing it",
  async (mode) => {
    const homeDirectory = mkdtempSync(
      pathModule.join(tmpdir(), "branchbase-cli-identity-")
    );
    const controlDirectory = developmentDirectory(
      pathModule.resolve(import.meta.dirname, "../.."),
      homeDirectory
    );
    mkdirSync(controlDirectory, { recursive: true });
    const pidFile = pathModule.join(controlDirectory, "server.pid");
    const runtime = readRuntimeIdentity();
    const server = Bun.serve({
      fetch: () =>
        Response.json({
          ok: true,
          pid: process.pid,
          runtime:
            mode === "legacy"
              ? undefined
              : {
                  ...runtime,
                  buildId: mode === "matching" ? runtime.buildId : "old-build",
                },
          service: "branchbase",
        }),
      hostname: "127.0.0.1",
      port: 0,
    });
    const record = JSON.stringify({
      pid: process.pid,
      port: server.port,
      startMarker: processStartMarker(process.pid),
    });
    writeFileSync(pidFile, record);
    const invoke = async (command: string) => {
      const child = Bun.spawn(
        [
          process.execPath,
          pathModule.resolve(import.meta.dirname, "../../scripts/daemon.ts"),
          "daemon",
          command,
        ],
        {
          env: {
            ...process.env,
            BRANCHBASE_PORT: "3999",
            HOME: homeDirectory,
          },
          stderr: "pipe",
          stdout: "pipe",
        }
      );
      const [code, stdout, stderr] = await Promise.all([
        child.exited,
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
      ]);
      return { code, stderr, stdout };
    };
    try {
      const results = await Promise.all([invoke("start"), invoke("status")]);
      for (const result of results) {
        expect(result.code).toBe(mode === "matching" ? 0 : 1);
        if (mode === "matching") {
          expect(result.stdout).toContain("running");
          expect(result.stderr).toBe("");
        } else {
          expect(result.stdout).toBe("");
          expect(result.stderr).toContain("CLI/daemon build mismatch");
          expect(result.stderr).not.toContain("bbase daemon stop");
          expect(result.stderr).toContain("bun run daemon:stop");
          expect(result.stderr).toContain("bun run daemon:start");
        }
      }
      expect(readFileSync(pidFile, "utf-8")).toBe(record);
    } finally {
      await server.stop(true);
      rmSync(homeDirectory, { force: true, recursive: true });
    }
  },
  // This includes the fixture's cold fingerprint plus two real CLI processes,
  // each checking the installed dependency tree before and after loading modules.
  // Keep an integration-test budget for cold filesystem reads on macOS CI.
  60_000
);

test("checkout stop cannot signal a production daemon or erase its record", async () => {
  const home = mkdtempSync(pathModule.join(tmpdir(), "branchbase-stop-"));
  const root = pathModule.join(home, ".branchbase");
  const pidFile = pathModule.join(root, "server.pid");
  const production = Bun.spawn([
    process.execPath,
    "-e",
    "setInterval(() => {}, 1000)",
  ]);
  try {
    mkdirSync(root);
    const record = JSON.stringify({
      pid: production.pid,
      startMarker: processStartMarker(production.pid),
    });
    writeFileSync(pidFile, record);
    const stop = Bun.spawn(
      [
        process.execPath,
        pathModule.resolve(import.meta.dirname, "../../scripts/daemon.ts"),
        "stop",
      ],
      { env: { ...process.env, HOME: home }, stdout: "pipe" }
    );
    expect(await stop.exited).toBe(0);
    expect(await new Response(stop.stdout).text()).toContain("already stopped");
    expect(readFileSync(pidFile, "utf-8")).toBe(record);
    expect(production.exitCode).toBeNull();
  } finally {
    production.kill();
    await production.exited;
    rmSync(home, { force: true, recursive: true });
  }
});
