"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.activate = activate;
exports.deactivate = deactivate;
// Extension host entry (r3 §2.2, ADR-0010). Reaches the editor API only through
// `vscode` and the LSP client only through `vscode-languageclient/node` (§2.3 mock
// seam) — no vscode call runs at module top level; everything lives inside
// activate/deactivate and the functions they wire up.
const vscode = __importStar(require("vscode"));
const node_1 = require("vscode-languageclient/node");
const node_child_process_1 = require("node:child_process");
let client;
let statusBarItem;
function isBunSpawnable() {
    try {
        const result = (0, node_child_process_1.spawnSync)("bun", ["--version"], { stdio: "ignore" });
        return result.status === 0;
    }
    catch {
        return false;
    }
}
function escapeHtml(input) {
    return input
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}
function renderCardHtml(card) {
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
async function showCard() {
    if (client === undefined)
        return;
    const editor = vscode.window.activeTextEditor;
    if (editor === undefined)
        return;
    const uri = editor.document.uri.toString();
    const position = editor.selection.active;
    const card = (await client.sendRequest("renown/card", { uri, position }));
    if (card === null) {
        void vscode.window.showInformationMessage("No entity card at cursor");
        return;
    }
    const panel = vscode.window.createWebviewPanel("renownCard", `Renown: ${card.handle}`, vscode.ViewColumn.Beside);
    panel.webview.html = renderCardHtml(card);
}
async function refreshAudit() {
    if (client === undefined || statusBarItem === undefined)
        return;
    try {
        const audit = (await client.sendRequest("renown/audit", {}));
        if (audit.informedUseRate !== null) {
            statusBarItem.text = `Renown: ${Math.round(audit.informedUseRate * 100)}% informed`;
        }
        else {
            statusBarItem.text = "Renown: no receipts";
        }
        const records = audit.receipts?.records ?? 0;
        const rawUses = audit.rawUses?.count ?? 0;
        const findings = audit.findings?.length ?? 0;
        statusBarItem.tooltip = `receipts: ${records} | raw uses: ${rawUses} | findings: ${findings}`;
    }
    catch {
        statusBarItem.text = "Renown: audit unavailable";
        statusBarItem.tooltip = "the renown/audit request failed";
    }
    statusBarItem.show();
}
async function activate(context) {
    const serverModule = process.env["RENOWN_LSP_SERVER_PATH"] ?? context.asAbsolutePath("dist/server.js");
    const runtime = isBunSpawnable() ? "bun" : undefined;
    const nodeModule = {
        module: serverModule,
        transport: node_1.TransportKind.stdio,
    };
    if (runtime !== undefined)
        nodeModule.runtime = runtime;
    const serverOptions = { run: { ...nodeModule }, debug: { ...nodeModule } };
    const clientOptions = { documentSelector: [{ language: "renown" }] };
    client = new node_1.LanguageClient("renown", "Renown", serverOptions, clientOptions);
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
async function deactivate() {
    if (client === undefined)
        return;
    await client.stop();
}
//# sourceMappingURL=extension.js.map