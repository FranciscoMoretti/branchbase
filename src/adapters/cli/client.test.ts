import { expect, test } from "bun:test";

import { RUNTIME_HEADER } from "../host/runtime-identity";
import { DaemonClient } from "./client";
import { runCli } from "./run";

const runtime = {
  buildId: "cli-test",
  installationPath: "/test",
  version: "test",
};
const applicationPath = (url: URL): string =>
  url.pathname.replace(`/api/runtime/${runtime.buildId}`, "/api");
const statusFixture = {
  cleanupAppGroups: [],
  configuration: { error: null, state: "unconfigured" },
  issues: [],
  observation: null,
  repoName: "project",
  repoPath: "/code/project",
  retainedCleanupTargets: [],
  updatedAt: "2026-12-14",
  workspace: null,
  worktrees: [],
};
const health = () =>
  Response.json({ ok: true, pid: 123, runtime, service: "branchbase" });

test("CLI validates commands before transport and sends the daemon session", async () => {
  const calls: string[] = [];
  const client = new DaemonClient(
    "http://localhost:3999",
    (url, init) => {
      calls.push(applicationPath(url));
      if (applicationPath(url) === "/api/health") {
        return Promise.resolve(health());
      }
      expect(new Headers(init?.headers).get(RUNTIME_HEADER)).toBe(
        runtime.buildId
      );
      if (applicationPath(url) === "/api/session") {
        return Promise.resolve(Response.json({ token: "test-session" }));
      }
      expect(new Headers(init?.headers).get("x-branchbase-token")).toBe(
        "test-session"
      );
      expect(init?.method).toBe("POST");
      return Promise.resolve(
        Response.json({
          command: "clear-logs",
          message: "Logs cleared",
          ok: true,
        })
      );
    },
    runtime
  );
  await expect(
    runCli(["execute", "start-apps", "--input", "{}"], client, "/repo")
  ).rejects.toThrow();
  expect(calls).toEqual([]);
  expect(
    await runCli(
      [
        "execute",
        "clear-logs",
        "--input",
        JSON.stringify({
          appGroupName: "development",
          repoPath: "/repo",
          worktreeId: "main",
        }),
      ],
      client,
      "/repo"
    )
  ).toBe("Logs cleared");
  expect(calls).toEqual([
    "/api/health",
    "/api/session",
    "/api/commands/clear-logs",
  ]);
});

test("CLI project status uses the same headless status query and defaults to cwd", async () => {
  const client = new DaemonClient(
    "http://localhost:3999",
    (url) => {
      if (applicationPath(url) === "/api/health") {
        return Promise.resolve(health());
      }
      expect(applicationPath(url)).toBe("/api/project-status");
      expect(url.searchParams.get("repoPath")).toBe("/code/project");
      return Promise.resolve(Response.json(statusFixture));
    },
    runtime
  );
  const output = await runCli(
    ["project", "status", "--json"],
    client,
    "/code/project"
  );
  expect(JSON.parse(output)).toEqual(statusFixture);
});

test("CLI never replays a command after an ambiguous connection failure", async () => {
  let posts = 0;
  const client = new DaemonClient(
    "http://localhost:3999",
    (url) => {
      if (applicationPath(url) === "/api/health") {
        return Promise.resolve(health());
      }
      if (applicationPath(url) === "/api/session") {
        return Promise.resolve(Response.json({ token: "test-session" }));
      }
      posts += 1;
      return Promise.reject(new Error("Connection lost"));
    },
    runtime
  );
  await expect(
    client.sdk.execute("scan-development-folders", {})
  ).rejects.toThrow("Connection lost");
  expect(posts).toBe(1);
});

test.each([
  [".", "/code/project"],
  ["../other", "/code/other"],
  ["/different/project", "/different/project"],
])(
  "CLI resolves repository path %s for status and logs",
  async (repo, expected) => {
    const paths: string[] = [];
    const client = new DaemonClient(
      "http://localhost:3999",
      (url) => {
        if (applicationPath(url) === "/api/health") {
          return Promise.resolve(health());
        }
        expect(url.searchParams.get("repoPath")).toBe(expected);
        paths.push(applicationPath(url));
        return Promise.resolve(
          Response.json(
            applicationPath(url) === "/api/project-status"
              ? statusFixture
              : { lines: [] }
          )
        );
      },
      runtime
    );
    await runCli(
      ["project", "status", "--repo", repo],
      client,
      "/code/project"
    );
    await runCli(
      ["logs", "--repo", repo, "--worktree", "main", "--group", "app"],
      client,
      "/code/project"
    );
    expect(paths).toEqual(["/api/project-status", "/api/logs"]);
  }
);

