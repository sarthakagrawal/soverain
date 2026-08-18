import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";

import { loadRegistryEnvironment } from "../../../packages/renown-index/src/registry.ts";
import { readCard } from "../../../packages/renown-identity/src/cards.ts";
import { analyzeAuthoringDocument } from "./authoring.js";
import { saveResolutionPanel } from "./resolution-panel.js";
import { buildVersionLens, selectVersionText, type VersionChoice } from "./version-lens.js";

export type ViewerSection =
  | "Pending / Blocked"
  | "Needs Definition Here"
  | "Defined Here"
  | "Corpus Backlog"
  | "Frozen / Invalid"
  | "All Rags";

export interface DefinitionViewerRow {
  readonly handle: string;
  readonly section: ViewerSection;
  readonly useCount: number;
  readonly pins: readonly number[];
  readonly activeVersion: number | null;
  readonly selectedVersion: number | null;
  readonly definition: string | null;
  readonly cardPath: string | null;
  readonly frozen: boolean;
  readonly failure: string | null;
}

export type DefinitionViewerModel =
  | { readonly ok: true; readonly document: string; readonly rows: readonly DefinitionViewerRow[] }
  | { readonly ok: false; readonly message: string };

export function buildDefinitionViewerModel(
  corpusRoot: string,
  documentPath: string,
  text: string,
  choice: VersionChoice,
  env: Readonly<Record<string, string | undefined>>,
): DefinitionViewerModel {
  const environment = loadRegistryEnvironment(corpusRoot, env);
  if (!environment.ok) return { ok: false, message: `Renown: could not load the registry under "${corpusRoot}".` };
  const analysis = analyzeAuthoringDocument(corpusRoot, documentPath, text, env);
  if (!analysis.ok) return { ok: false, message: analysis.message };
  const lens = buildVersionLens(corpusRoot, documentPath, text, env);
  if (!lens.ok) return { ok: false, message: lens.message };

  const byHandle = new Map<string, typeof analysis.occurrences>();
  for (const occurrence of analysis.occurrences) {
    const current = byHandle.get(occurrence.handle) ?? [];
    byHandle.set(occurrence.handle, [...current, occurrence]);
  }
  const allHandles = new Set<string>([
    ...byHandle.keys(),
    ...[...environment.environment.entities.keys()].map(String),
    ...[...environment.environment.propositions.keys()].map(String),
  ]);
  const rows: DefinitionViewerRow[] = [];
  for (const handle of [...allHandles].sort()) {
    const occurrences = byHandle.get(handle) ?? [];
    const declaration = environment.environment.entities.get(handle as never) ?? environment.environment.propositions.get(handle as never);
    const cardPath = declaration?.card ?? null;
    let activeVersion: number | null = null;
    let definition: string | null = null;
    let frozen = false;
    let failure: string | null = null;
    if (cardPath !== null && existsSync(join(corpusRoot, cardPath))) {
      const outcome = readCard(readFileSync(join(corpusRoot, cardPath), "utf8"), cardPath, handle as never, environment.environment);
      if (outcome.ok) {
        frozen = outcome.card.frozen;
        const active = outcome.card.versions.find((version) => version.active) ?? null;
        activeVersion = active?.n ?? null;
        definition = active?.text ?? null;
      } else if (!/\nundefined\n?$/.test(readFileSync(join(corpusRoot, cardPath), "utf8"))) {
        failure = outcome.findings.map((finding) => finding.message).join("; ") || "invalid card";
      }
    } else if (cardPath !== null) {
      failure = "card file is missing";
    }
    const selected = lens.occurrences.find((occurrence) => occurrence.handle === handle);
    const selectedText = selected === undefined ? null : selectVersionText(selected, choice);
    const section: ViewerSection =
      frozen || failure !== null
          ? "Frozen / Invalid"
          : cardPath === null && occurrences.length > 0
            ? "Pending / Blocked"
          : occurrences.length === 0
            ? "Corpus Backlog"
            : activeVersion === null
              ? "Needs Definition Here"
              : "Defined Here";
    rows.push({
      handle,
      section,
      useCount: occurrences.length,
      pins: [...new Set(occurrences.flatMap((occurrence) => occurrence.pin === null ? [] : [occurrence.pin]))].sort((a, b) => a - b),
      activeVersion,
      selectedVersion: selectedText?.n ?? activeVersion,
      definition: selectedText?.text ?? definition,
      cardPath,
      frozen,
      failure,
    });
  }
  return { ok: true, document: documentPath, rows };
}

