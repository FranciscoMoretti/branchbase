import {
  LogsResponseSchema,
  SessionResponseSchema,
} from "../adapters/http/schemas";
import {
  parseCommandInput,
  parseCommandResult,
} from "../application/command-contract";
import type {
  BranchBaseCommandName,
  BranchBaseCommandInput,
  BranchBaseCommandResult,
} from "../application/command-contract";
import { CodexIntegrationSnapshotSchema } from "../codex/codex-integration";
import type { CodexIntegrationSnapshot } from "../codex/codex-integration";
import { ProjectStatusSchema } from "../project/status-contract";
import type { WorkspaceSnapshot } from "../project/worktree-status-contract";
import { WorkspaceSnapshotSchema } from "../project/worktree-status-contract";

let sessionToken: Promise<string> | null = null;

export class BranchBaseApiError extends Error {
  readonly code: string | null;
  readonly configPath: string | null;

  constructor(message: string, code: string | null, configPath: string | null) {
    super(message);
    this.code = code;
    this.configPath = configPath;
    this.name = "BranchBaseApiError";
  }
}

export const responseJson = async (response: Response): Promise<unknown> => {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new BranchBaseApiError(
      `Invalid server response (${response.status})`,
      "INVALID_RESPONSE",
      null
    );
  }
  if (!response.ok) {
    const value =
      body && typeof body === "object"
        ? (body as {
            code?: unknown;
            configPath?: unknown;
            error?: unknown;
          })
        : {};
    throw new BranchBaseApiError(
      typeof value.error === "string"
        ? value.error
        : `Request failed (${response.status})`,
      typeof value.code === "string" ? value.code : null,
      typeof value.configPath === "string" ? value.configPath : null
    );
  }
  return body;
};

export const request = async (
  path: string,
  init?: RequestInit
): Promise<Response> => {
  try {
    return await fetch(path, {
      ...init,
      signal:
        init?.signal ??
        (init?.method === "POST" ? undefined : AbortSignal.timeout(15_000)),
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw error;
    }
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new BranchBaseApiError(
        "BranchBase did not respond before the request timed out",
        "REQUEST_TIMEOUT",
        null
      );
    }
    throw new BranchBaseApiError(
      "Connection to BranchBase is unavailable",
      "CONNECTION_UNAVAILABLE",
      null
    );
  }
};
export const getJson = async (path: string): Promise<unknown> =>
  responseJson(await request(path));

export const fetchProjectStatus = async (repoPath: string) =>
  ProjectStatusSchema.parse(
    await getJson(`/api/project-status?${new URLSearchParams({ repoPath })}`)
  );
export const token = (): Promise<string> => {
  if (!sessionToken) {
    sessionToken = (async () => {
      try {
        const body = await responseJson(await request("/api/session"));
        return SessionResponseSchema.parse(body).token;
      } catch (error: unknown) {
        sessionToken = null;
        throw error;
      }
    })();
  }
  return sessionToken;
};

export const fetchWorkspace = async (
  repoPath: string
): Promise<WorkspaceSnapshot> => {
  const query = new URLSearchParams({ repoPath });
  return WorkspaceSnapshotSchema.parse(
    await responseJson(await request(`/api/workspace?${query}`))
  );
};

export const fetchCodexIntegration = async (
  repoPath: string
): Promise<CodexIntegrationSnapshot> => {
  const query = new URLSearchParams({ repoPath });
  return CodexIntegrationSnapshotSchema.parse(
    await responseJson(await request(`/api/codex?${query}`))
  );
};

export const fetchLogs = async (
  repoPath: string,
  worktreeId: string,
  appGroupName: string
): Promise<string[]> => {
  const query = new URLSearchParams({ appGroupName, repoPath, worktreeId });
  const body = LogsResponseSchema.parse(
    await responseJson(await request(`/api/logs?${query}`))
  );
  return body.lines;
};

export const authenticatedPost = async (
  path: string,
  body: unknown,
  signal?: AbortSignal
) => {
  const send = async () =>
    request(path, {
      body: JSON.stringify(body),
      headers: {
        "content-type": "application/json",
        "x-branchbase-token": await token(),
      },
      method: "POST",
      signal,
    });
  const response = await send();
  if (response.status !== 403) {
    return response;
  }
  await response.body?.cancel();
  sessionToken = null;
  return send();
};
export const runCommand = async <Name extends BranchBaseCommandName>(
  command: Name,
  input: BranchBaseCommandInput<NoInfer<Name>>
): Promise<BranchBaseCommandResult<Name>> => {
  const validated = parseCommandInput(command, input);
  const response = await authenticatedPost(
    `/api/commands/${command}`,
    validated
  );
  return parseCommandResult(command, await responseJson(response));
};

export const pickRepository = async (): Promise<string | null> => {
  const result = await runCommand("pick-repository", {});
  return result.path;
};

export const previewRepositoryConfig = (repoPath: string) =>
  runCommand("preview-repository-config", { repoPath });

export const initializeRepository = (repoPath: string) =>
  runCommand("initialize-repository", { repoPath });
