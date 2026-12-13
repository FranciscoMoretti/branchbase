import type {
  RemoteRequest,
  RemoteResult,
  TerminalRequest,
} from "../../project/remote-contract";
import { request, responseJson, token } from "../api";

export const remoteCall = async (body: RemoteRequest, signal?: AbortSignal) => {
  const response = await request("/api/remote", {
    body: JSON.stringify(body),
    headers: {
      "content-type": "application/json",
      "x-branchbase-token": await token(),
    },
    method: "POST",
    signal,
  });
  if (!response.ok) {
    await responseJson(response);
  }
  return response;
};

export const remoteAction = async (
  body: Exclude<RemoteRequest, TerminalRequest>
) => (await responseJson(await remoteCall(body))) as RemoteResult;
