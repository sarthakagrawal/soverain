import { existsSync, readFileSync } from "node:fs";

import { join, relative, sep } from "node:path";

import { markdownProfile, metaTree, parseDocument, occurrenceLexeme, type DocumentId, type RagId } from "@soverain/renown-core";

import { loadRegistryEnvironment } from "@soverain/renown-index";

import { readCard, type DefinitionVersion } from "@soverain/renown-identity";

export interface OccurrenceLens {
  readonly handle: string;
  readonly startByte: number;
  readonly endByte: number;
  // {<`null` when no receipt names a write-time version for this exact occurrence. ^contract>}
  readonly writeTimeVersion: number | null;
  readonly pinSource: "explicit" | "receipt" | "history" | "none";
  // {<`null` when the handle has no card, an unreadable card, or is still `undefined`. ^contract>}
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

// {<The most recently served receipt for this exact document+span+handle, if any. ^contract>}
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

// {<Builds the per-occurrence version lens for `documentText` (already read from `documentAbsPath`, so
// callers with an open, possibly-unsaved editor buffer can pass its live text rather than re-reading
// disk). ^contract>}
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

// {<Resolves one occurrence's text under a chosen `VersionChoice`. `null` when that version is not on
// the card. ^contract>}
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
