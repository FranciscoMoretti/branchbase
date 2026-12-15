import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  parseRemoteInspection,
  terminalCommand,
} from "../adapters/host/remote-ssh";
import type { RemoteTransport, Tunnel } from "../adapters/host/remote-ssh";
import { remoteRequest, remoteSettings } from "../project/remote-contract";
import type {
  RemoteSnapshot,
  TerminalRequest,
} from "../project/remote-contract";
import { RemoteMachines } from "./remote-machines";

const settings = {
  host: "alex@cloud-pc",
  name: "Cloud PC",
  repositories: ["/code/app"],
};
const snapshot: RemoteSnapshot = {
  discovery: true,
  sessions: [{ command: "claude", id: "$0", name: "agent", path: "/code/app" }],
  tmux: true,
  worktrees: [
    {
      branch: "main",
      path: "/code/app",
      ports: [3000],
      repository: "/code/app",
    },
  ],
};
const channel = "f".repeat(32);
const fixture = () => {
  const dir = mkdtempSync(path.join(tmpdir(), "branchbase-machines-"));
  const events: string[] = [];
  const opened = (kind: string) => {
    const { promise, resolve } = Promise.withResolvers<null>();
    events.push(kind);
    return {
      close: () => {
        events.push(`close ${kind}`);
        resolve(null);
      },
      exited: promise,
    };
  };
  const transport: RemoteTransport = {
    attach: () => ({
      ...opened("terminal"),
      resize: (w, h) => events.push(`${w}x${h}`),
      write: (value) => events.push(value),
    }),
    forward: () => Promise.resolve(opened("preview")),
    inspect: () => Promise.resolve(snapshot),
  };
  const service = new RemoteMachines(dir, transport);
  return {
    cleanup: () => {
      service.close();
      rmSync(dir, { force: true, recursive: true });
    },
    dir,
    events,
    service,
    transport,
  };
};

test("read-only SSH inventory associates the closest worktree, handles missing tools and collapses panes", () => {
  const raw = [
    "branchbase-1\0",
    "worktree /code/app\0branch refs/heads/main\0\0worktree /code/app/sub\0branch refs/heads/nested\0\0",
    "\u0001\0",
    "tmux\n$0|agent|/code/app|claude\n$0|agent|/code/app|bash\n\0",
    "lsof\np8\ncnode\nn127.0.0.1:3000\np9\ncnode\nn*:4444\n\0",
    "p8\nn/code/app/sub/web\np9\nn/code/application\n\0done\0",
  ].join("");
  const info = parseRemoteInspection(raw, settings.repositories);
  expect(info.sessions).toEqual(snapshot.sessions);
  expect(info.worktrees.map((tree) => tree.ports)).toEqual([[], [3000]]);
  expect(parseRemoteInspection("branchbase-1\0\0\0done\0", [])).toEqual({
    discovery: false,
    sessions: [],
    tmux: false,
    worktrees: [],
  });
  expect(() => parseRemoteInspection("login banner", [])).toThrow(
    "Unexpected SSH"
  );
});

test("accepts SSH aliases, never flags, shell fragments, extra destinations or invalid ports", () => {
  for (const host of [
    "-V",
    "a b",
    "a;exit",
    "user@-host",
    "user@host:22",
    "cloud\nother",
  ]) {
    expect(remoteSettings.safeParse({ ...settings, host }).success).toBe(false);
  }
  expect(remoteSettings.parse(settings)).toEqual(settings);
  const preview = { action: "preview", id: crypto.randomUUID(), port: 3000 };
  expect(remoteRequest.safeParse({ ...preview, host: "other" }).success).toBe(
    false
  );
  for (const port of [22, -1, 65_536, "3000", 8000.5]) {
    expect(remoteRequest.safeParse({ ...preview, port }).success).toBe(false);
  }
  expect(terminalCommand({ path: "/repo/it's here" })).toStartWith(
    "cd '/repo/it'\\''s here' && exec tmux new-session -A"
  );
  expect(terminalCommand({ session: "$13" })).toBe(
    "exec tmux attach-session -t '$13'"
  );
});