test("CLI preserves multiline plain-text logs and structured JSON logs", async () => {
  const lines = ["first", "second"];
  const client = new DaemonClient(
    "http://localhost:3999",
    (url) =>
      Promise.resolve(
        applicationPath(url) === "/api/health"
          ? health()
          : Response.json({ lines })
      ),
    runtime
  );
  const args = ["logs", "--worktree", "main", "--group", "app"];
  expect(await runCli(args, client, "/repo")).toBe("first\nsecond");
  expect(
    JSON.parse(await runCli([...args, "--json"], client, "/repo"))
  ).toEqual({
    lines,
  });
});

test.each([
  undefined,
  { ...runtime, buildId: "older-build" },
  { ...runtime, installationPath: "/different/installation" },
])(
  "CLI blocks queries and mutations for a mismatched or legacy daemon (%j)",
  async (daemonRuntime) => {
    const calls: string[] = [];
    const client = new DaemonClient(
      "http://localhost:3999",
      (url) => {
        calls.push(applicationPath(url));
        return Promise.resolve(
          Response.json({
            ok: true,
            pid: 123,
            runtime: daemonRuntime,
            service: "branchbase",
          })
        );
      },
      runtime
    );
    await expect(client.sdk.query("projects", {})).rejects.toThrow(
      "bbase daemon stop"
    );
    await expect(
      client.sdk.execute("scan-development-folders", {})
    ).rejects.toThrow("bbase daemon start");
    expect(calls).toEqual(["/api/health", "/api/health"]);
  }
);

test("CLI verifies the recorded PID and rejects a different service", async () => {
  const client = new DaemonClient(
    "http://localhost:3999",
    () => Promise.resolve(health()),
    runtime
  );
  await expect(client.verifyRuntime(456)).rejects.toThrow(
    "not recorded PID 456"
  );
  await client.verifyRuntime(123);
  const foreign = new DaemonClient(
    "http://localhost:3999",
    () =>
      Promise.resolve(
        Response.json({ ok: true, pid: 123, runtime, service: "other" })
      ),
    runtime
  );
  await expect(foreign.sdk.query("projects", {})).rejects.toThrow(
    "not a healthy BranchBase daemon"
  );
});

test("CLI rechecks identity when a daemon changes between requests", async () => {
  let healthChecks = 0;
  const client = new DaemonClient(
    "http://localhost:3999",
    (url) => {
      if (applicationPath(url) === "/api/health") {
        healthChecks += 1;
        return Promise.resolve(
          healthChecks === 1
            ? health()
            : Response.json({ ok: true, pid: 123, service: "branchbase" })
        );
      }
      return Promise.resolve(Response.json({ projects: [] }));
    },
    runtime
  );
  await client.sdk.query("projects", {});
  await expect(client.sdk.query("projects", {})).rejects.toThrow(
    "CLI/daemon build mismatch"
  );
  expect(healthChecks).toBe(2);
});

test("CLI help works without contacting the daemon", async () => {
  const client = new DaemonClient(
    "http://localhost:3999",
    () => {
      throw new Error("Help must remain offline");
    },
    runtime
  );
  expect(await runCli(["help"], client, "/repo")).toContain(
    "branchbase daemon"
  );
});

test.each(["query", "command"])(
  "CLI %s cannot reach a legacy daemon that replaces the checked build",
  async (operation) => {
    const requests: string[] = [];
    const client = new DaemonClient(
      "http://localhost:3999",
      (url) => {
        requests.push(url.pathname);
        if (url.pathname === "/api/health") {
          return Promise.resolve(health());
        }
        // Legacy servers only recognize the original /api routes. Their fallback is 404.
        if (url.pathname.startsWith("/api/runtime/")) {
          return Promise.resolve(
            Response.json({ error: "Not found" }, { status: 404 })
          );
        }
        throw new Error("An application request reached the legacy API");
      },
      runtime
    );
    const result =
      operation === "query"
        ? client.sdk.query("projects", {})
        : client.sdk.execute("scan-development-folders", {});
    await expect(result).rejects.toThrow("Not found");
    expect(requests).toEqual([
      "/api/health",
      `/api/runtime/${runtime.buildId}/${operation === "query" ? "projects" : "session"}`,
    ]);
  }
);

