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
import { loadRegistryEnvironment } from "../../../packages/renown-index/src/registry.ts";
import {
  definitionStateFor,
  ensureCanonicalDefinitionCards,
  type BatchDefinitionRepairOutcome,
  type DefinitionObligation,
  type DefinitionStateKind,
  type RootOccurrenceIdentity,
} from "./definition-repair.js";

export type { DefinitionObligation, DefinitionStateKind, RootOccurrenceIdentity } from "./definition-repair.js";

function vscodeApi(): typeof import("vscode") {
  // Delayed so pure parser/transaction tests do not need an extension host.
  return require("vscode") as typeof import("vscode");
}

function relativeDocumentPath(corpusRoot: string, documentPath: string): string {
  return relative(corpusRoot, documentPath).split(sep).join("/");
}

export interface AuthoringOccurrence {
  readonly id: string;
  readonly handle: string;
  readonly startByte: number;
  readonly endByte: number;
  readonly startLine: number;
  readonly endLine: number;
  readonly pin: number | null;
  readonly activeVersion: number | null;
  readonly declared: boolean;
  readonly frozen: boolean;
  readonly parentOccurrenceId: string | null;
  readonly rootOccurrenceId: string;
  readonly definitionState: DefinitionStateKind;
  readonly cardPath: string;
  readonly failure: string | null;
}

export type AuthoringAnalysis =
  | {
      readonly ok: true;
      readonly occurrences: readonly AuthoringOccurrence[];
      readonly obligations: readonly DefinitionObligation[];
      /** Compatibility name: handles whose canonical card is still missing. */
      readonly undeclared: readonly string[];
    }
  | { readonly ok: false; readonly message: string };

function versionPin(tree: RagTree): number | null {
  for (const child of tree.children) {
    if (child.name !== "def-v" || child.modifier?.kind !== "scalar") continue;
    const n = Number(child.modifier.value);
    if (Number.isInteger(n) && n > 0) return n;
  }
  return null;
}

export function eligibleDefinitionSourcePath(documentPath: string): boolean {
  return documentPath.endsWith(".rn") || documentPath.endsWith(".rnd");
}

/**
 * Reads every user-authored direct and meta-rag from the parser graph. A typed
 * tag declaration is orthogonal to canonical definition identity. Generated
 * direct def-vN pins and registered definition-card documents are excluded by
 * their structural context rather than by their spelling.
 */
