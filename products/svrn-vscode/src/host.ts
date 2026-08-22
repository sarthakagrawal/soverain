export interface DisposableLike { dispose(): void }
export interface HostApi {
  readonly trusted: boolean;
  readonly workspaceFolders: readonly string[];
  readonly registerCommand: (id: string, handler: (...args: unknown[]) => unknown) => DisposableLike;
  readonly registerTree: (id: string, provider: unknown) => DisposableLike;
  readonly onDidSave: (handler: (document: { readonly path: string; readonly text: string }) => unknown) => DisposableLike;
  readonly showInformation: (message: string, ...items: string[]) => Promise<string | undefined>;
  readonly showWarning: (message: string) => Promise<string | undefined>;
  readonly input: (prompt: string) => Promise<string | undefined>;
  readonly saveActive: () => Promise<boolean>;
  readonly readSetting: (key: "svrn.workspace") => string;
}

export function realHost(): HostApi {
  throw new Error("not implemented: realHost");
}
