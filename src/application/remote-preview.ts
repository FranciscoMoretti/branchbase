import type { RemoteTransport, Tunnel } from "../adapters/host/remote-ssh";
import type { LocalRoutingEngine } from "../adapters/routing/portless";
import { reserveBackingPort } from "../app-group/readiness";
import type { RemoteMachine } from "../project/remote-contract";

export const previewHostname = (machine: RemoteMachine, port: number) => {
  const slug =
    machine.name
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/gu, "-")
      .slice(0, 32)
      .replaceAll(/^-|-$/gu, "") || "machine";
  return `${slug}-${port}-${machine.id.slice(0, 8)}.preview.localhost`;
};

export class RemotePreview {
  url = "";
  reconnecting = false;
  private closed = false;
  private cleanup?: Promise<void>;
  private tunnel?: Tunnel;
  private timer?: ReturnType<typeof setTimeout>;
  private failures = 0;
  private readonly machine: RemoteMachine;
  private readonly port: number;
  private readonly transport: RemoteTransport;
  private readonly routing?: LocalRoutingEngine;
  constructor(
    machine: RemoteMachine,
    port: number,
    transport: RemoteTransport,
    routing?: LocalRoutingEngine
  ) {
    this.machine = machine;
    this.port = port;
    this.transport = transport;
    this.routing = routing;
  }
  close() {
    this.closed = true;
    clearTimeout(this.timer);
    this.tunnel?.close();
    return this.cleanup;
  }
  private retry() {
    if (this.closed) {
      return;
    }
    this.reconnecting = true;
    const delay = Math.min(30_000, 1000 * 2 ** Math.min(5, this.failures));
    this.failures += 1;
    this.timer = setTimeout(async () => {
      try {
        await this.open();
      } catch {
        this.retry();
      }
    }, delay);
    this.timer.unref();
  }
  private async bind(
    retries: number
  ): Promise<{ tunnel: Tunnel; local: number }> {
    const reservation = await reserveBackingPort(new Set());
    const local = reservation.port;
    await reservation.release();
    if (this.closed) {
      throw new Error("Preview closed");
    }
    try {
      const tunnel = await this.transport.forward(
        this.machine.host,
        this.port,
        local
      );
      return { local, tunnel };
    } catch (error) {
      if (
        retries > 0 &&
        error instanceof Error &&
        /address already in use|cannot listen to port/iu.test(error.message)
      ) {
        return this.bind(retries - 1);
      }
      throw error;
    }
  }
  async open(attempt = 0): Promise<void> {
    const { tunnel, local } = await this.bind(2);
    this.tunnel = tunnel;
    const hostname = previewHostname(this.machine, this.port);
    const route = {
      hostname,
      ownerPid: tunnel.pid ?? process.pid,
      port: local,
    };
    let ended = false;
    let published = false;
    const cleanup = async () => {
      ended = true;
      if (!published) {
        return;
      }
      try {
        await this.routing?.deactivate(route);
      } catch {
        // A replaced route belongs to another owner.
      }
      this.retry();
    };
    this.cleanup = (async () => {
      try {
        await tunnel.exited;
      } catch {
        /* An interrupted tunnel also needs cleanup. */
      }
      await cleanup();
    })();
    try {
      if (this.closed) {
        throw new Error("Preview closed");
      }
      await this.routing?.activate(route);
      if (this.closed || ended) {
        throw new Error("Preview closed");
      }
      this.url = this.routing?.url(hostname) ?? `http://127.0.0.1:${local}/`;
      published = true;
      this.failures = 0;
      this.reconnecting = false;
    } catch (error) {
      tunnel.close();
      try {
        await this.routing?.deactivate(route);
      } catch {
        // Leave a conflicting route untouched.
      }
      if (ended && !this.closed && attempt < 2) {
        return this.open(attempt + 1);
      }
      throw error;
    }
  }
}
