/**
 * `src/version-lens.ts` — replaying a document under any definition
 * version (design_questions/20260818_rn-authoring-sugar-and-resolution-
 * panel.md, "Any version can be replayed over old writing").
 *
 * Built on what already exists, per the critical factor this step was
 * briefed against, rather than a new store:
 *
 *   - the write-time pin: `.renown/receipts/{lsp,mcp}.jsonl`
 *     (`renown-receipt/1`, `packages/renown-lsp/src/receipts.ts`) --
 *     `defVersion` recorded at the moment a completion was accepted, keyed
 *     by `document` (corpus-relative path) and `span` (byte range);
 *   - the versions already in each card: `readCard`
 *     (`packages/renown-identity/src/cards.ts`)'s `versions[]`;
 *   - the corpus graph: `parseDocument` + `graph.ragIds`
 *     (`packages/renown-core`) for every occurrence's handle and span.
 *
 * No git-history reconstruction is attempted here. An occurrence with no
 * matching receipt (never served through completion -- typed directly, or
 * receipts were off) has NO recorded write-time version; this module says
 * so plainly (`pinSource: "none"`) rather than guessing one from git blame.
 * That is a stated limitation, not a silent wrong answer -- see the build
 * report's open questions.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { markdownProfile, metaTree, parseDocument, occurrenceLexeme, type DocumentId, type RagId } from "../../../packages/renown-core/src/index.ts";
import { loadRegistryEnvironment } from "../../../packages/renown-index/src/registry.ts";
import { readCard, type DefinitionVersion } from "../../../packages/renown-identity/src/cards.ts";

export interface OccurrenceLens {
  readonly handle: string;
  readonly startByte: number;
  readonly endByte: number;
  /** `null` when no receipt names a write-time version for this exact occurrence. */
  readonly writeTimeVersion: number | null;
  readonly pinSource: "explicit" | "receipt" | "history" | "none";
  /** `null` when the handle has no card, an unreadable card, or is still `undefined`. */
  readonly currentVersion: number | null;
  readonly versions: readonly DefinitionVersion[];
}

export type VersionChoice =
  | { readonly kind: "as-written" }
  | { readonly kind: "current" }
  | { readonly kind: "version"; readonly n: number }
  | { readonly kind: "custom"; readonly versions: Readonly<Record<string, number>> };

export interface LensFailure {
  readonly ok: false;
  readonly reason: "parse-failed" | "registry-unreadable";
  readonly message: string;
}

export interface LensResult {
  readonly ok: true;
  readonly occurrences: readonly OccurrenceLens[];
}

interface ReceiptLike {
  readonly document: string | null;
  readonly span: { readonly startByte: number; readonly endByte: number } | null;
  readonly handle: string;
  readonly defVersion: string;
  readonly servedAt: string;
}

function readReceiptFile(path: string): ReceiptLike[] {
  if (!existsSync(path)) return [];
  const out: ReceiptLike[] = [];
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    try {
      out.push(JSON.parse(trimmed) as ReceiptLike);
    } catch {
      // A malformed receipt line is a receipts-writer bug elsewhere; the
      // lens skips it rather than failing the whole replay over one line.
    }
  }
  return out;
}

function versionNumberOf(atom: string): number | null {
  const match = /^def-v(\d+)$/.exec(atom);
  return match === null ? null : Number(match[1]);
}

/** The most recently served receipt for this exact document+span+handle, if any. */
function writeTimePin(receipts: readonly ReceiptLike[], documentRelPath: string, handle: string, startByte: number, endByte: number): number | null {
  let best: { servedAt: string; version: number } | null = null;
  for (const receipt of receipts) {
    if (receipt.handle !== handle) continue;
    if (receipt.document !== documentRelPath) continue;
    if (receipt.span === null || receipt.span.startByte !== startByte || receipt.span.endByte !== endByte) continue;
    const version = versionNumberOf(receipt.defVersion);
    if (version === null) continue;
    if (best === null || receipt.servedAt > best.servedAt) best = { servedAt: receipt.servedAt, version };
  }
  return best === null ? null : best.version;
}

/**
 * Builds the per-occurrence version lens for `documentText` (already read
 * from `documentAbsPath`, so callers with an open, possibly-unsaved editor
 * buffer can pass its live text rather than re-reading disk).
 */
