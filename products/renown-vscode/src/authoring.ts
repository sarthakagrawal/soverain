import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type * as vscode from "vscode";

import {
  markdownProfile,
  metaTree,
  occurrenceLexeme,
  parseDocument,
  profileForPath,
  type RagId,
  type RagTree,
} from "../../../packages/renown-core/src/index.ts";
import { loadRegistryEnvironment } from "../../../packages/renown-index/src/registry.ts";
import { readCard } from "../../../packages/renown-identity/src/cards.ts";

import { runSemanticWrite, setRepositoryHumanIdentity, type SemanticWriteOutcome } from "./semantic-write.js";

const IDENTITY_PROTOCOL_ATOMS = new Set([
  "active",
  "superseded_by",
  "edit",
  "clarify",
  "narrow",
  "widen",
  "split",
  "merge",
  "drift",
  "effective",
  "split-into",
  "merged-into",
  "same-as",
  "binds",
  "judge",
  "basis",
  // Fixed, undeclared protocol atoms. Certified proposal code, never a model,
  // writes these. They must not enter auto-registration or definition pinning.
  "machine-provenance",
  "machine-zone",
]);

function isEntityCardSource(source: string): boolean {
  return /^#[ \t]+\S/.test(source.split("\n", 1)[0] ?? "") && /^Current definition:\s*$/m.test(source);
}

function vscodeApi(): typeof import("vscode") {
  // Delayed so pure parser/transaction tests do not need an extension host.
  return require("vscode") as typeof import("vscode");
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
}

export type AuthoringAnalysis =
  | { readonly ok: true; readonly occurrences: readonly AuthoringOccurrence[]; readonly undeclared: readonly string[] }
  | { readonly ok: false; readonly message: string };

function versionPin(tree: RagTree): number | null {
  for (const child of tree.children) {
    if (child.name !== "def-v" || child.modifier?.kind !== "scalar") continue;
    const n = Number(child.modifier.value);
    if (Number.isInteger(n) && n > 0) return n;
  }
  return null;
}

function cardState(
  corpusRoot: string,
  handle: string,
  environment: ReturnType<typeof loadRegistryEnvironment> & { readonly ok: true },
): { readonly activeVersion: number | null; readonly frozen: boolean } {
  const entity = environment.environment.entities.get(handle as never);
  const proposition = environment.environment.propositions.get(handle as never);
  const path = entity?.card ?? proposition?.card ?? null;
  if (path === null || !existsSync(join(corpusRoot, path))) return { activeVersion: null, frozen: false };
  const source = readFileSync(join(corpusRoot, path), "utf8");
  const outcome = readCard(source, path, handle as never, environment.environment);
  if (!outcome.ok) return { activeVersion: null, frozen: false };
  return {
    activeVersion: outcome.card.frozen ? null : (outcome.card.versions.find((version) => version.active)?.n ?? null),
    frozen: outcome.card.frozen,
  };
}

/**
 * Reads only level-zero occurrences from the parser graph. Meta rags,
 * declaration tags, pins, protocol atoms, and card structure never enter the
 * registration set.
 */
export function analyzeAuthoringDocument(
  corpusRoot: string,
  documentPath: string,
  text: string,
  env: Readonly<Record<string, string | undefined>>,
): AuthoringAnalysis {
  if (isEntityCardSource(text)) return { ok: true, occurrences: [], undeclared: [] };
  const profile = profileForPath(documentPath) ?? markdownProfile;
  const parsed = parseDocument(text, { documentId: documentPath as never, profile });
  if (!parsed.ok) return { ok: false, message: `Renown: "${documentPath}" must parse before completed rags can be registered.` };
  const environment = loadRegistryEnvironment(corpusRoot, env);
  if (!environment.ok) return { ok: false, message: `Renown: could not load the registry for "${documentPath}".` };

  const stateCache = new Map<string, { readonly activeVersion: number | null; readonly frozen: boolean }>();
  const occurrences: AuthoringOccurrence[] = [];
  const undeclared = new Set<string>();
  for (const ragId of parsed.graph.ragIds) {
    const record = parsed.graph.sequences.get(ragId);
    if (record?.span === null || record?.span === undefined) continue;
    const target = record.sequence[0];
    if (target !== null && parsed.graph.ragIds.has(target as RagId)) continue;
    const lexeme = occurrenceLexeme(parsed.graph, ragId);
    const handle = lexeme.name as unknown as string;
    if (handle === "def-v" || IDENTITY_PROTOCOL_ATOMS.has(handle) || environment.environment.tags.has(lexeme.name as never)) continue;
    const declared = environment.environment.entities.has(lexeme.name as never) || environment.environment.propositions.has(lexeme.name as never);
    if (!declared) undeclared.add(handle);
    let state = stateCache.get(handle);
    if (state === undefined) {
      state = declared ? cardState(corpusRoot, handle, environment) : { activeVersion: null, frozen: false };
      stateCache.set(handle, state);
    }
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
    });
  }
  occurrences.sort((a, b) => a.startByte - b.startByte);
  return { ok: true, occurrences, undeclared: [...undeclared].sort() };
}

