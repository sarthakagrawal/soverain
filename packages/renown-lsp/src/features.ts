/**
 * `@soverain/renown-lsp` — completion, hover, and go-to-card
 * (specs/contracts/r3-interfaces.rn §1.2, subtask 1 of 2).
 *
 * Pure functions over a prepared `ServerState` (task 1, `src/server.ts`) and a
 * `FeatureDocument { uri, path, text }` — no connection, no IO beyond reading
 * the target card's bytes for the go-to-card byte→position conversion. A
 * The canonical parse remains authoritative. Incomplete documents may use the
 * editor-only recovery view for cursor-local completion/hover/navigation.
 */
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import type { Position, Range } from "vscode-languageserver/node";

import {
  baseAsciiV1,
  metaTree,
  occurrenceLexeme,
  validateGraph,
  type GraphViolation,
  type RagId,
  type RagName,
  inspectRenownGrammarVersion,
  isRagNameRunCode,
  type RenownDiagnostic,
  type RenownGraph,
} from "@soverain/renown-core";
import { checkDeclarations, type RegistryEnvironment } from "@soverain/renown-index";

import {
  acceptsRagCompletion,
  analyzeEditorDocument,
  occurrenceAt,
  type EditorAnalysis,
  type EditorOccurrence,
} from "./analysis.js";
import { byteOffsetToPosition, positionToByteOffset, renownDiagnosticToRange, type ServerState } from "./server.js";

// ─── §1.2 shared document shape ───────────────────────────────────────────────

export interface FeatureDocument {
  readonly uri: string;
  readonly path: string;
  readonly text: string;
  readonly version?: number;
  readonly analysis?: EditorAnalysis;
}

function analysisFor(doc: FeatureDocument): EditorAnalysis {
  return doc.analysis ?? analyzeEditorDocument(doc);
}

// ─── §1.2.1 completion ────────────────────────────────────────────────────────

const HANDLE_KIND = 18; // Reference
const TAG_KIND = 14; // Keyword

export interface MarkupContent {
  readonly kind: "markdown";
  readonly value: string;
}

/** §1.3.3: the completion command's single pinned argument shape. */
export interface RecordReceiptArgs {
  readonly handle: string;
  readonly defVersion: string;
  readonly contextSha256: string;
  readonly uri: string;
  readonly range: Range;
}

export interface Command {
  readonly title: string;
  readonly command: string;
  readonly arguments?: readonly unknown[];
}

export interface CompletionItem {
  readonly label: string;
  readonly kind: number;
  readonly textEdit?: { readonly range: Range; readonly newText: string };
  readonly insertTextFormat?: number;
  readonly documentation?: MarkupContent;
  readonly command?: Command;
}

function positionToCharIndex(text: string, position: Position): number {
  const lines = text.split("\n");
  let index = 0;
  for (let line = 0; line < position.line; line++) index += (lines[line] ?? "").length + 1;
  return index + position.character;
}

function charIndexToPosition(text: string, index: number): Position {
  const before = text.slice(0, index);
  const lastNewline = before.lastIndexOf("\n");
  return { line: before.split("\n").length - 1, character: index - (lastNewline + 1) };
}

/** §1.2.1: the maximal rag-name-class run containing the position; an empty run is the insertion point. */
function ragNameRunRange(text: string, position: Position): Range {
  const index = positionToCharIndex(text, position);
  const grammarVersion = inspectRenownGrammarVersion(text).grammarVersion;
  let start = index;
  while (start > 0 && isRagNameRunCode(text.charCodeAt(start - 1), grammarVersion)) start--;
  let end = index;
  while (end < text.length && isRagNameRunCode(text.charCodeAt(end), grammarVersion)) end++;
  return { start: charIndexToPosition(text, start), end: charIndexToPosition(text, end) };
}

function declaredHandles(environment: RegistryEnvironment): readonly RagName[] {
  return [...new Set<RagName>([...environment.entities.keys(), ...environment.propositions.keys()])];
}

interface ResolvedDefinition {
  readonly version: string;
  readonly text: string;
}

