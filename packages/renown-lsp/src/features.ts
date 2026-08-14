/**
 * `@soverain/renown-lsp` — completion, hover, and go-to-card
 * (specs/contracts/r3-interfaces.md §1.2, subtask 1 of 2).
 *
 * Pure functions over a prepared `ServerState` (task 1, `src/server.ts`) and a
 * `FeatureDocument { uri, path, text }` — no connection, no IO beyond reading
 * the target card's bytes for the go-to-card byte→position conversion. A
 * document whose parse fails is fail-closed: completion returns `[]`, hover
 * and go-to-card return `null` (§1.2 preamble).
 */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import type { Position, Range } from "vscode-languageserver/node";

import {
  markdownProfile,
  occurrenceLexeme,
  parseDocument,
  profileForPath,
  type DocumentId,
  type RagId,
  type RagName,
} from "@soverain/renown-core";
import type { RegistryEnvironment } from "@soverain/renown-index";

import { byteOffsetToPosition, positionToByteOffset, type ServerState } from "./server.js";

// ─── §1.2 shared document shape ───────────────────────────────────────────────

export interface FeatureDocument {
  readonly uri: string;
  readonly path: string;
  readonly text: string;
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
  readonly documentation?: MarkupContent;
  readonly command?: Command;
}

/** m1's `ragNamePattern` grammar, reduced to its character class. */
const RAG_NAME_CHAR = /[a-z0-9_-]/;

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
  let start = index;
  while (start > 0 && RAG_NAME_CHAR.test(text[start - 1] ?? "")) start--;
  let end = index;
  while (end < text.length && RAG_NAME_CHAR.test(text[end] ?? "")) end++;
  return { start: charIndexToPosition(text, start), end: charIndexToPosition(text, end) };
}

function declaredHandles(environment: RegistryEnvironment): readonly RagName[] {
  return [...new Set<RagName>([...environment.entities.keys(), ...environment.propositions.keys()])];
}

interface ResolvedDefinition {
  readonly version: string;
  readonly text: string;
}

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

/** §1.2.1: one item per declared handle + one per declared tag; fail-closed on parse failure. */
export function completionsAt(state: ServerState, doc: FeatureDocument, position: Position): readonly CompletionItem[] {
  const profile = profileForPath(doc.path) ?? markdownProfile;
  const parsed = parseDocument(doc.text, { documentId: doc.path as DocumentId, profile });
  if (!parsed.ok) return [];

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
    items.push({ label: tag, kind: TAG_KIND, textEdit: { range, newText: tag } });
  }

  return items;
}

// ─── §1.2.2 occurrence detection (hover, go-to-card share this) ──────────────

interface Occurrence {
  readonly name: RagName;
}

function findOccurrenceAt(text: string, path: string, byteOffset: number): Occurrence | null {
  const profile = profileForPath(path) ?? markdownProfile;
  const parsed = parseDocument(text, { documentId: path as DocumentId, profile });
  if (!parsed.ok) return null;

  for (const [id, record] of parsed.graph.sequences) {
    if (!parsed.graph.ragIds.has(id as RagId)) continue;
    const span = record.span;
    if (span === null) continue;
    if (byteOffset < span.startByte || byteOffset >= span.endByte) continue;
    const { name } = occurrenceLexeme(parsed.graph, id as RagId);
    return { name };
  }
  return null;
}

// ─── §1.2.3 hover ──────────────────────────────────────────────────────────────

export interface Hover {
  readonly contents: MarkupContent;
}

/** §1.2.3: active atom + definition text + `frozen` + sorted distinct drift kinds; null off-occurrence or non-handle. */
export function hoverAt(state: ServerState, doc: FeatureDocument, position: Position): Hover | null {
  const byteOffset = positionToByteOffset(doc.text, position);
  const occurrence = findOccurrenceAt(doc.text, doc.path, byteOffset);
  if (occurrence === null) return null;

  const outcome = state.cards.get(occurrence.name);
  if (outcome === undefined || !outcome.ok) return null;
  const card = outcome.card;
  const active = card.frozen ? null : (card.versions.find((v) => v.active) ?? null);
  const driftKinds = [...new Set(card.versions.flatMap((v) => v.drift.map((d) => d.kind)))].sort();

  const parts: string[] = [];
  if (active !== null) parts.push(`**${active.atom}**`, active.text);
  if (card.frozen) parts.push("frozen");
  if (driftKinds.length > 0) parts.push(`Drift: ${driftKinds.join(", ")}`);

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
export function definitionAt(state: ServerState, doc: FeatureDocument, position: Position): Location | null {
  const byteOffset = positionToByteOffset(doc.text, position);
  const occurrence = findOccurrenceAt(doc.text, doc.path, byteOffset);
  if (occurrence === null) return null;

  const outcome = state.cards.get(occurrence.name);
  if (outcome === undefined || !outcome.ok) return null;
  const card = outcome.card;
  const cardUri = pathToFileURL(join(state.corpusRoot, card.path)).href;

  const active = card.frozen ? null : (card.versions.find((v) => v.active) ?? null);
  if (active === null) return { uri: cardUri, range: ZERO_RANGE };

  const match = SEQUENCE_BYTE_SPAN.exec(active.sequenceId);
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
