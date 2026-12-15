import { z } from "zod";

import {
  isBranchBaseCommandName,
  parseCommandInput,
  parseCommandResult,
} from "../application/command-contract";
import type {
  BranchBaseCommandName,
  BranchBaseCommandInput,
} from "../application/command-contract";
import { operations, isQueryName } from "../application/operations";
import type {
  QueryName,
  QueryInput,
  QueryResult,
} from "../application/operations";
import type { RemoteRequest } from "../project/remote-contract";
import { browserRequest, responseJson } from "./http";
import { openTerminal } from "./terminal";
import type { TerminalOptions } from "./terminal";

export { operations } from "../application/operations";
export type {
  QueryName,
  QueryInput,
  QueryResult,
} from "../application/operations";
export type {
  BranchBaseCommandName,
  BranchBaseCommandInput,
  BranchBaseCommandResult,
} from "../application/command-contract";
export type { TerminalOptions, TerminalSession } from "./terminal";
export { BranchBaseApiError } from "./http";

export type RemoteOperation = Exclude<RemoteRequest, { channel: string }>;
type Transport = (path: string, init: RequestInit) => Promise<Response>;
const session = z.object({ token: z.string().min(1) });

export const createBranchBase = ({
  transport = browserRequest,
  cacheSession = true,
}: { transport?: Transport; cacheSession?: boolean } = {}) => {
  let cached: Promise<string> | undefined;
  const get = async (path: string, signal?: AbortSignal) =>
    responseJson(
      await transport(path, { signal: signal ?? AbortSignal.timeout(15_000) })
    );
  const acquire = async () => {
    try {
      return session.parse(await get("/api/session")).token;
    } catch (error) {
      cached = undefined;
      throw error;
    }
  };
  const token = () => (cacheSession ? (cached ??= acquire()) : acquire());
  const post = async (
    path: string,
    body: unknown,
    signal?: AbortSignal,
    pinned?: string
  ) => {
    const send = (value: string) =>
      transport(path, {
        body: JSON.stringify(body),
        headers: {
          "content-type": "application/json",
          "x-branchbase-token": value,
        },
        method: "POST",
        redirect: "error",
        signal,
      });
    let response = await send(pinned ?? (await token()));
    // Refresh only an explicitly rejected browser session. Never replay a channel write.
    if (response.status === 403 && cacheSession && !pinned) {
      await response.body?.cancel();
      cached = undefined;
      response = await send(await token());
    }
    if (!response.ok) {
      await responseJson(response);
    }
    return response;
  };
  const query = async <K extends QueryName>(
    name: K,
    input: QueryInput<NoInfer<K>>,
    signal?: AbortSignal
  ): Promise<QueryResult<K>> => {
    if (!isQueryName(name)) {
      throw new Error("Unknown query");
    }
    const contract = operations.queries[name];
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(contract.input.parse(input))) {
      if (value !== undefined) {
        params.set(key, value);
      }
    }
    const data = await get(
      `/api/${name}${params.size ? `?${params.toString()}` : ""}`,
      signal
    );
    return contract.result.parse(data) as QueryResult<K>;
  };
  const execute = async <K extends BranchBaseCommandName>(
    name: K,
    input: BranchBaseCommandInput<NoInfer<K>>
  ) => {
    if (!isBranchBaseCommandName(name)) {
      throw new Error(`Unknown command: ${name}`);
    }
    const parsed = parseCommandInput(name, input);
    const response = await post(`/api/commands/${name}`, parsed);
    return parseCommandResult(name, await responseJson(response));
  };
  const remote = async (request: RemoteOperation, signal?: AbortSignal) => {
    const parsed = operations.remote.input.parse(request);
    if ("channel" in parsed) {
      throw new Error("Use a terminal session for streaming operations.");
    }
    const response = await post("/api/remote", parsed, signal);
    return operations.remote.result.parse(await responseJson(response));
  };
  const terminal = async (options: TerminalOptions, signal?: AbortSignal) => {
    const pinned = await acquire();
    return openTerminal(
      (request, active) =>
        post(
          "/api/remote",
          operations.remote.input.parse(request),
          active,
          pinned
        ),
      options,
      signal
    );
  };
  return { execute, query, remote, terminal };
};
export type BranchBase = ReturnType<typeof createBranchBase>;