export type DefinitionLens =
  | { readonly mode: "as-composed" }
  | { readonly mode: "latest" }
  | { readonly mode: "custom"; readonly versions: Readonly<Record<string, number>> };

/** §1.3.2 "lock-else-card": a fresh lock entry's named version wins, else the card's active version. */
function freshLockActiveVersion(state: ServerState, handle: RagName, cardSha256: string): string | null {
  const lock = state.lock;
  if (lock === null || !lock.ok) return null;
  if (lock.lock.registryDigest !== state.environment.digest) return null;
  const entry = lock.lock.handles[handle];
  if (entry === undefined || entry.cardSha256 !== cardSha256) return null;
  return entry.activeVersion;
}

function resolveDefinition(state: ServerState, handle: RagName): ResolvedDefinition | null {
  const outcome = state.cards.get(handle);
  if (outcome === undefined || !outcome.ok) return null;
  const card = outcome.card;
  if (card.frozen) return null;

  const atom = freshLockActiveVersion(state, handle, card.sha256) ?? (card.versions.find((v) => v.active)?.atom ?? null);
  if (atom === null) return null;
  const version = card.versions.find((v) => v.atom === atom);
  if (version === undefined) return null;
  return { version: version.atom, text: version.text };
}

function definitionMarkdown(def: ResolvedDefinition): MarkupContent {
  return { kind: "markdown", value: `**${def.version}**\n\n${def.text}` };
}

function receiptCommand(handle: RagName, def: ResolvedDefinition, uri: string, range: Range): Command {
  const contextSha256 = createHash("sha256").update(def.text, "utf8").digest("hex");
  const args: RecordReceiptArgs = { handle, defVersion: def.version, contextSha256, uri, range };
  return { title: "renown: record receipt", command: "renown.recordReceipt", arguments: [args] };
}

function tagDocumentation(state: ServerState, name: RagName): MarkupContent | undefined {
  const tag = state.environment.tags.get(name);
  if (tag === undefined) return undefined;
  const dimension = state.environment.dimensions.get(tag.dimension);
  const domain = dimension?.domain === null || dimension?.domain === undefined
    ? "unbounded"
    : `${dimension.domain.loClosed ? "[" : "("}${dimension.domain.lo}, ${dimension.domain.hi}${dimension.domain.hiClosed ? "]" : ")"}`;
  return {
    kind: "markdown",
    value: [
      `Declared tag for **${tag.dimension}**`,
      `Modifier: ${tag.required ? "required" : "optional"}; ${tag.modifierKinds?.join(", ") ?? "scalar, interval, or set"}`,
      `Domain: ${domain}`,
    ].join("\n\n"),
  };
}

const COMPLETION_KIND_SNIPPET = 15;
const INSERT_TEXT_FORMAT_SNIPPET = 2;

function modifierSnippetsAt(state: ServerState, doc: FeatureDocument, range: Range): readonly CompletionItem[] {
  const start = positionToCharIndex(doc.text, range.start);
  const end = positionToCharIndex(doc.text, range.end);
  const current = doc.text.slice(start, end) as RagName;
  const tag = state.environment.tags.get(current);
  if (tag === undefined) return [];
  const kinds = tag.modifierKinds ?? ["scalar", "interval", "set"] as const;
  const documentation = tagDocumentation(state, current);
  return kinds.map((kind): CompletionItem => {
    const suffix = kind === "scalar"
      ? "[${1:value}]"
      : kind === "interval"
        ? "[${1:lo},${2:hi}]"
        : "{${1:value},${2:value}}";
    return {
      label: `${current} — ${kind} modifier`,
      kind: COMPLETION_KIND_SNIPPET,
      textEdit: { range, newText: `${current}${suffix}` },
      insertTextFormat: INSERT_TEXT_FORMAT_SNIPPET,
      ...(documentation === undefined ? {} : { documentation }),
    };
  });
}

