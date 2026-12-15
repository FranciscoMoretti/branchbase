import type { RemoteOperation } from "../../sdk";
import { sdk } from "../api";

export const remoteAction = (request: RemoteOperation) => sdk.remote(request);