export function buildVersionLens(
  corpusRoot: string,
  documentAbsPath: string,
  documentText: string,
  env: Readonly<Record<string, string | undefined>>,
): LensResult | LensFailure {
  const documentRelPath = relative(corpusRoot, documentAbsPath).split(sep).join("/");
  const documentId = documentRelPath as DocumentId;

  const parsed = parseDocument(documentText, { documentId, profile: markdownProfile });
  if (!parsed.ok) {
    return { ok: false, reason: "parse-failed", message: `Renown: "${documentRelPath}" does not parse; open it and fix the diagnostics before replaying versions.` };
  }

  const environment = loadRegistryEnvironment(corpusRoot, env);
  if (!environment.ok) {
    return { ok: false, reason: "registry-unreadable", message: `Renown: could not load renown-registry.json under "${corpusRoot}".` };
  }

  const receipts = [
    ...readReceiptFile(join(corpusRoot, ".renown", "receipts", "lsp.jsonl")),
    ...readReceiptFile(join(corpusRoot, ".renown", "receipts", "mcp.jsonl")),
  ];

  const cardCache = new Map<string, readonly DefinitionVersion[] | null>();
  const versionsFor = (handle: string): readonly DefinitionVersion[] | null => {
    if (cardCache.has(handle)) return cardCache.get(handle) ?? null;
    const declaration = environment.environment.entities.get(handle as never)
      ?? environment.environment.propositions.get(handle as never);
    if (declaration === undefined || declaration.card === null) {
      cardCache.set(handle, null);
      return null;
    }
    const cardRelPath = declaration.card;
    const cardAbsPath = join(corpusRoot, cardRelPath);
    if (!existsSync(cardAbsPath)) {
      cardCache.set(handle, null);
      return null;
    }
    const cardSource = readFileSync(cardAbsPath, "utf8");
    const outcome = readCard(cardSource, cardRelPath, handle as never, environment.environment);
    const versions = outcome.ok ? outcome.card.versions : null;
    cardCache.set(handle, versions);
    return versions;
  };

  const occurrences: OccurrenceLens[] = [];
  for (const ragId of parsed.graph.ragIds) {
    const record = parsed.graph.sequences.get(ragId);
    if (record?.span === null || record?.span === undefined) continue;
    const lexeme = occurrenceLexeme(parsed.graph, ragId as RagId);
    const handle = lexeme.name as unknown as string;
    const versions = versionsFor(handle) ?? [];
    const currentVersion = versions.find((v) => v.active)?.n ?? null;
    const explicitNode = metaTree(parsed.graph, ragId as RagId).children.find(
      (child) => child.name === "def-v" && child.modifier?.kind === "scalar",
    );
    const explicit = explicitNode?.modifier?.kind === "scalar" ? Number(explicitNode.modifier.value) : Number.NaN;
    const receiptPin = writeTimePin(receipts, documentRelPath, handle, record.span.startByte, record.span.endByte);
    const pin = Number.isInteger(explicit) && explicit > 0 ? explicit : receiptPin;
    occurrences.push({
      handle,
      startByte: record.span.startByte,
      endByte: record.span.endByte,
      writeTimeVersion: pin,
      pinSource: Number.isInteger(explicit) && explicit > 0 ? "explicit" : pin === null ? "none" : "receipt",
      currentVersion,
      versions,
    });
  }
  occurrences.sort((a, b) => a.startByte - b.startByte);
  return { ok: true, occurrences };
}

/** Resolves one occurrence's text under a chosen `VersionChoice`. `null` when that version is not on the card. */
export function selectVersionText(occurrence: OccurrenceLens, choice: VersionChoice): { readonly n: number; readonly text: string } | null {
  const n =
    choice.kind === "custom"
      ? (choice.versions[occurrence.handle] ?? occurrence.currentVersion)
      : choice.kind === "version"
      ? choice.n
      : choice.kind === "current"
        ? occurrence.currentVersion
        : (occurrence.writeTimeVersion ?? occurrence.currentVersion);
  if (n === null) return null;
  const version = occurrence.versions.find((v) => v.n === n);
  return version === undefined ? null : { n: version.n, text: version.text };
}
