import type * as Vscode from "vscode";
import { readFileSync } from "node:fs";
import { loadRegistryEnvironment } from "../../../packages/renown-index/src/registry.ts";
import { nearestCorpusRoot } from "./corpus-context.js";
import { actionRagRanges, effectsFromAdapters } from "./action-rags-model.js";

export interface ActionRagHighlight { refresh(): void; dispose(): void }

interface HighlightOptions {
  readonly api?: any;
  readonly corpusRoot?: string;
  readonly environment?: { readonly adapters: ReadonlyMap<string, { readonly manifest: string }> };
  readonly readFile?: (path: string) => string;
}

export function installActionRagHighlight(_context: { subscriptions: { push(...items: unknown[]): unknown } }, _options: HighlightOptions = {}): ActionRagHighlight {
  const api = _options.api ?? require("vscode") as typeof Vscode;
  if (typeof api.window?.createTextEditorDecorationType !== "function") return { refresh() {}, dispose() {} };
  const decoration = api.window.createTextEditorDecorationType({ light: { color: "#6924A8", fontWeight: "600" }, dark: { color: "#D7B7FF", fontWeight: "600" } });
  let disposed = false;
  const render = (editor: any): void => {
    const document = editor.document; const path = document.uri.fsPath || document.uri.path;
    const root = _options.corpusRoot ?? nearestCorpusRoot(path); if (root === null) { editor.setDecorations(decoration, []); return; }
    const environment = _options.environment ?? (() => { const loaded = loadRegistryEnvironment(root, process.env); return loaded.ok ? loaded.environment : { adapters: new Map() }; })();
    const effects = effectsFromAdapters(root, environment, _options.readFile ?? ((file) => readFileSync(file, "utf8")));
    const ranges = actionRagRanges(document.getText(), path, effects.rags).map((range) => byteRange(document.getText(), range.startByte, range.endByte, api));
    editor.setDecorations(decoration, ranges);
  };
  const refresh = (): void => { if (!disposed) for (const editor of api.window.visibleTextEditors ?? []) render(editor); };
  const subscriptions: { dispose(): void }[] = [];
  if (typeof api.workspace.onDidChangeTextDocument === "function") subscriptions.push(api.workspace.onDidChangeTextDocument(() => refresh()));
  if (typeof api.window.onDidChangeVisibleTextEditors === "function") subscriptions.push(api.window.onDidChangeVisibleTextEditors(() => refresh()));
  if (typeof api.workspace.createFileSystemWatcher === "function") {
    const watcher = api.workspace.createFileSystemWatcher("**/{renown-registry.json,*.rn}"); subscriptions.push(watcher, watcher.onDidChange(() => refresh()), watcher.onDidCreate(() => refresh()), watcher.onDidDelete(() => refresh()));
  }
  const highlight: ActionRagHighlight = {
    refresh,
    dispose: () => { if (disposed) return; disposed = true; for (const subscription of subscriptions) subscription.dispose(); decoration.dispose(); },
  };
  _context.subscriptions.push(highlight, ...subscriptions);
  refresh();
  return highlight;
}

function byteRange(text: string, startByte: number, endByte: number, api: any): unknown {
  const position = (byte: number): unknown => {
    const prefix = Buffer.from(text).subarray(0, byte).toString("utf8"); const lines = prefix.split("\n");
    return new api.Position(lines.length - 1, lines.at(-1)?.length ?? 0);
  };
  return new api.Range(position(startByte), position(endByte));
}
