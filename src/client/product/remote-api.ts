import type {
  RemoteRequest,
  RemoteResult,
  TerminalRequest,
} from "../../project/remote-contract";
import { authenticatedPost, responseJson } from "../api";

export const remoteCall = async (body: RemoteRequest, signal?: AbortSignal) => {
  const response = await authenticatedPost("/api/remote", body, signal);
  if (!response.ok) {
    await responseJson(response);
  }
  return response;
};

export const remoteAction = async (
  body: Exclude<RemoteRequest, TerminalRequest>
) => (await responseJson(await remoteCall(body))) as RemoteResult;
