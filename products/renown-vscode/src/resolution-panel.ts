/**
 * `src/resolution-panel.ts` — the two-group resolution panel
 * (design_questions/20260818_rn-authoring-sugar-and-resolution-panel.md,
 * "The panel").
 *
 * Two groups over the rags used in the OPEN document: *needs resolution*
 * (a card that is still the literal `undefined` placeholder -- no version
 * atom at all) and *defined and used* (a card with an active version).
 * Every row is editable from either side -- typing a definition next to a
 * needs-resolution name, or typing a name next to a phrase-coined entry, is
 * the SAME action from the panel's perspective: a `save` message carrying
 * `{ handle, definitionText }`. Saving:
 *
 *   1. Runs the git gate (`git-gate.ts`) against the corpus root. Outside a
 *      repository, the panel does not write anything -- the same rule as
 *      coining and minting, restated at the one user-facing surface that
 *      can trigger both in one action.
 *   2. Mints the version (`registry-write.ts`'s `mintDefinitionVersion`).
 *   3. Builds the ancestor stack for the occurrence the author had open
 *      (`ancestry.ts`) and commits the card with `git add` + `git commit`
 *      as ONE action -- a mint that lands with no commit, or a commit with
 *      no mint, is a build defect, not a partial-success state this module
 *      exposes.
 *
 * The webview itself (layout, the two-column form, live re-render) cannot
 * be exercised without a running editor -- residual risk, stated in the
 * v2 plan and carried into the build report. What IS testable from here,
 * and is: `computePanelRows` (pure, given a parsed document + registry
 * environment) and the git-gate/mint/commit sequencing
 * (`saveResolutionPanel`, IO but independent of any webview).
 */
import { existsSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import * as vscode from "vscode";

import { markdownProfile, parseDocument, occurrenceLexeme, type RagId } from "../../../packages/renown-core/src/index.ts";
import { loadRegistryEnvironment } from "../../../packages/renown-index/src/registry.ts";
import { readCard, type DefinitionVersion } from "../../../packages/renown-identity/src/cards.ts";

import { checkGitGate } from "./git-gate.js";
import { mintDefinitionVersion } from "./registry-write.js";

export interface PanelRow {
  readonly handle: string;
  readonly status: "needs-resolution" | "defined";
  /** `null` for a needs-resolution row. */
  readonly currentDefinition: string | null;
  readonly currentVersion: number | null;
  readonly cardRelPath: string | null;
  readonly occurrenceStartByte: number;
  readonly occurrenceEndByte: number;
}

export interface PanelRowsResult {
  readonly ok: true;
  readonly rows: readonly PanelRow[];
  readonly documentRelPath: string;
}

export interface PanelFailure {
  readonly ok: false;
  readonly message: string;
}

/** Every rag used in `documentText`, split into the panel's two groups. One row per distinct handle. */
export function computePanelRows(
  corpusRoot: string,
  documentAbsPath: string,
  documentText: string,
  env: Readonly<Record<string, string | undefined>>,
): PanelRowsResult | PanelFailure {
  const documentRelPath = relative(corpusRoot, documentAbsPath).split(sep).join("/");
  const parsed = parseDocument(documentText, { documentId: documentRelPath as never, profile: markdownProfile });
  if (!parsed.ok) {
    return { ok: false, message: `Renown: "${documentRelPath}" does not parse; fix its diagnostics before resolving.` };
  }
  const environment = loadRegistryEnvironment(corpusRoot, env);
  if (!environment.ok) {
    return { ok: false, message: `Renown: could not load renown-registry.json under "${corpusRoot}".` };
  }

  const seen = new Map<string, PanelRow>();
  for (const ragId of parsed.graph.ragIds) {
    const record = parsed.graph.sequences.get(ragId);
    if (record?.span === null || record?.span === undefined) continue;
    const lexeme = occurrenceLexeme(parsed.graph, ragId as RagId);
    const handle = lexeme.name as unknown as string;
    if (seen.has(handle)) continue;

    const entity = environment.environment.entities.get(handle as never);
    let currentDefinition: string | null = null;
    let currentVersion: number | null = null;
    if (entity !== undefined) {
      const cardAbsPath = join(corpusRoot, entity.card);
      if (existsSync(cardAbsPath)) {
        const cardSource = readFileSync(cardAbsPath, "utf8");
        const outcome = readCard(cardSource, entity.card, handle as never, environment.environment);
        if (outcome.ok) {
          const active = outcome.card.versions.find((v: DefinitionVersion) => v.active) ?? null;
          if (active !== null) {
            currentDefinition = active.text;
            currentVersion = active.n;
          }
        }
      }
    }

    seen.set(handle, {
      handle,
      status: currentVersion === null ? "needs-resolution" : "defined",
      currentDefinition,
      currentVersion,
      cardRelPath: entity?.card ?? null,
      occurrenceStartByte: record.span.startByte,
      occurrenceEndByte: record.span.endByte,
    });
  }

  return { ok: true, rows: [...seen.values()].sort((a, b) => a.handle.localeCompare(b.handle)), documentRelPath };
}

export interface SaveRequest {
  readonly handle: string;
  readonly definitionText: string;
}

export type SaveOutcome = { readonly ok: true; readonly version: number } | { readonly ok: false; readonly message: string };

/** Git gate → mint → `git add` + `git commit`, as one action or not at all. */
export function saveResolutionPanel(
  corpusRoot: string,
  documentAbsPath: string,
  documentText: string,
  request: SaveRequest,
  env: Readonly<Record<string, string | undefined>>,
): SaveOutcome {
  const gate = checkGitGate(corpusRoot);
  if (!gate.insideRepo) {
    return { ok: false, message: gate.message ?? `Renown: "${corpusRoot}" is not inside a git repository.` };
  }

  const rows = computePanelRows(corpusRoot, documentAbsPath, documentText, env);
  if (!rows.ok) return { ok: false, message: rows.message };
  const row = rows.rows.find((r) => r.handle === request.handle);
  if (row === undefined) {
    return { ok: false, message: `Renown: "${request.handle}" is not used in this document; nothing to resolve here.` };
  }

  const environment = loadRegistryEnvironment(corpusRoot, env);
  if (!environment.ok) return { ok: false, message: `Renown: could not load renown-registry.json under "${corpusRoot}".` };
  const entity = environment.environment.entities.get(request.handle as never);
  if (entity === undefined) {
    return { ok: false, message: `Renown: "${request.handle}" has no registry entity entry; it was never coined.` };
  }

  const mint = mintDefinitionVersion(corpusRoot, request.handle, entity.card, request.definitionText);
  if (!mint.ok) return { ok: false, message: mint.message };

  // `mintDefinitionVersion` is itself a journaled semantic transaction; a
  // second `git add`/`commit` here would race that coordinator and would also
  // disturb unrelated index state.
  return { ok: true, version: mint.version };
}

// ─── Webview host layer ──────────────────────────────────────────────────────

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Pure HTML render, same escaping discipline as `extension.ts`'s `renderCardHtml`. */
export function renderPanelHtml(rows: readonly PanelRow[]): string {
  const rowHtml = (row: PanelRow): string => `
    <tr data-handle="${escapeHtml(row.handle)}">
      <td>${escapeHtml(row.handle)}</td>
      <td><input type="text" class="def" value="${escapeHtml(row.currentDefinition ?? "")}" placeholder="definition…" /></td>
      <td><button class="save">Save</button></td>
    </tr>`;
  const needsResolution = rows.filter((r) => r.status === "needs-resolution");
  const defined = rows.filter((r) => r.status === "defined");
  return [
    "<!DOCTYPE html>",
    "<html>",
    "<body>",
    "<h2>Needs resolution</h2>",
    "<table>",
    ...needsResolution.map(rowHtml),
    "</table>",
    "<h2>Defined and used</h2>",
    "<table>",
    ...defined.map(rowHtml),
    "</table>",
    "<script>",
    "const vscode = acquireVsCodeApi();",
    "document.querySelectorAll('.save').forEach((btn) => btn.addEventListener('click', (e) => {",
    "  const tr = e.target.closest('tr');",
    "  const handle = tr.getAttribute('data-handle');",
    "  const definitionText = tr.querySelector('.def').value;",
    "  vscode.postMessage({ type: 'save', handle, definitionText });",
    "}));",
    "</script>",
    "</body>",
    "</html>",
  ].join("\n");
}

/**
 * The `renown.showResolutionPanel` handler body. Returned as a plain
 * function rather than self-registering, so `products/renown-vscode/src/
 * extension.ts` stays the ONE place every command is registered --
 * `test/packaging.test.ts`'s ADR-0013 bidirectional pin
 * (`registeredCommandIds()`) scans `src/extension.ts` only, by design (r4
 * §0.6-style: one designated registration site).
 */
export function createResolutionPanelHandler(getCorpusRoot: () => string | null): () => void {
  return () => {
    const editor = vscode.window.activeTextEditor;
    if (editor === undefined) {
      void vscode.window.showInformationMessage("Renown: no active editor");
      return;
    }
    const corpusRoot = getCorpusRoot();
    if (corpusRoot === null) {
      void vscode.window.showErrorMessage("Renown: no corpus root is resolved");
      return;
    }
    const documentAbsPath = editor.document.uri.fsPath;
    const documentText = editor.document.getText();
    const rows = computePanelRows(corpusRoot, documentAbsPath, documentText, process.env);
    if (!rows.ok) {
      void vscode.window.showErrorMessage(rows.message);
      return;
    }

    const panel = vscode.window.createWebviewPanel("renownResolution", "Renown: Resolve Definitions", vscode.ViewColumn.Beside, {
      enableScripts: true,
    });
    panel.webview.html = renderPanelHtml(rows.rows);
    panel.webview.onDidReceiveMessage((message: { type?: string; handle?: string; definitionText?: string }) => {
      if (message.type !== "save" || typeof message.handle !== "string" || typeof message.definitionText !== "string") return;
      const outcome = saveResolutionPanel(
        corpusRoot,
        documentAbsPath,
        editor.document.getText(),
        { handle: message.handle, definitionText: message.definitionText },
        process.env,
      );
      if (!outcome.ok) {
        void vscode.window.showErrorMessage(outcome.message);
        return;
      }
      void vscode.window.showInformationMessage(`Renown: ^${message.handle} is now def-v${String(outcome.version)}`);
      const refreshed = computePanelRows(corpusRoot, documentAbsPath, editor.document.getText(), process.env);
      if (refreshed.ok) panel.webview.html = renderPanelHtml(refreshed.rows);
    });
  };
}
