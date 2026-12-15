import { expect, test } from "bun:test";

import { operations } from "../../sdk";
import { DaemonClient } from "./client";
import { commandRoutes, queryRoutes, remoteRoutes } from "./routes";
import { runCli, CLI_HELP } from "./run";

const keys = (value: object) => Object.keys(value).toSorted();
const reply = (body: unknown) => Promise.resolve(Response.json(body));
const runtime = {
  buildId: "cli-test",
  installationPath: "/test",
  version: "test",
};
const settings = {
  host: "sdk-linux",
  name: "Cloud",
  repositories: ["/remote"],
};
const id = "11111111-1111-4111-8111-111111111111";

test("every registered operation has an advertised, reachable CLI route", async () => {
  expect(keys(commandRoutes)).toEqual(keys(operations.commands.input));
  expect(keys(commandRoutes)).toEqual(keys(operations.commands.result));
  expect(keys(queryRoutes)).toEqual(keys(operations.queries));
  const actions = operations.remote.input.options.flatMap(
    ({ shape: { action } }): string[] =>
      "options" in action ? action.options : [action.value]
  );
  expect(keys(remoteRoutes)).toEqual(actions.toSorted());
  expect(
    Object.entries(remoteRoutes)
      .filter(([, route]) => route === "terminal")
      .map(([name]) => name)
      .toSorted()
  ).toEqual(["attach", "detach", "heartbeat", "input", "resize"]);
  const routes = [
    ...Object.values(commandRoutes),
    ...Object.values(queryRoutes),
    ...new Set(Object.values(remoteRoutes)),
    "terminal list",
  ];
  expect(new Set(routes).size).toBe(routes.length);
  const client = new DaemonClient(
    "",
    () => {
      throw new Error("Help contacted daemon");
    },
    runtime
  );
  await Promise.all(
    routes.map(async (route) => {
      expect(CLI_HELP).toContain(route);
      const help = await runCli(
        [...route.split(" "), "--help"],
        client,
        "/repo"
      );
      expect(
        help.trim().startsWith(route) || help.includes(`branchbase ${route}`)
      ).toBe(true);
    })
  );
});

const fixture = () => {
  const requests: unknown[] = [];
  const client = new DaemonClient(
    "http://localhost:3999",
    (url, init) => {
      if (url.pathname.endsWith("/health")) {
        return reply({ ok: true, pid: 1, runtime, service: "branchbase" });
      }
      if (url.pathname.endsWith("/session")) {
        return reply({ token: "fixture" });
      }
      const body = JSON.parse(String(init?.body));
      requests.push(body);
      if (url.pathname.endsWith("/remote")) {
        return reply({
          machines: [{ ...settings, id, previews: [] }],
          url: "http://preview.local",
        });
      }
      expect(url.pathname.endsWith("/commands/create-worktree")).toBe(true);
      return reply({
        command: "create-worktree",
        message: "Created",
        ok: true,
      });
    },
    runtime
  );
  return {
    requests,
    run: (...args: string[]) => runCli(args, client, "/repo"),
  };
};
test("named commands and execute send identical validated SDK payloads", async () => {
  const { requests, run } = fixture();
  const input = {
    branch: "abc",
    createBranch: true,
    folderName: "feature",
    repoPath: "/repo",
  };
  await expect(run("worktree", "create", "--bad")).rejects.toThrow();
  expect(requests).toEqual([]);
  expect(
    await run(
      "worktree",
      "create",
      "--repo",
      ".",
      "--branch",
      "abc",
      "--create-branch",
      "true",
      "--folder-name",
      "feature"
    )
  ).toBe("Created");
  expect(
    JSON.parse(
      await run(
        "execute",
        "create-worktree",
        "--input",
        JSON.stringify(input),
        "--json"
      )
    ).ok
  ).toBe(true);
  expect(requests).toEqual([input, input]);
});
test("machine, Claude and preview routes resolve saved targets and preserve settings", async () => {
  const { requests, run } = fixture();
  await run(
    "machine",
    "save",
    "--name",
    "Cloud",
    "--host",
    "sdk-linux",
    "--repo",
    "/remote"
  );
  await run("machine", "save", "--machine", "Cloud", "--name", "Edited");
  await run("claude", "list", "--machine", "Cloud");
  expect(
    await run("preview", "open", "--machine", "sdk-linux", "--port", "3123")
  ).toBe("http://preview.local");
  await run("terminal", "send", "abcdef123456", "--", "--help");
  expect(requests).toEqual([
    { action: "save", settings },
    { action: "list" },
    { action: "save", id, settings: { ...settings, name: "Edited" } },
    { action: "list" },
    { action: "agents", id },
    { action: "list" },
    { action: "preview", id, port: 3123 },
    { action: "send-line", line: "--help", terminalId: "abcdef123456" },
  ]);
});