/** §1.2.1: registry completion remains available through incomplete documents. */
export function completionsAt(state: ServerState, doc: FeatureDocument, position: Position): readonly CompletionItem[] {
  const analysis = analysisFor(doc);
  const byteOffset = positionToByteOffset(doc.text, position);
  if (!acceptsRagCompletion(analysis, byteOffset)) return [];

  const range = ragNameRunRange(doc.text, position);
  const items: CompletionItem[] = [];

  for (const handle of declaredHandles(state.environment)) {
    const textEdit = { range, newText: handle };
    const def = resolveDefinition(state, handle);
    if (def === null) {
      items.push({ label: handle, kind: HANDLE_KIND, textEdit });
      continue;
    }
    items.push({
      label: handle,
      kind: HANDLE_KIND,
      textEdit,
      documentation: definitionMarkdown(def),
      command: receiptCommand(handle, def, doc.uri, range),
    });
  }

  for (const tag of state.environment.tags.keys()) {
    const documentation = tagDocumentation(state, tag);
    items.push({
      label: tag,
      kind: TAG_KIND,
      textEdit: { range, newText: tag },
      ...(documentation === undefined ? {} : { documentation }),
    });
  }

  return [...items, ...modifierSnippetsAt(state, doc, range)];
}

// ─── §1.2.2 occurrence detection (hover, go-to-card share this) ──────────────

type Occurrence = EditorOccurrence;

function selectedDefinition(state: ServerState, occurrence: Occurrence, lens: DefinitionLens | undefined): ResolvedDefinition | null {
  const outcome = state.cards.get(occurrence.name);
  if (outcome === undefined || !outcome.ok) return null;
  const card = outcome.card;
  const mode = lens?.mode ?? "as-composed";
  if (card.frozen && mode === "latest") return null;
  const latest = card.versions.find((version) => version.active)?.n ?? null;
  const selected =
    lens?.mode === "custom"
      ? (lens.versions[occurrence.name as string] ?? latest)
      : mode === "as-composed"
        ? (occurrence.explicitPin ?? latest)
        : latest;
  if (selected === null) return null;
  const version = card.versions.find((candidate) => candidate.n === selected);
  return version === undefined ? null : { version: version.atom, text: version.text };
}

// ─── §1.2.3 hover ──────────────────────────────────────────────────────────────

export interface Hover {
  readonly contents: MarkupContent;
}

function unresolvedHover(name: RagName): Hover {
  const family = baseAsciiV1(name);
  return {
    contents: {
      kind: "markdown",
      value:
        family === (name as string)
          ? `**^${name}**\n\nNeeds definition. Open the Renown definition viewer to add one.`
          : `**^${name}** · family **${family}**\n\nNeeds definition. Open the Renown definition viewer to add one.`,
    },
  };
}

function declaredTagHover(state: ServerState, name: RagName): Hover | null {
  const tag = state.environment.tags.get(name);
  if (tag === undefined) return null;
  const kinds = tag.modifierKinds === null ? "any" : tag.modifierKinds.join(", ");
  const requirement = tag.required ? "required" : "optional";
  return {
    contents: {
      kind: "markdown",
      value: [
        baseAsciiV1(name) === (name as string)
          ? `**^${name}**`
          : `**^${name}** · family **${baseAsciiV1(name)}**`,
        "Declared tag",
        `Dimension: **${tag.dimension}**`,
        `Modifier: ${requirement}; ${kinds}`,
      ].join("\n\n"),
    },
  };
}

