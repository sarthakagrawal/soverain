// Extension host entry (r3 §2.2, ADR-0010, amended by ADR-0013). Reaches the editor API only through
// `vscode` and the LSP client only through `vscode-languageclient/node` (§2.3 mock
// seam) — no vscode call runs at module top level; everything lives inside
// activate/deactivate and the functions they wire up.
import * as vscode from "vscode";
import { LanguageClient, TransportKind } from "vscode-languageclient/node";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";

interface Position {
  line: number;
  character: number;
}

interface CardResult {
  handle: string;
  path: string;
  activeVersion: string;
  definitionText: string;
  frozen: boolean;
  driftKinds: string[];
}

interface AuditEnvelope {
  ok?: boolean;
  schema?: string;
  receipts: { records: number; malformed: number; files: number } | null;
  informedUseRate: number | null;
  rawUses: { count: number; judged: number; backlog: unknown[] };
  findings: unknown[];
  errors?: { code: string; message: string }[];
}

/** D1. Frozen by ADR-0013. Order and scheme are part of the pin. */
export const RENOWN_DOCUMENT_SELECTOR: readonly { scheme: "file"; language: string }[] = [
  { scheme: "file", language: "markdown" },
  { scheme: "file", language: "plaintext" },
  { scheme: "file", language: "renown" },
];

/** D2. Shape returned by reading `renown.*` at activation. */
export interface RenownSettings {
  /** "" → first workspace folder; relative → resolved against it; absolute → as-is. */
  readonly corpusRoot: string;
  /** false → completion items are delivered with `command` stripped. */
  readonly receiptsEnabled: boolean;
  /** "" → RENOWN_LSP_SERVER_PATH → context.asAbsolutePath("dist/server.js"). */
  readonly serverPath: string;
}

/** D2. Pure and exported for test: no vscode calls, no filesystem calls. */
export function resolveServerModule(
  settings: Pick<RenownSettings, "serverPath">,
  env: Readonly<Record<string, string | undefined>>,
  bundled: string,
): string {
  if (settings.serverPath !== "") return settings.serverPath;
  const override = env["RENOWN_LSP_SERVER_PATH"];
  if (override !== undefined && override !== "") return override;
  return bundled;
}

/**
 * D2. Pure and exported for test. `exists` is injected so the resolver stays
 * filesystem-free; the caller passes `existsSync`.
 */
export function resolveCorpusRoot(
  settings: Pick<RenownSettings, "corpusRoot">,
  workspaceFolderFsPath: string | undefined,
  exists: (path: string) => boolean,
): { readonly root: string | null; readonly warning: string | null } {
  const configured = settings.corpusRoot;

  if (configured === "") {
    if (workspaceFolderFsPath === undefined) {
      return {
        root: null,
        warning: "Renown: no workspace folder is open. Open a folder or set renown.corpusRoot.",
      };
    }
    return { root: workspaceFolderFsPath, warning: null };
  }

  const candidate = isAbsolute(configured)
    ? configured
    : workspaceFolderFsPath !== undefined
      ? join(workspaceFolderFsPath, configured)
      : configured;

  if (exists(candidate)) {
    return { root: candidate, warning: null };
  }

  const warning = `Renown: renown.corpusRoot "${candidate}" is not an existing directory; falling back to the workspace folder.`;
  if (workspaceFolderFsPath === undefined) {
    return { root: null, warning };
  }
  return { root: workspaceFolderFsPath, warning };
}

let client: LanguageClient | undefined;
let statusBarItem: vscode.StatusBarItem | undefined;
let outputChannel: vscode.OutputChannel | undefined;

