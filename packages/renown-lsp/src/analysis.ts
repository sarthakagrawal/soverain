/**
 * Editor-only Renown analysis.
 *
 * The strict parse is always the authority. Recovery exists only to keep
 * cursor-local editor assistance alive while a document is incomplete; it
 * never produces a graph, diagnostic success, receipt, or write decision.
 */
import {
  inspectRenownGrammarVersion,
  isRagNameForVersion,
  isRagNameRunCode,
  metaTree,
  occurrenceLexeme,
  type DocumentId,
  type HostProfile,
  type HostRegion,
  type ParseOutcome,
  type RagId,
  type RagName,
} from "@soverain/renown-core";
import {
  hostParserFor,
  profileForPathExtended,
  type CodeProfile,
} from "@soverain/renown-profiles-code";

export interface EditorDocument {
  readonly uri: string;
  readonly path: string;
  readonly text: string;
  readonly version?: number;
}

export interface EditorAnalysis {
  readonly path: string;
  readonly text: string;
  readonly profileName: string;
  readonly strict: ParseOutcome;
  readonly proseRegions: readonly HostRegion[];
}

export interface EditorOccurrence {
  readonly name: RagName;
  readonly explicitPin: number | null;
  readonly startByte: number;
  readonly endByte: number;
  readonly provisional: boolean;
}

function isCodeProfile(profile: CodeProfile | HostProfile): profile is CodeProfile {
  return typeof (profile as CodeProfile).scan === "function";
}

function proseRegionsFor(path: string, text: string): readonly HostRegion[] {
  const profile = profileForPathExtended(path);
  if (profile === null) return [];
  const documentId = path as DocumentId;
  const partition = isCodeProfile(profile)
    ? profile.scan(text, documentId)
    : profile.partition(text, documentId);
  if (!partition.ok) return [];
  return partition.regions.filter((region) => region.kind === "prose");
}

/** Performs one canonical parse and one host partition for an editor snapshot. */
export function analyzeEditorDocument(document: EditorDocument): EditorAnalysis {
  const parser = hostParserFor(document.path) ?? hostParserFor("fallback.rn");
  if (parser === null) throw new Error("Renown markdown parser is unavailable");
  return {
    path: document.path,
    text: document.text,
    profileName: parser.profileName,
    strict: parser.parse(document.text, document.path as DocumentId),
    proseRegions: proseRegionsFor(document.path, document.text),
  };
}

/** URI/version cache shared by every feature request for an open document. */
export class EditorAnalysisCache {
  private readonly entries = new Map<string, {
    readonly path: string;
    readonly text: string;
    readonly version: number | undefined;
    readonly analysis: EditorAnalysis;
  }>();

  analyze(document: EditorDocument): EditorAnalysis {
    const prior = this.entries.get(document.uri);
    if (
      prior !== undefined &&
      prior.path === document.path &&
      prior.text === document.text &&
      prior.version === document.version
    ) return prior.analysis;
    const analysis = analyzeEditorDocument(document);
    this.entries.set(document.uri, {
      path: document.path,
      text: document.text,
      version: document.version,
      analysis,
    });
    return analysis;
  }

  invalidate(uri?: string): void {
    if (uri === undefined) this.entries.clear();
    else this.entries.delete(uri);
  }
}

function byteOffsets(text: string): readonly number[] {
  const offsets = new Array<number>(text.length + 1);
  let bytes = 0;
  for (let index = 0; index < text.length; index++) {
    offsets[index] = bytes;
    const code = text.charCodeAt(index);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      const low = text.charCodeAt(index + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        // A UTF-16 cursor cannot split a scalar value. Map both code units to
        // its leading byte and the following index to the scalar's end.
        offsets[index + 1] = bytes;
        bytes += 4;
        index++;
      } else bytes += 3;
    } else if (code >= 0xdc00 && code <= 0xdfff) bytes += 3;
    else bytes += 3;
  }
  offsets[text.length] = bytes;
  return offsets;
}

function charIndexAtByte(offsets: readonly number[], byte: number): number {
  let low = 0;
  let high = offsets.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if ((offsets[mid] ?? Number.POSITIVE_INFINITY) <= byte) low = mid;
    else high = mid - 1;
  }
  return low;
}

function regionAt(regions: readonly HostRegion[], byte: number): HostRegion | null {
  let low = 0;
  let high = regions.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const region = regions[mid];
    if (region === undefined) return null;
    if (byte < region.startByte) high = mid - 1;
    else if (byte >= region.endByte) low = mid + 1;
    else return region;
  }
  return null;
}

export function isProsePosition(analysis: EditorAnalysis, byte: number): boolean {
  if (regionAt(analysis.proseRegions, byte) !== null) return true;
  // Host regions use half-open spans, while an editor cursor may sit exactly
  // at EOF. Preserve opacity at every interior boundary.
  const totalBytes = byteOffsets(analysis.text)[analysis.text.length] ?? 0;
  return byte === totalBytes && byte > 0 && regionAt(analysis.proseRegions, byte - 1) !== null;
}

function escaped(text: string, index: number): boolean {
  let slashes = 0;
  for (let cursor = index - 1; cursor >= 0 && text.charCodeAt(cursor) === 0x5c; cursor--) slashes++;
  return slashes % 2 === 1;
}