/** §1.2.3: every parsed rag has useful hover; defined identities add version, state, and drift detail. */
export function hoverAt(state: ServerState, doc: FeatureDocument, position: Position, lens?: DefinitionLens): Hover | null {
  const byteOffset = positionToByteOffset(doc.text, position);
  const occurrence = occurrenceAt(analysisFor(doc), byteOffset);
  if (occurrence === null) return null;

  const outcome = state.cards.get(occurrence.name);
  const declaredPath = state.environment.entities.get(occurrence.name)?.card ?? state.environment.propositions.get(occurrence.name)?.card ?? null;
  if (outcome === undefined || !outcome.ok) {
    const tagHover = declaredTagHover(state, occurrence.name);
    if (tagHover !== null) return occurrence.provisional
      ? { contents: { kind: "markdown", value: `**Provisional editor recovery**\n\n${tagHover.contents.value}` } }
      : tagHover;
    if (declaredPath === null || !existsSync(join(state.corpusRoot, declaredPath))) {
      const hover = unresolvedHover(occurrence.name);
      return occurrence.provisional
        ? { contents: { kind: "markdown", value: `**Provisional editor recovery**\n\n${hover.contents.value}` } }
        : hover;
    }
    const link = pathToFileURL(join(state.corpusRoot, declaredPath)).href;
    return { contents: { kind: "markdown", value: `**^${occurrence.name}** · **undefined**\n\nNeeds definition.\n\n[Open placeholder card](${link})` } };
  }
  const card = outcome.card;
  const selected = selectedDefinition(state, occurrence, lens);
  const activeAtom = card.versions.find((version) => version.active)?.atom ?? null;
  const driftKinds = [...new Set(card.versions.flatMap((v) => v.drift.map((d) => d.kind)))].sort();

  const parts: string[] = [];
  if (occurrence.provisional) parts.push("**Provisional editor recovery**");
  const familyPath = join(state.corpusRoot, "lexemes", `${baseAsciiV1(occurrence.name)}.rn`);
  if (baseAsciiV1(occurrence.name) !== (occurrence.name as string) || existsSync(familyPath)) {
    parts.push(`**^${occurrence.name}** · family **${baseAsciiV1(occurrence.name)}**`);
  }
  if (selected !== null) parts.push(`**${selected.version}**`, selected.text);
  parts.push(`Pin basis: ${occurrence.explicitPin === null ? "legacy inference" : `explicit def-v${String(occurrence.explicitPin)}`}`);
  parts.push(`Status: ${card.frozen ? "frozen" : selected === null ? "selected version unavailable" : selected.version === activeAtom ? "active" : "historical"}`);
  if (driftKinds.length > 0) parts.push(`Drift: ${driftKinds.join(", ")}`);
  parts.push(`[Open definition card](${pathToFileURL(join(state.corpusRoot, card.path)).href})`);
  if (existsSync(familyPath)) parts.push(`[Open lexeme family](${pathToFileURL(familyPath).href})`);

  return { contents: { kind: "markdown", value: parts.join("\n\n") } };
}

// ─── §1.2.7 go-to-card ─────────────────────────────────────────────────────────

export interface Location {
  readonly uri: string;
  readonly range: Range;
}

const ZERO_RANGE: Range = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };

const SEQUENCE_BYTE_SPAN = /#b(\d+)-(\d+)$/;

/** §1.2.7: the active version's `sequenceId` byte span, converted through the card bytes; frozen/no-active → the zero range. */
export function definitionAt(state: ServerState, doc: FeatureDocument, position: Position, lens?: DefinitionLens): Location | null {
  const byteOffset = positionToByteOffset(doc.text, position);
  const occurrence = occurrenceAt(analysisFor(doc), byteOffset);
  if (occurrence === null) return null;

  const familyPath = join(state.corpusRoot, "lexemes", `${baseAsciiV1(occurrence.name)}.rn`);
  if (existsSync(familyPath)) {
    return { uri: pathToFileURL(familyPath).href, range: ZERO_RANGE };
  }

  const outcome = state.cards.get(occurrence.name);
  if (outcome === undefined || !outcome.ok) {
    const placeholder = state.environment.entities.get(occurrence.name)?.card ?? state.environment.propositions.get(occurrence.name)?.card ?? null;
    return placeholder === null || !existsSync(join(state.corpusRoot, placeholder))
      ? null
      : { uri: pathToFileURL(join(state.corpusRoot, placeholder)).href, range: ZERO_RANGE };
  }
  const card = outcome.card;
  const cardUri = pathToFileURL(join(state.corpusRoot, card.path)).href;

  const selected = selectedDefinition(state, occurrence, lens);
  if (selected === null) return { uri: cardUri, range: ZERO_RANGE };
  const version = card.versions.find((candidate) => candidate.atom === selected.version);
  if (version === undefined) return { uri: cardUri, range: ZERO_RANGE };

  const match = SEQUENCE_BYTE_SPAN.exec(version.sequenceId);
  if (match === null) return { uri: cardUri, range: ZERO_RANGE };
  const [, startByteText, endByteText] = match;

  const cardText = readFileSync(join(state.corpusRoot, card.path), "utf8");
  return {
    uri: cardUri,
    range: {
      start: byteOffsetToPosition(cardText, Number(startByteText)),
      end: byteOffsetToPosition(cardText, Number(endByteText)),
    },
  };
}

