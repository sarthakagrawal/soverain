import * as vscode from "vscode";
import { inlineDiagnosticLines } from "./inline-diagnostics-model.js";

export interface InlineDiagnosticSettings {
  readonly enabled: boolean;
  readonly maxLength: number;
}

function isFunction(value: unknown): value is (...args: never[]) => unknown {
  return typeof value === "function";
}

/** Native, dependency-free inline diagnostics layered over Problems/squiggles. */
export function installInlineDiagnostics(
  context: vscode.ExtensionContext,
  settings: () => InlineDiagnosticSettings,
): void {
  const api = vscode as unknown as Record<string, unknown>;
  const languages = (api["languages"] ?? {}) as Record<string, unknown>;
  const window = (api["window"] ?? {}) as Record<string, unknown>;
  if (!isFunction(languages["getDiagnostics"]) || !isFunction(window["createTextEditorDecorationType"])) return;

  const colors = new Map<vscode.DiagnosticSeverity, string>([
    [vscode.DiagnosticSeverity.Error, "editorError.foreground"],
    [vscode.DiagnosticSeverity.Warning, "editorWarning.foreground"],
    [vscode.DiagnosticSeverity.Information, "editorInfo.foreground"],
    [vscode.DiagnosticSeverity.Hint, "editorHint.foreground"],
  ]);
  const decorationTypes = new Map<vscode.DiagnosticSeverity, vscode.TextEditorDecorationType>();
  for (const [severity, color] of colors) {
    const decoration = vscode.window.createTextEditorDecorationType({
      after: {
        color: new vscode.ThemeColor(color),
        fontStyle: "italic",
        margin: "0 0 0 1.5rem",
      },
      rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
    });
    decorationTypes.set(severity, decoration);
    context.subscriptions.push(decoration);
  }

  const clear = (editor: vscode.TextEditor): void => {
    for (const decoration of decorationTypes.values()) editor.setDecorations(decoration, []);
  };

  const render = (editor: vscode.TextEditor): void => {
    const current = settings();
    if (!current.enabled) {
      clear(editor);
      return;
    }
    const diagnostics = vscode.languages.getDiagnostics(editor.document.uri);
    const lines = inlineDiagnosticLines(diagnostics, current.maxLength);
    const bySeverity = new Map<vscode.DiagnosticSeverity, vscode.DecorationOptions[]>();
    for (const line of lines) {
      if (line.line < 0 || line.line >= editor.document.lineCount) continue;
      const end = editor.document.lineAt(line.line).range.end;
      const severity = line.severity as vscode.DiagnosticSeverity;
      const options = bySeverity.get(severity) ?? [];
      options.push({
        range: new vscode.Range(end, end),
        renderOptions: { after: { contentText: line.text } },
        hoverMessage: line.text,
      });
      bySeverity.set(severity, options);
    }
    for (const [severity, decoration] of decorationTypes) {
      editor.setDecorations(decoration, bySeverity.get(severity) ?? []);
    }
  };

  const renderVisible = (): void => {
    for (const editor of vscode.window.visibleTextEditors) render(editor);
  };

  const diagnosticsEvent = languages["onDidChangeDiagnostics"];
  if (isFunction(diagnosticsEvent)) {
    context.subscriptions.push(vscode.languages.onDidChangeDiagnostics((event) => {
      const changed = new Set(event.uris.map((uri) => uri.toString()));
      for (const editor of vscode.window.visibleTextEditors) {
        if (changed.has(editor.document.uri.toString())) render(editor);
      }
    }));
  }
  if (isFunction(window["onDidChangeVisibleTextEditors"])) {
    context.subscriptions.push(vscode.window.onDidChangeVisibleTextEditors(renderVisible));
  }
  const workspace = vscode.workspace as unknown as Record<string, unknown>;
  if (isFunction(workspace["onDidChangeConfiguration"])) {
    context.subscriptions.push(vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("renown.inlineDiagnostics")) renderVisible();
    }));
  }
  renderVisible();
}
