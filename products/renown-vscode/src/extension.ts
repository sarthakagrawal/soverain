// Extension host entry (r3 §2.2, ADR-0010). Reaches the editor API only through
// `vscode` and the LSP client only through `vscode-languageclient/node` (§2.3 mock
// seam) — no vscode call runs at module top level; everything lives inside
// activate/deactivate and the functions they wire up.
import * as vscode from "vscode";
import { LanguageClient, TransportKind } from "vscode-languageclient/node";
import { spawnSync } from "node:child_process";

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
  receipts: { records: number; malformed: number; files: number } | null;
  informedUseRate: number | null;
  rawUses: { count: number; judged: number; backlog: unknown[] };
  findings: unknown[];
}

let client: LanguageClient | undefined;
let statusBarItem: vscode.StatusBarItem | undefined;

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

async function showCard(): Promise<void> {
  if (client === undefined) return;
  const editor = vscode.window.activeTextEditor;
  if (editor === undefined) return;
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
  if (client === undefined || statusBarItem === undefined) return;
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

export async function activate(context: vscode.ExtensionContext): Promise<{ client: LanguageClient }> {
  const serverModule = process.env["RENOWN_LSP_SERVER_PATH"] ?? context.asAbsolutePath("dist/server.js");
  const runtime = isBunSpawnable() ? "bun" : undefined;

  const nodeModule: { module: string; transport: number; runtime?: string } = {
    module: serverModule,
    transport: TransportKind.stdio,
  };
  if (runtime !== undefined) nodeModule.runtime = runtime;

  const serverOptions = { run: { ...nodeModule }, debug: { ...nodeModule } };
  const clientOptions = { documentSelector: [{ language: "renown" }] };

  client = new LanguageClient("renown", "Renown", serverOptions, clientOptions);
  await client.start();

  statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right);
  context.subscriptions.push(statusBarItem);

  context.subscriptions.push(vscode.commands.registerCommand("renown.showCard", showCard));
  context.subscriptions.push(vscode.commands.registerCommand("renown.refreshAudit", refreshAudit));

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