// ─── §1.2.4 diagnostics ─────────────────────────────────────────────────────

export interface Diagnostic {
  readonly range: Range;
  readonly severity: number;
  readonly code: string;
  readonly source: string;
  readonly message: string;
}

const DIAGNOSTIC_SEVERITY_ERROR = 1;
const DIAGNOSTIC_SEVERITY_HINT = 4;
const GRAPH_VIOLATION_CODE = "RN102";
const NEAR_ATOM_CODE = "near-atom";

function toDiagnostic(text: string, diagnostic: RenownDiagnostic): Diagnostic {
  return {
    range: renownDiagnosticToRange(text, diagnostic),
    severity: DIAGNOSTIC_SEVERITY_ERROR,
    code: diagnostic.code,
    source: "renown",
    message: diagnostic.message,
  };
}

function graphViolationDiagnostic(violation: GraphViolation): Diagnostic {
  return {
    range: ZERO_RANGE,
    severity: DIAGNOSTIC_SEVERITY_ERROR,
    code: GRAPH_VIOLATION_CODE,
    source: "renown",
    message: `${violation.invariant}: ${violation.message}`,
  };
}

interface NamedOccurrence {
  readonly name: RagName;
  readonly ragId: RagId;
  readonly explicitPin: number | null;
  readonly startByte: number;
  readonly endByte: number;
}

/** Every rag occurrence's `name` span — excludes any trailing modifier text. */
function namedOccurrences(graph: RenownGraph): readonly NamedOccurrence[] {
  const occurrences: NamedOccurrence[] = [];
  for (const [id, record] of graph.sequences) {
    if (!graph.ragIds.has(id as RagId)) continue;
    const target = record.sequence[0];
    if (target !== null && graph.ragIds.has(target as RagId)) continue;
    const span = record.span;
    if (span === null) continue;
    const { name } = occurrenceLexeme(graph, id as RagId);
    const pinNode = metaTree(graph, id as RagId).children.find((child) => child.name === "def-v" && child.modifier?.kind === "scalar");
    const pin = pinNode?.modifier?.kind === "scalar" ? Number(pinNode.modifier.value) : Number.NaN;
    occurrences.push({ name, ragId: id as RagId, explicitPin: Number.isInteger(pin) && pin > 0 ? pin : null, startByte: span.startByte, endByte: span.startByte + Buffer.byteLength(name, "utf8") });
  }
  return occurrences;
}

/** §1.2.6: severity-4 "near-atom" hints for every occurrence named in a reported pair. */
function nearAtomDiagnostics(state: ServerState, doc: FeatureDocument, graph: RenownGraph): readonly Diagnostic[] {
  const envelope = state.nearAtoms;
  if (envelope === null) return [];

  const diagnostics: Diagnostic[] = [];
  for (const occurrence of namedOccurrences(graph)) {
    for (const pair of envelope.pairs) {
      const other = pair.a === occurrence.name ? pair.b : pair.b === occurrence.name ? pair.a : null;
      if (other === null) continue;
      diagnostics.push({
        range: {
          start: byteOffsetToPosition(doc.text, occurrence.startByte),
          end: byteOffsetToPosition(doc.text, occurrence.endByte),
        },
        severity: DIAGNOSTIC_SEVERITY_HINT,
        code: NEAR_ATOM_CODE,
        source: "renown",
        message: `'${occurrence.name}' is a near-atom of '${other}' (cosineDistance ${pair.cosineDistance})`,
      });
    }
  }
  return diagnostics;
}