test("saves only verified settings, scopes channels to observed targets and closes only local clients", async () => {
  const { dir, events, service, cleanup } = fixture();
  try {
    const {
      machines: [machine],
    } = await service.execute({ action: "save", settings });
    const { id } = machine;
    const file = path.join(dir, "machines.json");
    expect(JSON.parse(readFileSync(file, "utf-8"))).toEqual([
      { ...settings, id },
    ]);
    const second = new RemoteMachines(dir);
    const stored = await second.execute({ action: "list" });
    expect(stored.machines[0].snapshot).toBeUndefined();
    second.close();
    const preview = { action: "preview", id, port: 3000 } as const;
    const first = await service.execute(preview);
    expect(first.url).toStartWith("http://127.0.0.1:");
    const reused = await service.execute(preview);
    expect(reused.url).toBe(first.url);
    const request: TerminalRequest = {
      action: "attach",
      channel,
      cols: 100,
      id,
      rows: 30,
      target: { session: "$0" },
    };
    for (const target of [{ session: "$99" }, { path: "/elsewhere" }]) {
      expect(() => service.attach({ ...request, target }, () => {})).toThrow(
        "unavailable"
      );
    }
    service.attach(request, () => {});
    await service.execute({ action: "input", channel, data: "pwd" });
    await service.execute({ action: "resize", channel, cols: 90, rows: 24 });
    await service.execute({ action: "heartbeat", channel });
    await service.execute({ action: "disconnect", id });
    expect(events).toEqual([
      "preview",
      "terminal",
      "pwd",
      "90x24",
      "close terminal",
      "close preview",
    ]);
    await expect(
      service.execute({ action: "input", channel, data: "pwd" })
    ).rejects.toThrow("detached");
    await expect(service.execute(preview)).rejects.toThrow("Connect before");
    const removed = await service.execute({ action: "remove", id });
    expect(removed.machines).toHaveLength(0);
  } finally {
    cleanup();
  }
});

test("failed verification never overwrites a saved destination and late previews close on disconnect", async () => {
  const { transport, service, events, cleanup } = fixture();
  try {
    const {
      machines: [{ id }],
    } = await service.execute({ action: "save", settings });
    transport.inspect = () => Promise.reject(new Error("verification failed"));
    await expect(
      service.execute({
        action: "save",
        id,
        settings: { ...settings, host: "other" },
      })
    ).rejects.toThrow("verification failed");
    const saved = await service.execute({ action: "list" });
    expect(saved.machines[0].host).toBe(settings.host);
    const started = Promise.withResolvers<null>();
    const pending = Promise.withResolvers<Tunnel>();
    transport.forward = () => {
      started.resolve(null);
      return pending.promise;
    };
    const opening = service.execute({ action: "preview", id, port: 3000 });
    await started.promise;
    await service.execute({ action: "disconnect", id });
    pending.resolve({
      close: () => events.push("closed"),
      exited: Promise.resolve(),
    });
    await expect(opening).rejects.toThrow("disconnected");
    expect(events).toEqual(["closed"]);
  } finally {
    cleanup();
  }
});

test("retries a bind collision and restores the same named route after interrupted SSH", async () => {
  const { transport, dir, cleanup } = fixture();
  const routes = new Map<string, number>();
  const removed = Promise.withResolvers<null>();
  const secondRoute = Promise.withResolvers<null>();
  let published = 0;
  const service = new RemoteMachines(dir, transport, {
    activate: ({ hostname, port }) => {
      routes.set(hostname, port);
      published += 1;
      if (published === 2) {
        secondRoute.resolve(null);
      }
      return Promise.resolve();
    },
    deactivate: ({ hostname }) => {
      routes.delete(hostname);
      removed.resolve(null);
      return Promise.resolve();
    },
    observe: () => "active",
    url: (hostname) => `http://${hostname}:1355`,
  });
  let attempt = 0;
  const interrupted = Promise.withResolvers<null>();
  const restored = Promise.withResolvers<null>();
  let localPort = 0;
  transport.forward = (_host, _port, local) => {
    localPort = local;
    attempt += 1;
    if (attempt === 1) {
      return Promise.reject(new Error("Address already in use"));
    }
    const exit = attempt === 2 ? interrupted : restored;
    return Promise.resolve({
      close: () => exit.resolve(null),
      exited: exit.promise,
    });
  };
  try {
    const {
      machines: [{ id }],
    } = await service.execute({ action: "save", settings });
    const action = { action: "preview", id, port: 3000 } as const;
    const opened = await service.execute(action);
    expect(opened.url).toBe(
      `http://cloud-pc-3000-${id.slice(0, 8)}.preview.localhost:1355`
    );
    expect(attempt).toBe(2);
    interrupted.resolve(null);
    await removed.promise;
    expect(routes.size).toBe(0);
    await secondRoute.promise;
    expect(attempt).toBe(3);
    expect([...routes.values()]).toEqual([localPort]);
    const reopened = await service.execute(action);
    expect(reopened.url).toBe(opened.url);
    await service.execute({ action: "disconnect", id });
    expect(routes.size).toBe(0);
  } finally {
    service.close();
    cleanup();
  }
});

