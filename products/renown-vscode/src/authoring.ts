import { relative, sep } from "node:path";

import type * as vscode from "vscode";

import {
  markdownProfile,
  isRagNameRunCode,
  inspectRenownGrammarVersion,
  metaTree,
  occurrenceLexeme,
  parseDocument,
  profileForPath,
  type RagId,
  type RagTree,
  type RenownGrammarVersion,
} from "../../../packages/renown-core/src/index.ts";

import {
  definitionStateFor,
  ensureCanonicalDefinitionCards,
  type BatchDefinitionRepairOutcome,
  type DefinitionObligation,
  type DefinitionStateKind,
  type RootOccurrenceIdentity,
} from "./definition-repair.js";

import { analyzeAuthoringDocument, pinEditsFor, completedOccurrences, type AuthoringOccurrence } from "@soverain/renown-authoring";

export { eligibleDefinitionSourcePath, analyzeAuthoringDocument, registerUndeclaredHandles, byteToCharIndex, pinEditsFor, completedOccurrences } from "@soverain/renown-authoring";

export type { AuthoringOccurrence, AuthoringAnalysis, PinEdit, CompletedChange } from "@soverain/renown-authoring";

function closesToken(insertedText: string, grammarVersion: RenownGrammarVersion): boolean {
  if (insertedText.length === 1) {
    return !isRagNameRunCode(insertedText.charCodeAt(0), grammarVersion);
  }
  return insertedText.length > 1;
}

export type { DefinitionObligation, DefinitionStateKind, RootOccurrenceIdentity } from "./definition-repair.js";

function vscodeApi(): typeof import("vscode") {
  // Delayed so pure parser/transaction tests do not need an extension host.
  return require("vscode") as typeof import("vscode");
}

function relativeDocumentPath(corpusRoot: string, documentPath: string): string {
  return relative(corpusRoot, documentPath).split(sep).join("/");
}

export interface AuthoringHostOptions {
  readonly corpusForDocument: (document: vscode.TextDocument) => string | null;
  readonly enabled: () => boolean;
  readonly corpusChanged: (corpusRoot: string) => void;
}

function writableDocument(document: vscode.TextDocument): boolean {
  return (document.uri.scheme === "file" && document.languageId === "renown") || document.uri.scheme === "reknown-rnd";
}

/** Installs parser-recognized completion registration and source pins. */
export function installAuthoring(context: vscode.ExtensionContext, options: AuthoringHostOptions): void {
  const api = vscodeApi();
  const workspace = api.workspace as unknown as Record<string, unknown>;
  if (typeof workspace["onDidChangeTextDocument"] !== "function") return;
  let applyingPins = false;
  context.subscriptions.push(api.workspace.onDidChangeTextDocument((event) => {
    if (applyingPins || !options.enabled() || !writableDocument(event.document) || event.contentChanges.length === 0) return;
    const changes = event.contentChanges.map((entry) => ({
      startOffset: event.document.offsetAt(entry.range.start),
      insertedText: entry.text,
      startLine: entry.range.start.line,
    }));
    const grammarVersion = inspectRenownGrammarVersion(event.document.getText()).grammarVersion;
    if (!changes.some((change) => closesToken(change.insertedText, grammarVersion))) return;
    const editor = api.window.activeTextEditor;
    if (editor === undefined || editor.document.uri.toString() !== event.document.uri.toString()) return;
    const corpusRoot = options.corpusForDocument(event.document);
    if (corpusRoot === null) return;
    const text = event.document.getText();
    const analysis = analyzeAuthoringDocument(corpusRoot, event.document.uri.fsPath, text, process.env);
    if (!analysis.ok) return;
    const completed = new Map<string, AuthoringOccurrence>();
    for (const change of changes) {
      for (const occurrence of completedOccurrences(text, analysis.occurrences, change)) completed.set(occurrence.id, occurrence);
    }
    if (completed.size === 0) return;
    const selected = [...completed.values()];
    const frozen = selected.filter((occurrence) => occurrence.frozen);
    for (const occurrence of frozen) void api.window.showErrorMessage(`Renown: ^${occurrence.handle} is frozen; new uses are not allowed.`);
    // Typing is buffer-only. Definition cards are preflighted/published from
    // the explicit save path so abandoning an editor cannot create durable
    // corpus files or commits.
    const pinEdits = pinEditsFor(text, selected.filter((occurrence) => !occurrence.frozen));
    if (pinEdits.length === 0) return;
    applyingPins = true;
    void editor.edit((builder) => {
      for (const edit of pinEdits) builder.insert(event.document.positionAt(edit.offset), edit.text);
    }, { undoStopBefore: false, undoStopAfter: false }).then(
      () => { applyingPins = false; },
      () => { applyingPins = false; },
    );
  }));
  if (typeof workspace["onWillSaveTextDocument"] === "function") context.subscriptions.push(api.workspace.onWillSaveTextDocument((event) => {
    if (!options.enabled() || event.document.uri.scheme !== "file" || event.document.languageId !== "renown") return;
    const corpusRoot = options.corpusForDocument(event.document);
    if (corpusRoot === null) return;
    const analysis = analyzeAuthoringDocument(corpusRoot, event.document.uri.fsPath, event.document.getText(), process.env);
    if (!analysis.ok) return;
    const missing = analysis.obligations.filter((obligation) => obligation.state.kind === "missing-card");
    if (missing.length === 0) return;
    const outcome = ensureCanonicalDefinitionCards(corpusRoot, missing.map((obligation) => ({ handle: obligation.handle })), {
      operation: "save-document-definitions",
      subject: `chore(renown): define rags for ${relativeDocumentPath(corpusRoot, event.document.uri.fsPath)}`,
    });
    if (!outcome.ok) void api.window.showErrorMessage(outcome.message);
    else if (outcome.changed) options.corpusChanged(corpusRoot);
  }));
}