/** Strict parser + graph/declaration validation; recovery never alters diagnostics. */
export function documentDiagnostics(state: ServerState, doc: FeatureDocument): readonly Diagnostic[] {
  const parsed = analysisFor(doc).strict;
  if (!parsed.ok) return parsed.diagnostics.map((diagnostic) => toDiagnostic(doc.text, diagnostic));

  const graphViolations = validateGraph(parsed.graph);
  if (graphViolations.length > 0) return graphViolations.map(graphViolationDiagnostic);

  const declarationDiagnostics = checkDeclarations(parsed.graph, state.environment).map((diagnostic) =>
    toDiagnostic(doc.text, diagnostic),
  );
  const frozenDiagnostics = namedOccurrences(parsed.graph).flatMap((occurrence): Diagnostic[] => {
    const card = state.cards.get(occurrence.name);
    if (card === undefined || !card.ok || !card.card.frozen || occurrence.explicitPin !== null) return [];
    return [{
      range: {
        start: byteOffsetToPosition(doc.text, occurrence.startByte),
        end: byteOffsetToPosition(doc.text, occurrence.endByte),
      },
      severity: DIAGNOSTIC_SEVERITY_ERROR,
      code: "frozen-handle",
      source: "renown",
      message: `^${occurrence.name} is frozen and cannot be used in new composition`,
    }];
  });
  return [...declarationDiagnostics, ...frozenDiagnostics, ...nearAtomDiagnostics(state, doc, parsed.graph)];
}

// ─── §1.2.5 inlay hints ──────────────────────────────────────────────────────

export interface InlayHint {
  readonly position: Position;
  readonly label: string;
  readonly kind: number;
  readonly paddingLeft?: boolean;
}

const INLAY_HINT_KIND_TYPE = 1;

/** A scalar modifier on a tag with a declared dimension hints the dimension right after `]`; canonical graphs only. */
export function inlayHints(state: ServerState, doc: FeatureDocument): readonly InlayHint[] {
  const parsed = analysisFor(doc).strict;
  if (!parsed.ok) return [];

  const hints: InlayHint[] = [];
  for (const [id, record] of parsed.graph.sequences) {
    if (!parsed.graph.ragIds.has(id as RagId)) continue;
    const span = record.span;
    if (span === null) continue;
    const { name, modifier } = occurrenceLexeme(parsed.graph, id as RagId);
    if (modifier === null || modifier.kind !== "scalar") continue;
    const tag = state.environment.tags.get(name);
    if (tag === undefined) continue;
    if (!state.environment.dimensions.has(tag.dimension)) continue;

    hints.push({
      position: byteOffsetToPosition(doc.text, span.endByte),
      label: `: ${tag.dimension}`,
      kind: INLAY_HINT_KIND_TYPE,
      paddingLeft: true,
    });
  }
  return hints;
}

// ─── §1.2.6 near-atom quick-fix ───────────────────────────────────────────────

export interface TextEdit {
  readonly range: Range;
  readonly newText: string;
}

export interface WorkspaceEdit {
  readonly changes: Record<string, readonly TextEdit[]>;
}

export interface CodeAction {
  readonly title: string;
  readonly kind: string;
  readonly diagnostics?: readonly Diagnostic[];
  readonly edit?: WorkspaceEdit;
}

/** §1.2.6: one quickfix per counterpart, replacing exactly the occurrence's name token span. */
export function codeActionsAt(
  state: ServerState,
  doc: FeatureDocument,
  diagnostics: readonly Diagnostic[],
): readonly CodeAction[] {
  const envelope = state.nearAtoms;
  if (envelope === null) return [];

  const actions: CodeAction[] = [];
  for (const diagnostic of diagnostics) {
    if (diagnostic.code !== NEAR_ATOM_CODE) continue;
    const start = positionToCharIndex(doc.text, diagnostic.range.start);
    const end = positionToCharIndex(doc.text, diagnostic.range.end);
    const occurrenceName = doc.text.slice(start, end);

    for (const pair of envelope.pairs) {
      const other = pair.a === occurrenceName ? pair.b : pair.b === occurrenceName ? pair.a : null;
      if (other === null) continue;
      actions.push({
        title: `Replace with '${other}' (near-atom)`,
        kind: "quickfix",
        edit: { changes: { [doc.uri]: [{ range: diagnostic.range, newText: other }] } },
      });
    }
  }
  return actions;
}
