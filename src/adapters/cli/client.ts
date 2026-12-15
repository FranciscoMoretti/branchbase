import { createBranchBase } from "../../sdk";
import type { BranchBase } from "../../sdk";
import {
  readRuntimeIdentity,
  RUNTIME_HEADER,
  RUNTIME_PATH_PREFIX,
  RuntimeIdentitySchema,
  runtimeMismatchMessage,
} from "../host/runtime-identity";
import type { RuntimeIdentity } from "../host/runtime-identity";

export class DaemonClient {
  private readonly origin: string;
  readonly sdk: BranchBase;
  private readonly runtime: RuntimeIdentity;
  private readonly transport: (
    url: URL,
    init?: RequestInit
  ) => Promise<Response>;

  constructor(
    origin: string,
    transport: (url: URL, init?: RequestInit) => Promise<Response> = fetch,
    runtime: RuntimeIdentity = readRuntimeIdentity()
  ) {
    this.origin = origin;
    this.transport = transport;
    this.runtime = runtime;
    this.sdk = createBranchBase({
      cacheSession: false,
      transport: async (path, init) => {
        // Queries and the session handshake verify the live process. The versioned
        // URL also pins subsequent writes to the same build.
        if (init.method !== "POST") {
          await this.verifyRuntime();
        }
        const url = this.applicationUrl(path);
        const headers = new Headers(init.headers);
        headers.set(RUNTIME_HEADER, this.runtime.buildId);
        if (init.method === "POST") {
          headers.set("origin", url.origin);
        }
        return this.transport(url, { ...init, headers, redirect: "error" });
      },
    });
  }

  async verifyRuntime(expectedPid?: number): Promise<void> {
    const response = await this.transport(new URL("/api/health", this.origin), {
      signal: AbortSignal.timeout(5000),
    });
    const body = await DaemonClient.read(response);
    if (
      !body ||
      typeof body !== "object" ||
      !("service" in body) ||
      body.service !== "branchbase" ||
      !("ok" in body) ||
      body.ok !== true ||
      !("pid" in body) ||
      !Number.isInteger(body.pid)
    ) {
      throw new Error("The endpoint is not a healthy BranchBase daemon.");
    }
    if (expectedPid !== undefined && body.pid !== expectedPid) {
      throw new Error(
        `The daemon endpoint belongs to PID ${body.pid}, not recorded PID ${expectedPid}. Check BRANCHBASE_PORT and the daemon status.`
      );
    }
    const actual = RuntimeIdentitySchema.safeParse(
      "runtime" in body ? body.runtime : undefined
    );
    if (
      !actual.success ||
      actual.data.buildId !== this.runtime.buildId ||
      actual.data.installationPath !== this.runtime.installationPath ||
      actual.data.version !== this.runtime.version
    ) {
      throw new Error(
        runtimeMismatchMessage(
          this.runtime,
          actual.success ? actual.data : undefined
        )
      );
    }
  }

  private applicationUrl(path: string): URL {
    if (!path.startsWith("/api/")) {
      throw new Error("Daemon application requests require an /api/ path");
    }
    // Legacy daemons return 404 for this namespace instead of ignoring a new header.
    return new URL(
      `${RUNTIME_PATH_PREFIX}${this.runtime.buildId}${path.slice(4)}`,
      this.origin
    );
  }

  private static async read(response: Response): Promise<unknown> {
    const body: unknown = await response.json();
    if (!response.ok) {
      const message =
        body &&
        typeof body === "object" &&
        "error" in body &&
        typeof body.error === "string"
          ? body.error
          : `Daemon request failed (${response.status})`;
      throw new Error(message);
    }
    return body;
  }
}