export function analyzeAuthoringDocument(
  corpusRoot: string,
  documentPath: string,
  text: string,
  env: Readonly<Record<string, string | undefined>>,
): AuthoringAnalysis {
  if (!eligibleDefinitionSourcePath(documentPath)) return { ok: true, occurrences: [], obligations: [], undeclared: [] };
  const profile = profileForPath(documentPath) ?? markdownProfile;
  const parsed = parseDocument(text, { documentId: documentPath as never, profile });
  if (!parsed.ok) return { ok: false, message: `Renown: "${documentPath}" must parse before completed rags can be registered.` };
  const environment = loadRegistryEnvironment(corpusRoot, env);
  if (!environment.ok) return { ok: false, message: `Renown: could not load the registry for "${documentPath}".` };

  const documentRelPath = relative(corpusRoot, documentPath).split(sep).join("/");
  const registeredCards = new Set<string>([
    ...[...environment.environment.entities.values()].map((entry) => entry.card),
    ...[...environment.environment.propositions.values()].flatMap((entry) => entry.card === null ? [] : [entry.card]),
  ]);
  if (registeredCards.has(documentRelPath)) return { ok: true, occurrences: [], obligations: [], undeclared: [] };

  const stateCache = new Map<string, ReturnType<typeof definitionStateFor>>();
  const occurrences: AuthoringOccurrence[] = [];
  const rootFor = (id: RagId): RagId => {
    let cursor = id;
    for (;;) {
      const target = parsed.graph.sequences.get(cursor)?.sequence[0];
      if (target === null || !parsed.graph.ragIds.has(target as RagId)) return cursor;
      cursor = target as RagId;
    }
  };
  for (const ragId of parsed.graph.ragIds) {
    const record = parsed.graph.sequences.get(ragId);
    if (record?.span === null || record?.span === undefined) continue;
    const target = record.sequence[0];
    const lexeme = occurrenceLexeme(parsed.graph, ragId);
    const handle = lexeme.name as unknown as string;
    const parentOccurrenceId = target !== null && parsed.graph.ragIds.has(target as RagId) ? target as unknown as string : null;
    if (parentOccurrenceId !== null && handle === "def-v" && lexeme.modifier?.kind === "scalar" && Number(lexeme.modifier.value) > 0) continue;
    const declared = environment.environment.entities.has(lexeme.name as never) || environment.environment.propositions.has(lexeme.name as never);
    let state = stateCache.get(handle);
    if (state === undefined) {
      state = definitionStateFor(corpusRoot, handle, environment.environment);
      stateCache.set(handle, state);
    }
    const rootOccurrenceId = rootFor(ragId) as unknown as string;
    occurrences.push({
      id: ragId as unknown as string,
      handle,
      startByte: record.span.startByte,
      endByte: record.span.endByte,
      startLine: record.span.startLine,
      endLine: record.span.endLine,
      pin: versionPin(metaTree(parsed.graph, ragId)),
      activeVersion: state.activeVersion,
      declared,
      frozen: state.frozen,
      parentOccurrenceId,
      rootOccurrenceId,
      definitionState: state.kind,
      cardPath: state.cardPath,
      failure: state.reason,
    });
  }
  occurrences.sort((a, b) => a.startByte - b.startByte);
  const obligations: DefinitionObligation[] = [];
  for (const [handle, state] of [...stateCache.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const roots = new Map<string, RootOccurrenceIdentity>();
    for (const occurrence of occurrences.filter((candidate) => candidate.handle === handle)) {
      const root = parsed.graph.sequences.get(occurrence.rootOccurrenceId as RagId)?.span;
      if (root === null || root === undefined) continue;
      roots.set(occurrence.rootOccurrenceId, {
        documentId: documentPath,
        occurrenceId: occurrence.rootOccurrenceId,
        startByte: root.startByte,
        endByte: root.endByte,
      });
    }
    obligations.push({ handle, roots: [...roots.values()].sort((a, b) => a.startByte - b.startByte), state });
  }
  return {
    ok: true,
    occurrences,
    obligations,
    undeclared: obligations.filter((obligation) => obligation.state.kind === "missing-card").map((obligation) => obligation.handle),
  };
}

export function registerUndeclaredHandles(corpusRoot: string, handles: readonly string[]): BatchDefinitionRepairOutcome | null {
  if (handles.length === 0) return null;
  return ensureCanonicalDefinitionCards(corpusRoot, [...new Set(handles)].map((handle) => ({ handle })), {
    operation: "auto-register",
  });
}

export function byteToCharIndex(text: string, byteOffset: number): number {
  let bytes = 0;
  let index = 0;
  while (index < text.length && bytes < byteOffset) {
    const point = text.codePointAt(index);
    if (point === undefined) break;
    const value = String.fromCodePoint(point);
    bytes += Buffer.byteLength(value, "utf8");
    index += value.length;
  }
  return index;
}

export interface PinEdit {
  readonly offset: number;
  readonly text: string;
  readonly handle: string;
  readonly version: number;
}

/** Builds reverse-applicable pin insertions without rewriting source text. */
export function pinEditsFor(text: string, occurrences: readonly AuthoringOccurrence[]): readonly PinEdit[] {
  const edits: PinEdit[] = [];
  for (const occurrence of occurrences) {
    if (occurrence.pin !== null || occurrence.activeVersion === null || occurrence.frozen) continue;
    const end = byteToCharIndex(text, occurrence.endByte);
    if (text[end] === "(") {
      edits.push({ offset: end + 1, text: `def-v${String(occurrence.activeVersion)},`, handle: occurrence.handle, version: occurrence.activeVersion });
    } else {
      edits.push({ offset: end, text: `(def-v${String(occurrence.activeVersion)})`, handle: occurrence.handle, version: occurrence.activeVersion });
    }
  }
  return edits.sort((a, b) => b.offset - a.offset);
}

export interface CompletedChange {
  readonly startOffset: number;
  readonly insertedText: string;
  readonly startLine: number;
}

function closesToken(insertedText: string, grammarVersion: RenownGrammarVersion): boolean {
  if (insertedText.length === 1) {
    return !isRagNameRunCode(insertedText.charCodeAt(0), grammarVersion);
  }
  return insertedText.length > 1;
}

/** Selects only occurrences completed by this change, leaving legacy uses to migration. */
export function completedOccurrences(
  text: string,
  occurrences: readonly AuthoringOccurrence[],
  change: CompletedChange,
): readonly AuthoringOccurrence[] {
  const occurrenceRoot = (occurrence: AuthoringOccurrence): string => occurrence.rootOccurrenceId ?? occurrence.id;
  const grammarVersion = inspectRenownGrammarVersion(text).grammarVersion;
  if (!closesToken(change.insertedText, grammarVersion)) return [];
  const endOffset = change.startOffset + change.insertedText.length;
  const startByte = Buffer.byteLength(text.slice(0, change.startOffset), "utf8");
  const endByte = Buffer.byteLength(text.slice(0, endOffset), "utf8");
  if (change.insertedText.length > 1 || change.insertedText.includes("\n")) {
    const completedLines = change.insertedText.split(/\r?\n/).length - 1;
    const matched = occurrences.filter((occurrence) =>
      (occurrence.startByte >= startByte && occurrence.startByte <= endByte) ||
      (completedLines > 0 && occurrence.startLine - 1 >= change.startLine && occurrence.startLine - 1 < change.startLine + completedLines),
    );
    const roots = new Set(matched.map(occurrenceRoot));
    return occurrences.filter((occurrence) => roots.has(occurrenceRoot(occurrence)));
  }
  let best: AuthoringOccurrence | null = null;
  for (const occurrence of occurrences) {
    const occurrenceEnd = byteToCharIndex(text, occurrence.endByte);
    if (occurrenceEnd > change.startOffset) continue;
    const tail = text.slice(occurrenceEnd, change.startOffset);
    if (/\s|[{}<>]/.test(tail)) continue;
    if (best === null || occurrence.startByte > best.startByte) best = occurrence;
  }
  return best === null ? [] : occurrences.filter((occurrence) => occurrenceRoot(occurrence) === occurrenceRoot(best));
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
