export interface WorkspaceHostContext {
  readonly trusted: boolean;
  readonly workspaceRoots: readonly string[];
}

export interface WorkspaceOpenParams {
  readonly path: string;
  readonly trusted: boolean;
  readonly allowedRoots?: readonly string[];
}

/** Build the complete host-owned policy envelope; caller-supplied policy is never forwarded. */
export function hostWorkspaceOpenParams(clientParams: Readonly<Record<string, unknown>>, host: WorkspaceHostContext): WorkspaceOpenParams {
  const path = clientParams.path;
  if (typeof path !== "string") throw new TypeError("A corpus path is required");
  return host.trusted
    ? { path, trusted: true }
    : { path, trusted: false, allowedRoots: [...host.workspaceRoots] };
}