test("CLI reports a daemon that is unavailable without rewriting the transport error", async () => {
  const client = new DaemonClient(
    "http://127.0.0.1:3999",
    () => Promise.reject(new Error("Failed to connect to daemon")),
    runtime
  );
  await expect(runCli(["project", "list"], client, "/repo")).rejects.toThrow(
    "Failed to connect to daemon"
  );
});

test("exec passes resolved bindings to a real command and releases its reservation on failure", async () => {
  const calls: string[] = [];
  const client = new DaemonClient(
    "http://localhost:3999",
    (url, init) => {
      calls.push(applicationPath(url));
      if (applicationPath(url) === "/api/health") {
        return Promise.resolve(health());
      }
      if (applicationPath(url) === "/api/session") {
        return Promise.resolve(Response.json({ token: "test-session" }));
      }
      if (applicationPath(url) === "/api/commands/resource-command-context") {
        expect(JSON.parse(String(init?.body))).toEqual({
          appGroupName: "app",
          repoPath: "/code/project",
          worktreeId: "main",
        });
        return Promise.resolve(
          Response.json({
            cwd: process.cwd(),
            env: { SELECTED_DATABASE: "core-api-1" },
            inputs: {},
            leaseId: "manual-consumer",
          })
        );
      }
      expect(JSON.parse(String(init?.body))).toEqual({
        leaseId: "manual-consumer",
      });
      return Promise.resolve(
        Response.json({
          command: "release-command-context",
          message: "Released",
          ok: true,
        })
      );
    },
    runtime
  );
  await expect(
    runCli(
      [
        "exec",
        "--worktree",
        "main",
        "--group",
        "app",
        "--",
        process.execPath,
        "-e",
        "process.exit(process.env.SELECTED_DATABASE === 'core-api-1' ? 7 : 9)",
      ],
      client,
      "/code/project"
    )
  ).rejects.toThrow("Command exited with 7");
  expect(calls).toEqual([
    "/api/health",
    "/api/session",
    "/api/commands/resource-command-context",
    "/api/health",
    "/api/session",
    "/api/commands/release-command-context",
  ]);
});

test("terminal commands share session, origin and runtime checks and do not replay input", async () => {
  const terminalId = "abcd12345678";
  const requests: unknown[] = [];
  const client = new DaemonClient(
    "http://127.0.0.1:3999",
    (url, init) => {
      if (applicationPath(url) === "/api/health") {
        return Promise.resolve(health());
      }
      if (applicationPath(url) === "/api/session") {
        return Promise.resolve(Response.json({ token: "cli-token" }));
      }
      expect(applicationPath(url)).toBe("/api/remote");
      expect(init?.method).toBe("POST");
      expect(init?.redirect).toBe("error");
      const headers = new Headers(init?.headers);
      expect(headers.get("x-branchbase-token")).toBe("cli-token");
      expect(headers.get("origin")).toBe(url.origin);
      expect(headers.get(RUNTIME_HEADER)).toBe(runtime.buildId);
      const body = JSON.parse(String(init?.body));
      requests.push(body);
      if (body.action === "send-line") {
        return Promise.reject(new Error("Connection lost"));
      }
      return Promise.resolve(
        Response.json({
          machines: [],
          terminals: [
            { host: "This Mac", target: { path: "/repo" }, terminalId },
          ],
        })
      );
    },
    runtime
  );
  const cli = (...args: string[]) =>
    runCli(["terminal", ...args], client, "/repo");
  expect(await cli("list")).toBe(`${terminalId}\tThis Mac\t/repo`);
  await expect(cli("send", terminalId, "--", "pwd\nexit")).rejects.toThrow();
  await expect(
    cli("send", terminalId, "--", "echo 'hello world'")
  ).rejects.toThrow("Connection lost");
  expect(requests).toEqual([
    { action: "list" },
    { action: "send-line", line: "echo 'hello world'", terminalId },
  ]);
});
