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

export const browserRequest = async (
  path: string,
  init?: RequestInit
): Promise<Response> => {
  try {
    return await fetch(path, {
      redirect: "error",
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