function isBunSpawnable(): boolean {
  try {
    const result = spawnSync("bun", ["--version"], { stdio: "ignore" });
    return result.status === 0;
  } catch {
    return false;
  }
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderCardHtml(card: CardResult): string {
  const drift = card.driftKinds.length > 0 ? card.driftKinds.join(", ") : "none";
  return [
    "<!DOCTYPE html>",
    "<html>",
    "<body>",
    `<h2>${escapeHtml(card.handle)}</h2>`,
    `<p>Version: ${escapeHtml(card.activeVersion)} | Frozen: ${card.frozen ? "yes" : "no"} | Drift: ${escapeHtml(drift)}</p>`,
    `<pre>${escapeHtml(card.definitionText)}</pre>`,
    "</body>",
    "</html>",
  ].join("\n");
}

/** D2. Strip `command` from each item; every other field passes through untouched. */
function stripReceiptCommand(items: readonly vscode.CompletionItem[]): vscode.CompletionItem[] {
  return items.map((item): vscode.CompletionItem => {
    if (item.command === undefined) return item;
    const { command, ...rest } = item;
    return rest;
  });
}

async function showCard(): Promise<void> {
  if (client === undefined) {
    void vscode.window.showErrorMessage("Renown: the language server is not running");
    return;
  }
  const editor = vscode.window.activeTextEditor;
  if (editor === undefined) {
    void vscode.window.showInformationMessage("Renown: no active editor");
    return;
  }
  const uri = editor.document.uri.toString();
  const position: Position = editor.selection.active;
  const card = (await client.sendRequest("renown/card", { uri, position })) as CardResult | null;
  if (card === null) {
    void vscode.window.showInformationMessage("No entity card at cursor");
    return;
  }
  const panel = vscode.window.createWebviewPanel("renownCard", `Renown: ${card.handle}`, vscode.ViewColumn.Beside);
  panel.webview.html = renderCardHtml(card);
}

async function refreshAudit(): Promise<void> {
  if (client === undefined || statusBarItem === undefined) {
    void vscode.window.showErrorMessage("Renown: the language server is not running");
    return;
  }
  try {
    const audit = (await client.sendRequest("renown/audit", {})) as AuditEnvelope;
    if (typeof audit.informedUseRate === "number") {
      statusBarItem.text = `Renown: ${Math.round(audit.informedUseRate * 100)}% informed`;
    } else if (audit.informedUseRate === null) {
      statusBarItem.text = "Renown: no receipts";
    } else {
      // ok:false router-failure envelope: resolved, not thrown (r3 §1.1.6),
      // and carries no informedUseRate field at all.
      throw new Error("renown/audit resolved a failure envelope");
    }
    const records = audit.receipts?.records ?? 0;
    const rawUses = audit.rawUses?.count ?? 0;
    const findings = audit.findings?.length ?? 0;
    statusBarItem.tooltip = `receipts: ${records} | raw uses: ${rawUses} | findings: ${findings}`;
  } catch {
    statusBarItem.text = "Renown: audit unavailable";
    statusBarItem.tooltip = "the renown/audit request failed";
  }
  statusBarItem.show();
}

async function showAudit(): Promise<void> {
  if (client === undefined || outputChannel === undefined) {
    void vscode.window.showErrorMessage("Renown: the language server is not running");
    return;
  }
  const audit = (await client.sendRequest("renown/audit", {})) as AuditEnvelope;
  outputChannel.appendLine(`schema: ${audit.schema ?? "unknown"}`);
  if (audit.ok === false) {
    outputChannel.appendLine("ok: false");
    for (const error of audit.errors ?? []) {
      outputChannel.appendLine(`${error.code}: ${error.message}`);
    }
  } else {
    const informed =
      typeof audit.informedUseRate === "number"
        ? `${Math.round(audit.informedUseRate * 100)}% (${audit.informedUseRate})`
        : "n/a";
    outputChannel.appendLine(`informed use rate: ${informed}`);
    outputChannel.appendLine(`receipts: ${audit.receipts?.records ?? 0}`);
    outputChannel.appendLine(`raw uses: ${audit.rawUses?.count ?? 0}`);
    outputChannel.appendLine(`findings: ${audit.findings.length}`);
    for (const finding of audit.findings) {
      outputChannel.appendLine(JSON.stringify(finding));
    }
  }
  outputChannel.show(true);
}

async function restartServer(): Promise<void> {
  if (client === undefined) {
    void vscode.window.showErrorMessage("Renown: the language server is not running");
    return;
  }
  await client.stop();
  await client.start();
}

export async function activate(context: vscode.ExtensionContext): Promise<{ client: LanguageClient } | undefined> {
  const config = vscode.workspace.getConfiguration("renown");
  const rawReceiptsEnabled = config.get<unknown>("receipts.enabled", true);
  const settings: RenownSettings = {
    corpusRoot: config.get<string>("corpusRoot", ""),
    receiptsEnabled: typeof rawReceiptsEnabled === "boolean" ? rawReceiptsEnabled : true,
    serverPath: config.get<string>("serverPath", ""),
  };

  const workspaceFolderFsPath = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  const { root, warning: corpusWarning } = resolveCorpusRoot(
    { corpusRoot: settings.corpusRoot },
    workspaceFolderFsPath,
    existsSync,
  );
  if (corpusWarning !== null) void vscode.window.showWarningMessage(corpusWarning);
  if (root === null) return undefined;

  // D4. An empty registry is otherwise indistinguishable from a working one:
  // completion is empty, hover null, every occurrence RN006, with no indication why.
  if (!existsSync(join(root, "renown-registry.json"))) {
    void vscode.window.showWarningMessage(
      `Renown: no renown-registry.json found under "${root}". Point renown.corpusRoot at an indexed corpus.`,
    );
  }

  const serverModule = resolveServerModule(
    { serverPath: settings.serverPath },
    process.env,
    context.asAbsolutePath("dist/server.js"),
  );
  const runtime = isBunSpawnable() ? "bun" : undefined;

  const nodeModule: { module: string; transport: number; runtime?: string } = {
    module: serverModule,
    transport: TransportKind.stdio,
  };
  if (runtime !== undefined) nodeModule.runtime = runtime;

  async function provideCompletionItem(
    document: vscode.TextDocument,
    position: vscode.Position,
    completionContext: vscode.CompletionContext,
    token: vscode.CancellationToken,
    next: (
      document: vscode.TextDocument,
      position: vscode.Position,
      context: vscode.CompletionContext,
      token: vscode.CancellationToken,
    ) => vscode.ProviderResult<vscode.CompletionItem[] | vscode.CompletionList>,
  ): Promise<vscode.CompletionItem[] | vscode.CompletionList | null | undefined> {
    const result = await next(document, position, completionContext, token);
    if (settings.receiptsEnabled || result === null || result === undefined) return result;
    if (Array.isArray(result)) return stripReceiptCommand(result);
    return { ...result, items: stripReceiptCommand(result.items) };
  }

  const serverOptions = { run: { ...nodeModule }, debug: { ...nodeModule } };
  const clientOptions = {
    documentSelector: [...RENOWN_DOCUMENT_SELECTOR],
    workspaceFolder: { uri: vscode.Uri.file(root), name: "renown", index: 0 },
    middleware: { provideCompletionItem },
  };

  client = new LanguageClient("renown", "Renown", serverOptions, clientOptions);
  await client.start();

  statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right);
  context.subscriptions.push(statusBarItem);

  outputChannel = vscode.window.createOutputChannel("Renown");
  context.subscriptions.push(outputChannel);

  context.subscriptions.push(vscode.commands.registerCommand("renown.showCard", showCard));
  context.subscriptions.push(vscode.commands.registerCommand("renown.refreshAudit", refreshAudit));
  context.subscriptions.push(vscode.commands.registerCommand("renown.showAudit", showAudit));
  context.subscriptions.push(vscode.commands.registerCommand("renown.restartServer", restartServer));

  client.onNotification("renown/receipt", () => {
    void refreshAudit();
  });

  void refreshAudit();

  return { client };
}

export async function deactivate(): Promise<void> {
  if (client === undefined) return;
  await client.stop();
}
