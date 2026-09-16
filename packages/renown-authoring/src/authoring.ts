import { relative, sep } from "node:path";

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
} from "@soverain/renown-core";

import { loadRegistryEnvironment } from "@soverain/renown-index";

import {
  definitionStateFor,
  ensureCanonicalDefinitionCards,
  type BatchDefinitionRepairOutcome,
  type DefinitionObligation,
  type DefinitionStateKind,
  type RootOccurrenceIdentity,
} from "./definition-repair.js";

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
      // {<Compatibility name: handles whose canonical card is still missing. ^contract>}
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

// {<Reads every user-authored direct and meta-rag from the parser graph. A typed tag declaration is
// orthogonal to canonical definition identity. Generated direct def-vN pins and registered
// definition-card documents are excluded by their structural context rather than by their spelling.
// ^contract>}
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

// {<Builds reverse-applicable pin insertions without rewriting source text. ^contract>}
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

// {<Selects only occurrences completed by this change, leaving legacy uses to migration. ^contract>}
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