function escapeHtml(input: string): string {
  return input.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function renderDefinitionViewerHtml(model: DefinitionViewerModel, nonce: string, cspSource: string): string {
  if (!model.ok) {
    return `<!doctype html><html><body><p>${escapeHtml(model.message)}</p></body></html>`;
  }
  const sections: ViewerSection[] = ["Pending / Blocked", "Needs Definition Here", "Defined Here", "Corpus Backlog", "Frozen / Invalid", "All Rags"];
  const row = (item: DefinitionViewerRow): string => {
    const version = item.selectedVersion === null ? "undefined" : `def-v${String(item.selectedVersion)}`;
    const detail = item.failure ?? item.definition ?? "Definition owed.";
    const action = item.activeVersion === null && !item.frozen && item.cardPath !== null
      ? `<textarea class="definition" aria-label="Definition for ${escapeHtml(item.handle)}"></textarea><button data-action="save">Define</button>`
      : item.cardPath === null ? "" : `<button data-action="open">Open card</button>`;
    return `<article data-handle="${escapeHtml(item.handle)}"><header><code>^${escapeHtml(item.handle)}</code> <span>${escapeHtml(version)}</span></header><p>${String(item.useCount)} use(s); pins: ${escapeHtml(item.pins.length === 0 ? "none" : item.pins.map((pin) => `v${String(pin)}`).join(", "))}</p><p>${escapeHtml(detail)}</p>${action}</article>`;
  };
  const body = sections.map((section) => {
    const rows = section === "All Rags" ? model.rows : model.rows.filter((item) => item.section === section);
    return `<section><h2>${escapeHtml(section)}</h2>${rows.map(row).join("") || "<p>None.</p>"}</section>`;
  }).join("");
  return [
    "<!doctype html><html><head>",
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${escapeHtml(cspSource)} 'unsafe-inline'; script-src 'nonce-${escapeHtml(nonce)}';">`,
    "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><style>body{font-family:var(--vscode-font-family)}article{border-bottom:1px solid var(--vscode-panel-border);padding:.6rem 0}textarea{width:100%;min-height:4rem}header{display:flex;gap:.5rem}input{width:100%}</style></head><body>",
    `<input id="search" type="search" placeholder="Search all rags" aria-label="Search all rags">${body}`,
    `<script nonce="${escapeHtml(nonce)}">const vscode=acquireVsCodeApi();document.body.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const a=b.closest('article');vscode.postMessage({type:b.dataset.action,handle:a.dataset.handle,definitionText:a.querySelector('textarea')?.value??''});});document.querySelector('#search').addEventListener('input',e=>{const q=e.target.value.toLowerCase();document.querySelectorAll('article').forEach(a=>a.hidden=!a.dataset.handle.toLowerCase().includes(q));});</script>`,
    "</body></html>",
  ].join("");
}

export interface DefinitionViewerOptions {
  readonly corpusFor: (document: vscode.TextDocument) => string | null;
  readonly lensFor: (uri: string) => VersionChoice;
  readonly reload: (corpusRoot: string) => void;
}

export class DefinitionViewerController implements vscode.Disposable {
  #panel: vscode.WebviewPanel | null = null;
  #closedByUser = false;
  #openedOnce = false;
  #document: vscode.TextDocument | null = null;
  readonly #disposables: vscode.Disposable[] = [];

  constructor(private readonly options: DefinitionViewerOptions) {}

  install(context: vscode.ExtensionContext): void {
    const window = vscode.window as unknown as Record<string, unknown>;
    const workspace = vscode.workspace as unknown as Record<string, unknown>;
    if (typeof window["onDidChangeActiveTextEditor"] === "function") {
      this.#disposables.push(vscode.window.onDidChangeActiveTextEditor((editor) => this.follow(editor, false)));
    }
    if (typeof workspace["onDidChangeTextDocument"] === "function") {
      this.#disposables.push(vscode.workspace.onDidChangeTextDocument((event) => {
        if (event.document === this.#document) this.render();
      }));
    }
    context.subscriptions.push(this, ...this.#disposables);
    this.follow(vscode.window.activeTextEditor, false);
  }

  private eligible(editor: vscode.TextEditor | undefined): editor is vscode.TextEditor {
    return editor !== undefined && ((editor.document.uri.scheme === "file" && editor.document.languageId === "renown") || editor.document.uri.scheme === "reknown-rnd");
  }

  follow(editor: vscode.TextEditor | undefined, explicit: boolean): void {
    if (!this.eligible(editor)) return;
    this.#document = editor.document;
    if (explicit) this.#closedByUser = false;
    if (this.#panel === null && ((!this.#openedOnce && !this.#closedByUser) || explicit)) this.open();
    else this.render();
  }

  open(): void {
    if (this.#document === null) return;
    this.#openedOnce = true;
    this.#panel = vscode.window.createWebviewPanel("renownDefinitionViewer", "Renown Definitions", vscode.ViewColumn.Beside, { enableScripts: true, retainContextWhenHidden: true });
    this.#panel.onDidDispose(() => {
      this.#panel = null;
      this.#closedByUser = true;
    });
    this.#panel.webview.onDidReceiveMessage((message: { type?: string; handle?: string; definitionText?: string }) => this.receive(message));
    this.render();
  }

  private receive(message: { type?: string; handle?: string; definitionText?: string }): void {
    if (this.#document === null || typeof message.handle !== "string") return;
    const corpusRoot = this.options.corpusFor(this.#document);
    if (corpusRoot === null) return;
    const model = buildDefinitionViewerModel(corpusRoot, this.#document.uri.fsPath, this.#document.getText(), this.options.lensFor(this.#document.uri.toString()), process.env);
    if (!model.ok) return;
    const row = model.rows.find((item) => item.handle === message.handle);
    if (row === undefined) return;
    if (message.type === "open" && row.cardPath !== null) {
      void vscode.window.showTextDocument(vscode.Uri.file(join(corpusRoot, row.cardPath)), { preview: false });
    } else if (message.type === "save" && typeof message.definitionText === "string") {
      const outcome = saveResolutionPanel(corpusRoot, this.#document.uri.fsPath, this.#document.getText(), { handle: message.handle, definitionText: message.definitionText }, process.env);
      if (!outcome.ok) void vscode.window.showErrorMessage(outcome.message);
      else {
        this.options.reload(corpusRoot);
        this.render();
      }
    }
  }

  render(): void {
    if (this.#panel === null || this.#document === null) return;
    const corpusRoot = this.options.corpusFor(this.#document);
    const model = corpusRoot === null
      ? { ok: false as const, message: "Renown: this document is not inside an active corpus." }
      : buildDefinitionViewerModel(corpusRoot, this.#document.uri.fsPath, this.#document.getText(), this.options.lensFor(this.#document.uri.toString()), process.env);
    this.#panel.webview.html = renderDefinitionViewerHtml(model, randomBytes(16).toString("hex"), this.#panel.webview.cspSource);
  }

  dispose(): void {
    this.#panel?.dispose();
    for (const disposable of this.#disposables) disposable.dispose();
  }
}
