import { randomUUID } from "node:crypto";
import path from "node:path";

import { inspectClaudeAgents } from "../adapters/host/claude-agents";
import { openWorktreeShell } from "../adapters/host/interactive-terminal";
import { sshTransport } from "../adapters/host/remote-ssh";
import type {
  RemoteTerminal,
  RemoteTransport,
  Tunnel,
} from "../adapters/host/remote-ssh";
import { readJsonFile, writeJsonFile } from "../adapters/persistence/json-file";
import type { LocalRoutingEngine } from "../adapters/routing/portless";
import { remoteMachine } from "../project/remote-contract";
import type {
  ClaudeSession,
  LiveTerminal,
  RemoteMachine,
  RemoteRequest,
  RemoteResult,
  RemoteSnapshot,
  TerminalRequest,
} from "../project/remote-contract";
import { RemotePreview } from "./remote-preview";

const onExit = async (channel: Tunnel, cleanup: () => void) => {
  try {
    await channel.exited;
  } catch {
    // Failed connections release the same resources as normal exits.
  } finally {
    cleanup();
  }
};
const allowedTarget = (
  live: LiveMachine,
  target: TerminalRequest["target"]
) => {
  if ("claude" in target || "pane" in target) {
    if (!live.agents || Date.now() - live.agents.time > 30_000) {
      return false;
    }
    return live.agents.list.some((a) =>
      "claude" in target
        ? a.backgroundId === target.claude
        : a.pane === target.pane
    );
  }
  if ("repoPath" in target || !live.snapshot.tmux) {
    return false;
  }
  return "session" in target
    ? live.snapshot.sessions.some((s) => s.id === target.session)
    : live.snapshot.worktrees.some((t) => t.path === target.path);
};
interface AgentSource {
  agentInspection?: Promise<ClaudeSession[]>;
}
interface LiveMachine extends AgentSource {
  agents?: { list: ClaudeSession[]; time: number };
  snapshot: RemoteSnapshot;
  previews: Map<number, RemotePreview>;
  retrying?: boolean;
  timer?: ReturnType<typeof setTimeout>;
  opening: Map<number, RemotePreview>;
}
export class RemoteMachines {
  private readonly file: string;
  private readonly transport: RemoteTransport;
  private readonly connections = new Map<string, LiveMachine>();
  private readonly channels = new Map<
    string,
    {
      id: string;
      terminal: RemoteTerminal;
      info: LiveTerminal;
      lease: ReturnType<typeof setTimeout>;
    }
  >();
  private readonly pending = new Map<string, symbol>();
  private closed = false;
  private readonly routing?: LocalRoutingEngine;
  private readonly directoryFor?: (
    repoPath: string,
    worktreeId?: string
  ) => string;
  private readonly local: AgentSource = {};
  private readonly inspectAgents: typeof inspectClaudeAgents;
  constructor(
    directory: string,
    transport: RemoteTransport = sshTransport,
    routing?: LocalRoutingEngine,
    inspectAgents = inspectClaudeAgents,
    directoryFor?: (repoPath: string, worktreeId?: string) => string
  ) {
    this.directoryFor = directoryFor;
    this.inspectAgents = inspectAgents;
    this.routing = routing;
    this.file = path.join(directory, "machines.json");
    this.transport = transport;
  }
  private saved(): RemoteMachine[] {
    return remoteMachine.array().parse(readJsonFile(this.file) ?? []);
  }
  private machine(id: string) {
    const machine = this.saved().find((item) => item.id === id);
    if (!machine) {
      throw new Error("Unknown machine");
    }
    return machine;
  }
  private result(selected?: string, url?: string): RemoteResult {
    return {
      machines: this.saved().map((machine) => {
        const live = this.connections.get(machine.id);
        return {
          ...machine,
          previews: Array.from(live?.previews ?? [], ([port, tunnel]) => ({
            port,
            reconnecting: tunnel.reconnecting,
            url: tunnel.url,
          })),
          reconnecting: live?.retrying,
          snapshot: live?.snapshot,
        };
      }),
      selected,
      terminals: Array.from(this.channels.values(), (entry) => entry.info),
      url,
    };
  }
  private disconnect(id: string) {
    this.pending.delete(id);
    for (const [channel, item] of this.channels) {
      if (item.id === id) {
        this.channels.delete(channel);
        clearTimeout(item.lease);
        item.terminal.close();
      }
    }
    const live = this.connections.get(id);
    this.connections.delete(id);
    clearTimeout(live?.timer);
    for (const preview of live?.opening.values() ?? []) {
      void preview.close();
    }
    return Promise.all(
      Array.from(live?.previews.values() ?? [], (preview) => preview.close())
    );
  }
  close() {
    this.closed = true;
    this.pending.clear();
    void this.disconnect("local");
    for (const id of this.connections.keys()) {
      void this.disconnect(id);
    }
  }
  private refresh(machine: RemoteMachine, live: LiveMachine, failures = 0) {
    if (this.connections.get(machine.id) !== live) {
      return;
    }
    clearTimeout(live.timer);
    live.retrying = failures > 0;
    live.timer = setTimeout(
      async () => {
        if (this.pending.has(machine.id)) {
          this.refresh(machine, live, failures);
          return;
        }
        // A manual refresh, edit or disconnect supersedes background polling.
        const previous = live.snapshot;
        try {
          const snapshot = await this.transport.inspect(machine);
          if (
            this.connections.get(machine.id) !== live ||
            live.snapshot !== previous
          ) {
            return;
          }
          if (!this.pending.has(machine.id)) {
            live.snapshot = snapshot;
          }
          this.refresh(machine, live);
        } catch {
          if (live.snapshot === previous) {
            this.refresh(machine, live, failures + 1);
          }
        }
      },
      failures
        ? Math.min(60_000, 2000 * 2 ** Math.min(5, failures - 1))
        : 12_000
    );
    live.timer.unref();
  }
  private async connect(machine: RemoteMachine, save: boolean) {
    const { id } = machine;
    if (this.pending.has(id)) {
      throw new Error("Connection already in progress");
    }
    const attempt = Symbol(id);
    this.pending.set(id, attempt);
    try {
      const snapshot = await this.transport.inspect(machine);
      if (this.closed || this.pending.get(id) !== attempt) {
        throw new Error("Connection cancelled");
      }
      if (save) {
        const machines = this.saved().filter((item) => item.id !== id);
        if (machines.some((item) => item.host === machine.host)) {
          throw new Error("This SSH host has already been added.");
        }
        writeJsonFile(this.file, [...machines, machine]);
        void this.disconnect(id);
      }
      const current = this.connections.get(id);
      if (current) {
        current.snapshot = snapshot;
      } else {
        this.connections.set(id, {
          opening: new Map(),
          previews: new Map(),
          snapshot,
        });
      }
      const connected = this.connections.get(id);
      if (connected) {
        this.refresh(machine, connected);
      }
      return this.result(id);
    } finally {
      if (this.pending.get(id) === attempt) {
        this.pending.delete(id);
      }
    }
  }
  private async preview(machine: RemoteMachine, port: number) {
    const { id } = machine;
    const live = this.connections.get(id);
    if (!live) {
      throw new Error("Connect before opening a preview");
    }
    const previous = live.previews.get(port);
    if (previous) {
      return this.result(id, previous.url);
    }
    if (live.opening.has(port)) {
      throw new Error("This preview is already opening");
    }
    if (live.previews.size + live.opening.size >= 16) {
      throw new Error("Close another preview first");
    }
    try {
      const preview = new RemotePreview(
        machine,
        port,
        this.transport,
        this.routing
      );
      live.opening.set(port, preview);
      try {
        await preview.open();
      } catch (error) {
        if (this.connections.get(id) !== live) {
          throw new Error("Machine disconnected", { cause: error });
        }
        throw error;
      }
      if (this.connections.get(id) !== live) {
        await preview.close();
        throw new Error("Machine disconnected");
      }
      live.previews.set(port, preview);
      return this.result(id, preview.url);
    } finally {
      live.opening.delete(port);
    }
  }
  attach(request: TerminalRequest, output: (data: Uint8Array) => void) {
    const { id, target, channel } = request;
    if (this.closed || this.channels.has(channel) || this.channels.size >= 16) {
      throw new Error("Cannot open another terminal");
    }
    const terminalId = randomUUID().replaceAll("-", "").slice(0, 12);
    let terminal: RemoteTerminal;
    let host: string;
    let displayTarget = target;
    if (id === "local") {
      if (!this.directoryFor || !("repoPath" in target)) {
        throw new Error("Choose a registered local worktree.");
      }
      const cwd = this.directoryFor(target.repoPath, target.worktreeId);
      host = "This Mac";
      displayTarget = { path: cwd };
      terminal = openWorktreeShell(cwd, request, output);
    } else {
      const live = this.connections.get(id);
      if (!live || !allowedTarget(live, target)) {
        throw new Error(
          "Session or worktree unavailable. Refresh the machine."
        );
      }
      ({ host } = this.machine(id));
      terminal = this.transport.attach(host, request, output);
    }
    // A lost browser connection may leave a quiet response stream open.
    const lease = setTimeout(() => terminal.close(), 180_000);
    lease.unref();
    this.channels.set(channel, {
      id,
      info: { host, target: displayTarget, terminalId },
      lease,
      terminal,
    });
    const forget = () => {
      clearTimeout(lease);
      if (this.channels.get(channel)?.terminal === terminal) {
        this.channels.delete(channel);
      }
    };
    void onExit(terminal, forget);
    return { ...terminal, terminalId };
  }
  // Tabs polling the same machine share a single in-flight CLI call.
  private async inspectOnce(source: AgentSource, host?: string) {
    if (source.agentInspection) {
      return source.agentInspection;
    }
    source.agentInspection = this.inspectAgents(host);
    try {
      return await source.agentInspection;
    } finally {
      source.agentInspection = undefined;
    }
  }
  private async claudeSessions(id?: string): Promise<RemoteResult> {
    if (!id) {
      return { agents: await this.inspectOnce(this.local), machines: [] };
    }
    const live = this.connections.get(id);
    if (!live) {
      throw new Error("Connect before listing sessions");
    }
    const agents = await this.inspectOnce(live, this.machine(id).host);
    if (this.connections.get(id) !== live) {
      throw new Error("Machine disconnected");
    }
    live.agents = { list: agents, time: Date.now() };
    return { agents, machines: [] };
  }
  private control(
    request: Extract<
      Exclude<RemoteRequest, TerminalRequest>,
      { channel: string }
    >
  ) {
    const entry = this.channels.get(request.channel);
    if (!entry) {
      throw new Error("Terminal detached");
    }
    entry.lease.refresh();
    if (request.action === "input") {
      entry.terminal.write(request.data);
    } else if (request.action === "resize") {
      entry.terminal.resize(request.cols, request.rows);
    } else if (request.action === "detach") {
      clearTimeout(entry.lease);
      this.channels.delete(request.channel);
      entry.terminal.close();
    }
  }
  async execute(
    request: Exclude<RemoteRequest, TerminalRequest>
  ): Promise<RemoteResult> {
    if (this.closed) {
      throw new Error("Dashboard closed");
    }
    if ("channel" in request) {
      this.control(request);
      return { machines: [] };
    }
    if (request.action === "send-line") {
      const matches = [...this.channels.values()].filter(
        ({ info }) => info.terminalId === request.terminalId
      );
      if (matches.length !== 1) {
        throw new Error(
          "Terminal unavailable. Run terminal list to find an open terminal."
        );
      }
      matches[0].terminal.write(`${request.line}\r`);
      return { machines: [] };
    }
    if (request.action === "agents") {
      return this.claudeSessions(request.id);
    }
    if (request.action === "list") {
      return this.result();
    }
    if (request.action === "save") {
      if (request.id) {
        this.machine(request.id);
      }
      return await this.connect(
        { ...request.settings, id: request.id ?? randomUUID() },
        true
      );
    }
    const machine = this.machine(request.id);
    const { id } = machine;
    switch (request.action) {
      case "connect": {
        return this.connect(machine, false);
      }
      case "preview": {
        return this.preview(machine, request.port);
      }
      case "stop-preview": {
        const live = this.connections.get(id);
        if (live) {
          const preview =
            live.previews.get(request.port) ?? live.opening.get(request.port);
          await preview?.close();
          live.previews.delete(request.port);
        }
        return this.result(id);
      }
      case "remove": {
        writeJsonFile(
          this.file,
          this.saved().filter((item) => item.id !== id)
        );
        await this.disconnect(id);
        return this.result();
      }
      case "disconnect": {
        await this.disconnect(id);
        return this.result(id);
      }
      default: {
        throw new Error("Unknown machine action");
      }
    }
  }
}