/** Tolerant lexical sequence depth at a UTF-8 cursor byte. */
export function sequenceDepthAt(analysis: EditorAnalysis, cursorByte: number): number {
  const offsets = byteOffsets(analysis.text);
  const cursor = charIndexAtByte(offsets, cursorByte);
  let depth = 0;
  for (let index = 0; index < cursor; index++) {
    const byte = offsets[index] ?? 0;
    const region = regionAt(analysis.proseRegions, byte);
    if (region === null) continue;
    const nextByte = offsets[index + 1] ?? byte;
    if (nextByte >= region.endByte || escaped(analysis.text, index)) continue;
    if (analysis.text.startsWith("{<", index)) {
      depth++;
      index++;
    } else if (analysis.text.startsWith(">}", index) && depth > 0) {
      depth--;
      index++;
    }
  }
  return depth;
}

function canonicalRecoveredName(raw: string): RagName | null {
  const parser = hostParserFor("recovered.rn");
  if (parser === null) return null;
  const probe = `{<x ^${raw}>}`;
  const parsed = parser.parse(probe, "recovered.rn" as DocumentId);
  if (parsed.ok) {
    for (const id of parsed.graph.ragIds) return occurrenceLexeme(parsed.graph, id).name;
  }
  const version = inspectRenownGrammarVersion(probe).grammarVersion;
  return isRagNameForVersion(raw, version) ? raw as RagName : null;
}

function canonicalOccurrenceAt(analysis: EditorAnalysis, byteOffset: number): EditorOccurrence | null {
  if (!analysis.strict.ok) return null;
  for (const [id, record] of analysis.strict.graph.sequences) {
    if (!analysis.strict.graph.ragIds.has(id as RagId)) continue;
    const span = record.span;
    if (span === null || byteOffset < span.startByte || byteOffset >= span.endByte) continue;
    const { name } = occurrenceLexeme(analysis.strict.graph, id as RagId);
    const pinNode = metaTree(analysis.strict.graph, id as RagId).children.find(
      (child) => child.name === "def-v" && child.modifier?.kind === "scalar",
    );
    const pin = pinNode?.modifier?.kind === "scalar" ? Number(pinNode.modifier.value) : Number.NaN;
    return {
      name,
      explicitPin: Number.isInteger(pin) && pin > 0 ? pin : null,
      startByte: span.startByte,
      endByte: span.endByte,
      provisional: false,
    };
  }
  return null;
}

/**
 * Finds a canonical occurrence, or a completed local name in an invalid
 * sequence. The latter is deliberately labelled provisional.
 */
export function occurrenceAt(analysis: EditorAnalysis, byteOffset: number): EditorOccurrence | null {
  const canonical = canonicalOccurrenceAt(analysis, byteOffset);
  if (canonical !== null || analysis.strict.ok) return canonical;
  if (!isProsePosition(analysis, byteOffset) || sequenceDepthAt(analysis, byteOffset) === 0) return null;

  const offsets = byteOffsets(analysis.text);
  let cursor = charIndexAtByte(offsets, byteOffset);
  const grammarVersion = inspectRenownGrammarVersion(analysis.text).grammarVersion;
  if (cursor > 0 && !isRagNameRunCode(analysis.text.charCodeAt(cursor), grammarVersion)) cursor--;
  let start = cursor;
  while (start > 0 && isRagNameRunCode(analysis.text.charCodeAt(start - 1), grammarVersion)) start--;
  let end = Math.max(cursor, start);
  while (end < analysis.text.length && isRagNameRunCode(analysis.text.charCodeAt(end), grammarVersion)) end++;
  if (end <= start) return null;

  let prefix = start - 1;
  while (prefix >= 0 && /\s/u.test(analysis.text[prefix] ?? "")) prefix--;
  const introducer = prefix >= 0 ? analysis.text[prefix] : "";
  if (introducer !== "^" && introducer !== "," && introducer !== "(") return null;

  const name = canonicalRecoveredName(analysis.text.slice(start, end));
  if (name === null) return null;
  return {
    name,
    explicitPin: null,
    startByte: offsets[start] ?? byteOffset,
    endByte: offsets[end] ?? byteOffset,
    provisional: true,
  };
}

/** Whether recovery can safely offer a rag name at this cursor. */
export function acceptsRagCompletion(analysis: EditorAnalysis, cursorByte: number): boolean {
  if (!isProsePosition(analysis, cursorByte)) return false;
  if (analysis.strict.ok) return analysis.profileName !== "ts-js" && analysis.profileName !== "python"
    ? true
    : sequenceDepthAt(analysis, cursorByte) > 0;
  if (sequenceDepthAt(analysis, cursorByte) === 0) return false;

  const offsets = byteOffsets(analysis.text);
  const grammarVersion = inspectRenownGrammarVersion(analysis.text).grammarVersion;
  let start = charIndexAtByte(offsets, cursorByte);
  while (start > 0 && isRagNameRunCode(analysis.text.charCodeAt(start - 1), grammarVersion)) start--;
  let prefix = start - 1;
  while (prefix >= 0 && /\s/u.test(analysis.text[prefix] ?? "")) prefix--;
  const introducer = prefix >= 0 ? analysis.text[prefix] : "";
  return introducer === "^" || introducer === "," || introducer === "(";
}
