export interface DisposableLike { dispose(): void }
export interface TreeChangeEmitterLike extends DisposableLike { readonly event: unknown; fire(value?: unknown): void }
export interface StatusBarItemLike extends DisposableLike { text: string; command: unknown; show(): void }
export interface HostApi {
  readonly trusted: boolean;
  readonly home?: string;
  readonly workspaceFolders: readonly string[];
  readonly registerCommand: (id: string, handler: (...args: unknown[]) => unknown) => DisposableLike;
  readonly registerTree: (id: string, provider: unknown) => DisposableLike;
  readonly createTreeChangeEmitter: (id: string) => TreeChangeEmitterLike;
  readonly createStatusBarItem: () => StatusBarItemLike;
  readonly showTextDocument: (path: string, startByte?: number) => PromiseLike<void>;
  readonly onDidSave: (handler: (document: { readonly path: string; readonly text: string }) => unknown) => DisposableLike;
  readonly showInformation: (message: string, ...items: string[]) => PromiseLike<string | undefined>;
  readonly showWarning: (message: string) => PromiseLike<string | undefined>;
  readonly input: (prompt: string) => PromiseLike<string | undefined>;
  readonly saveActive: () => PromiseLike<boolean>;
  readonly readSetting: (key: "svrn.workspace") => string;
  readonly today?: () => string;
}

export function realHost(): HostApi {
  const vscode = require("vscode") as typeof import("vscode");
  const { homedir } = require("node:os") as typeof import("node:os");
  return {
    get trusted() { return vscode.workspace.isTrusted; },
    home: homedir(),
    get workspaceFolders() { return (vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri.fsPath); },
    registerCommand: (id, handler) => vscode.commands.registerCommand(id, handler),
    registerTree: (id, provider) => vscode.window.registerTreeDataProvider(id, provider as import("vscode").TreeDataProvider<unknown>),
    createTreeChangeEmitter: () => new vscode.EventEmitter<unknown>(),
    createStatusBarItem: () => vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left),
    showTextDocument: async (path, startByte) => {
      const document = await vscode.workspace.openTextDocument(vscode.Uri.file(path)); const editor = await vscode.window.showTextDocument(document);
      if (startByte === undefined) return;
      const offset = Buffer.from(document.getText()).subarray(0, startByte).toString("utf8").length; const position = document.positionAt(offset); const range = new vscode.Range(position, position);
      editor.selection = new vscode.Selection(position, position); editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    },
    onDidSave: (handler) => vscode.workspace.onDidSaveTextDocument((document) => handler({ path: document.uri.scheme === "file" ? document.uri.fsPath : document.uri.path, text: document.getText() })),
    showInformation: (message, ...items) => vscode.window.showInformationMessage(message, ...items),
    showWarning: (message) => vscode.window.showWarningMessage(message),
    input: (prompt) => vscode.window.showInputBox({ prompt }),
    saveActive: async () => vscode.window.activeTextEditor?.document.save() ?? false,
    readSetting: (key) => vscode.workspace.getConfiguration("svrn").get<string>(key.slice("svrn.".length), ""),
    today: () => new Date().toISOString().slice(0, 10),
  };
}