interface RegistryShape {
  schemaVersion?: string;
  dimensions?: Record<string, unknown>;
  tags?: Record<string, unknown>;
  entities?: Record<string, { card: string; kind?: string }>;
  propositions?: Record<string, { card?: string }>;
  adapters?: Record<string, unknown>;
  poolPolicies?: Record<string, unknown>;
}

export function registerUndeclaredHandles(corpusRoot: string, handles: readonly string[]): SemanticWriteOutcome | null {
  if (handles.length === 0) return null;
  const registryPath = join(corpusRoot, "renown-registry.json");
  const registry = JSON.parse(readFileSync(registryPath, "utf8")) as RegistryShape;
  const entities = { ...(registry.entities ?? {}) };
  const propositions = { ...(registry.propositions ?? {}) };
  const writes: { path: string; contents: string; role: "card" }[] = [];
  const registered: string[] = [];
  for (const handle of [...new Set(handles)].sort()) {
    if (handle in entities || handle in propositions || handle in (registry.tags ?? {})) continue;
    const card = `entities/${handle}.rn`;
    if (existsSync(join(corpusRoot, card))) continue;
    if (handle.startsWith("prop_")) propositions[handle] = { card };
    else entities[handle] = { card };
    writes.push({ path: card, contents: `# ${handle}\n\nCurrent definition:\n\nundefined\n`, role: "card" });
    registered.push(handle);
  }
  if (registered.length === 0) return null;
  const next: RegistryShape = {
    ...registry,
    schemaVersion: registry.schemaVersion ?? "renown/registry@2",
    entities,
    propositions,
  };
  return runSemanticWrite(corpusRoot, {
    operation: "auto-register",
    subject: `chore(renown): register ${registered.length === 1 ? registered[0] : `${String(registered.length)} rags`}`,
    writes: [...writes, { path: "renown-registry.json", contents: `${JSON.stringify(next, null, 2)}\n`, role: "registry" }],
    metadata: { handles: registered.join(",") },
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

function closesToken(insertedText: string): boolean {
  if (insertedText.length === 1 && /[a-z0-9_-]/.test(insertedText)) return false;
  return insertedText.length > 1 || /[\s\p{P}]/u.test(insertedText);
}

/** Selects only occurrences completed by this change, leaving legacy uses to migration. */
export function completedOccurrences(
  text: string,
  occurrences: readonly AuthoringOccurrence[],
  change: CompletedChange,
): readonly AuthoringOccurrence[] {
  if (!closesToken(change.insertedText)) return [];
  const endOffset = change.startOffset + change.insertedText.length;
  const startByte = Buffer.byteLength(text.slice(0, change.startOffset), "utf8");
  const endByte = Buffer.byteLength(text.slice(0, endOffset), "utf8");
  if (change.insertedText.length > 1 || change.insertedText.includes("\n")) {
    const completedLines = change.insertedText.split(/\r?\n/).length - 1;
    return occurrences.filter((occurrence) =>
      (occurrence.startByte >= startByte && occurrence.startByte <= endByte) ||
      (completedLines > 0 && occurrence.startLine - 1 >= change.startLine && occurrence.startLine - 1 < change.startLine + completedLines),
    );
  }
  let best: AuthoringOccurrence | null = null;
  for (const occurrence of occurrences) {
    const occurrenceEnd = byteToCharIndex(text, occurrence.endByte);
    if (occurrenceEnd > change.startOffset) continue;
    const tail = text.slice(occurrenceEnd, change.startOffset);
    if (/\s|[{}<>]/.test(tail)) continue;
    if (best === null || occurrence.startByte > best.startByte) best = occurrence;
  }
  return best === null ? [] : [best];
}

export interface AuthoringHostOptions {
  readonly corpusForDocument: (document: vscode.TextDocument) => string | null;
  readonly enabled: () => boolean;
  readonly reload: (corpusRoot: string) => void;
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
    if (!changes.some((change) => closesToken(change.insertedText))) return;
    const editor = api.window.activeTextEditor;
    if (editor === undefined || editor.document !== event.document) return;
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
    const undeclared = selected.filter((occurrence) => !occurrence.declared).map((occurrence) => occurrence.handle);
    const registration = registerUndeclaredHandles(corpusRoot, undeclared);
    if (registration !== null && !registration.ok) {
      if (registration.reason === "missing-identity") {
        void (async () => {
          const name = await api.window.showInputBox({ prompt: "Git committer/co-author name for this Renown corpus" });
          if (name === undefined || name.trim().length === 0) return;
          const email = await api.window.showInputBox({ prompt: "Git committer/co-author email for this Renown corpus" });
          if (email === undefined || !/^\S+@\S+$/.test(email)) return;
          if (!setRepositoryHumanIdentity(corpusRoot, name.trim(), email.trim())) return;
          const retried = registerUndeclaredHandles(corpusRoot, undeclared);
          if (retried?.ok === true) options.reload(corpusRoot);
          else if (retried !== null) void api.window.showErrorMessage(retried.message);
        })();
      } else {
        void api.window.showErrorMessage(registration.message);
      }
    } else if (registration?.ok === true) {
      options.reload(corpusRoot);
    }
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
}