test("Claude attach requires live inventory on the selected machine and clears on disconnect", async () => {
  const { transport, dir, cleanup } = fixture();
  const service = new RemoteMachines(dir, transport, undefined, () =>
    Promise.resolve([
      {
        backgroundId: "bba1",
        cwd: "/repo",
        key: "a",
        kind: "background",
        startedAt: 123,
        state: "attention",
      },
    ])
  );
  try {
    const {
      machines: [{ id }],
    } = await service.execute({ action: "save", settings });
    const request: TerminalRequest = {
      action: "attach",
      channel,
      cols: 90,
      id,
      rows: 20,
      target: { claude: "bba1" },
    };
    const attach = () => service.attach(request, () => {});
    expect(attach).toThrow("unavailable");
    await service.execute({ action: "agents" });
    expect(attach).toThrow("unavailable");
    await service.execute({ action: "agents", id });
    expect(() =>
      service.attach({ ...request, target: { claude: "anything" } }, () => {})
    ).toThrow("unavailable");
    expect(
      remoteRequest.safeParse({ ...request, target: { claude: "-h" } }).success
    ).toBe(false);
    expect(
      remoteRequest.safeParse({ ...request, target: { pane: "%1; exit" } })
        .success
    ).toBe(false);
    attach();
    await service.execute({ action: "disconnect", id });
    await service.execute({ action: "connect", id });
    expect(attach).toThrow("unavailable");
  } finally {
    service.close();
    cleanup();
  }
});

test("concurrent tabs share one Claude inspection and retry after a failure", async () => {
  const { transport, dir, cleanup } = fixture();
  let calls = 0;
  const first = Promise.withResolvers<never>();
  const service = new RemoteMachines(dir, transport, undefined, () => {
    calls += 1;
    return calls === 1 ? first.promise : Promise.resolve([]);
  });
  try {
    const {
      machines: [{ id }],
    } = await service.execute({ action: "save", settings });
    const load = () => service.execute({ action: "agents", id });
    const pending = Promise.allSettled([load(), load()]);
    expect(calls).toBe(1);
    first.reject(new Error("SSH unavailable"));
    const results = await pending;
    expect(results.map((row) => row.status)).toEqual(["rejected", "rejected"]);
    const retried = await load();
    expect(retried.agents).toEqual([]);
    expect(calls).toBe(2);
    const local = () => service.execute({ action: "agents" });
    await Promise.all([local(), local(), load()]);
    expect(calls).toBe(4);
  } finally {
    service.close();
    cleanup();
  }
});

test("live terminal IDs are scoped to one attachment and do not disclose the control channel", async () => {
  const { service, events, cleanup } = fixture();
  try {
    const saved = await service.execute({ action: "save", settings });
    const [{ id }] = saved.machines;
    const attach: TerminalRequest = {
      action: "attach",
      channel,
      cols: 80,
      id,
      rows: 24,
      target: { session: "$0" },
    };
    expect(() =>
      service.attach({ ...attach, target: { repoPath: "/repo" } }, () => {})
    ).toThrow("unavailable");
    expect(() => service.attach({ ...attach, id: "local" }, () => {})).toThrow(
      "registered"
    );
    const first = service.attach(attach, () => {});
    const next = service.attach(
      { ...attach, channel: "a".repeat(32) },
      () => {}
    );
    const view = await service.execute({ action: "list" });
    expect(first.terminalId).not.toBe(next.terminalId);
    expect(view.terminals).toHaveLength(2);
    expect(JSON.stringify(view.terminals)).not.toContain(channel);
    const send = {
      action: "send-line",
      line: "printf 'hello'",
      terminalId: first.terminalId,
    } as const;
    for (const line of ["", "a\rb", "a\nb", "\u001B", "a".repeat(4097)]) {
      expect(remoteRequest.safeParse({ ...send, line }).success).toBe(false);
    }
    await service.execute(send);
    await service.execute({ action: "detach", channel });
    await expect(service.execute(send)).rejects.toThrow("unavailable");
    expect(events.filter((item) => item.includes("hello"))).toEqual([
      "printf 'hello'\r",
    ]);
  } finally {
    cleanup();
  }
});

test("local shell uses only the resolved checkout and exits with the connection", async () => {
  const { dir, transport, cleanup } = fixture();
  const service = new RemoteMachines(
    dir,
    transport,
    undefined,
    undefined,
    (repo, id) => {
      if (repo !== "/registered" || id !== "known") {
        throw new Error("Unknown worktree");
      }
      return dir;
    }
  );
  const attach: TerminalRequest = {
    action: "attach",
    channel,
    cols: 80,
    id: "local",
    rows: 24,
    target: { repoPath: "/registered", worktreeId: "known" },
  };
  try {
    expect(() =>
      service.attach(
        { ...attach, target: { repoPath: "/elsewhere" } },
        () => {}
      )
    ).toThrow("Unknown worktree");
    const ready = Promise.withResolvers<null>();
    const terminal = service.attach(attach, () => ready.resolve(null));
    await ready.promise;
    await service.execute({
      action: "send-line",
      line: "printf 'hello ✓' > output && exit",
      terminalId: terminal.terminalId,
    });
    await terminal.exited;
    expect(readFileSync(path.join(dir, "output"), "utf-8")).toBe("hello ✓");
    const view = await service.execute({ action: "list" });
    expect(view.terminals).toEqual([]);
  } finally {
    service.close();
    cleanup();
  }
});
