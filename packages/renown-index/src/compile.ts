/**
 * `@soverain/renown-index` — `compile`: strip plus the v1 source map.
 *
 * Contract: specs/contracts/r1-interfaces.rn §2.4 — `compileWithMap`'s pure
 * library surface, the FROZEN `renown-linemap/1` map (cheap v1; full segment
 * maps are explicitly deferred) and `renown-compile/1` envelope, and the
 * `renown compile` CLI (§2.1.2 in-package seam, §2.1.3 profile-resolution
 * rule shared with `check`/`strip`/`ast`/`adopt`). Normative:
 * specs/normative/renown-spec-1.0.md §7.1 (core strip — the Markdown
 * empty-annotation-line collapse is the only line remover), §7.2 (the source
 * map obligation), §10.2 G10 (clean files compile to the identity) / G12 (no
 * line is ever removed outside the Markdown collapse).
 *
 * `output` always comes from `stripDocument` itself (native `markdown`/`text`
 * profiles resolved from `parser.profileName`), so it is byte-identical to
 * `strip` by construction rather than by a second, independently maintained
 * walk. The map is then derived separately from the parsed graph: every
 * non-virtual sequence's span pins its `{<`/`>}` delimiter bytes, and each
 * sequence's level-0 rags (grouped into their written comma-joined tokens)
 * pin the erased tag-token bytes; a source line vanishes from the map only
 * when it is touched by one of those erasures *and* nothing else survives
 * the trim (§7.1, H8 — "only a line renown emptied disappears"). A code-host
 * profile has no stripper reachable from this pure function (§2.1.3's lazy
 * resolution is a CLI-level concern); G12 guarantees it never removes a line
 * either way, so the identity map is the honest, if unstripped, answer here.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

import {
  inspectRenownGrammarVersion,
  markdownProfile,
  parseDocument,
  profileForPath,
  stripDocument,
  textProfile,
  type DocumentId,
  type HostProfile,
  type ParseOutcome,
  type RagId,
  type RenownDiagnostic,
  type RenownGraph,
  type SourceSpan,
} from "@soverain/renown-core";

import type { DocumentParser } from "./indexer.js";

// ─── §2.4 public surface ──────────────────────────────────────────────────────

export interface LineMap {
  readonly schema: "renown-linemap/1";
  readonly file: string;
  readonly pairs: readonly (readonly [number, number])[];
}

export type CompileOutcome =
  | { readonly ok: true; readonly output: string; readonly map: LineMap }
  | { readonly ok: false; readonly diagnostics: readonly RenownDiagnostic[] };

function nativeHostProfile(profileName: string): HostProfile | null {
  if (profileName === markdownProfile.name) return markdownProfile;
  if (profileName === textProfile.name) return textProfile;
  return null;
}

function countLines(text: string): number {
  return text.length === 0 ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
}

function identityPairs(text: string): readonly (readonly [number, number])[] {
  const n = countLines(text);
  return Array.from({ length: n }, (_, index) => [index + 1, index + 1] as const);
}

function buildMap(file: string, pairs: readonly (readonly [number, number])[]): LineMap {
  return { schema: "renown-linemap/1", file, pairs };
}

// ─── The Markdown collapse: which source lines vanish (§7.1, H8) ─────────────

interface LineEntry {
  readonly text: string;
  readonly startChar: number;
}

/** Source lines, dropping the phantom trailing entry a final `\n` produces. */
function splitLinesWithStarts(source: string): readonly LineEntry[] {
  if (source.length === 0) return [];
  const raw = source.split("\n");
  const lines = source.endsWith("\n") ? raw.slice(0, -1) : raw;
  const entries: LineEntry[] = [];
  let pos = 0;
  for (const text of lines) {
    entries.push({ text, startChar: pos });
    pos += text.length + 1;
  }
  return entries;
}

/** UTF-8 byte width of one UTF-16 code unit (mirrors `renown-core/strip.ts`). */
function unitWidth(source: string, index: number): number {
  const code = source.charCodeAt(index);
  if (code < 0x80) return 1;
  if (code < 0x800) return 2;
  if (code >= 0xd800 && code <= 0xdbff) {
    const low = source.charCodeAt(index + 1);
    return low >= 0xdc00 && low <= 0xdfff ? 2 : 3;
  }
  if (code >= 0xdc00 && code <= 0xdfff) {
    const high = source.charCodeAt(index - 1);
    return high >= 0xd800 && high <= 0xdfff ? 2 : 3;
  }
  return 3;
}

function buildByteOffsets(source: string): readonly number[] {
  const offsets: number[] = new Array<number>(source.length + 1);
  let bytes = 0;
  for (let i = 0; i < source.length; i++) {
    offsets[i] = bytes;
    bytes += unitWidth(source, i);
  }
  offsets[source.length] = bytes;
  return offsets;
}

/** Largest char index whose byte offset is `<= value`, over an ascending array. */
function floorIndex(ascending: readonly number[], value: number): number {
  let low = 0;
  let high = ascending.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if ((ascending[mid] as number) <= value) low = mid;
    else high = mid - 1;
  }
  return low;
}

interface Erasure {
  readonly line: number;
  readonly startByte: number;
  readonly endByte: number;
}

/** A tag node's own span excludes a trailing meta-tree; extend past it (depth-counted, `(`/`)` are ASCII). */
function extendPastMetaTree(source: string, byteOffsets: readonly number[], endByte: number): number {
  const start = floorIndex(byteOffsets, endByte);
  if (source.charCodeAt(start) !== 0x28 /* ( */) return endByte;
  let depth = 0;
  let k = start;
  for (; k < source.length; k++) {
    const code = source.charCodeAt(k);
    if (code === 0x28) depth += 1;
    else if (code === 0x29 /* ) */) {
      depth -= 1;
      if (depth === 0) {
        k += 1;
        break;
      }
    }
  }
  return byteOffsets[k] as number;
}

/**
 * Level-0 rags sharing one written `^a,b,c` token are consecutive in
 * `sequence[2]` with nothing but a comma between their spans (the same test
 * the parser's own `scanTagList` continuation applies). The token's erased
 * extent runs from the caret before the first tag through the last tag's
 * span, past any trailing meta-tree.
 */
function tokenErasures(
  source: string,
  byteOffsets: readonly number[],
  graph: RenownGraph,
  ragIds: readonly RagId[],
): readonly Erasure[] {
  const erasures: Erasure[] = [];
  let i = 0;
  while (i < ragIds.length) {
    const first = graph.sequences.get(ragIds[i] as RagId);
    if (first === undefined || first.span === null) {
      i += 1;
      continue;
    }
    let last = first;
    let j = i + 1;
    for (; j < ragIds.length; j++) {
      const candidate = graph.sequences.get(ragIds[j] as RagId);
      if (candidate === undefined || candidate.span === null) break;
      const lastSpan = last.span as SourceSpan;
      const gapStart = floorIndex(byteOffsets, lastSpan.endByte);
      const gapEnd = floorIndex(byteOffsets, candidate.span.startByte);
      if (source.slice(gapStart, gapEnd) !== ",") break;
      last = candidate;
    }
    const firstSpan = first.span as SourceSpan;
    const lastSpan = last.span as SourceSpan;
    erasures.push({
      line: firstSpan.startLine,
      startByte: firstSpan.startByte - 1,
      endByte: extendPastMetaTree(source, byteOffsets, lastSpan.endByte),
    });
    i = j;
  }
  return erasures;
}

/** Does removing every known erasure from this line leave nothing but whitespace? */
function isEmptied(line: LineEntry, erasures: readonly Erasure[], byteOffsets: readonly number[]): boolean {
  const ranges = erasures
    .map(
      (erasure) =>
        [
          floorIndex(byteOffsets, erasure.startByte) - line.startChar,
          floorIndex(byteOffsets, erasure.endByte) - line.startChar,
        ] as const,
    )
    .sort((a, b) => a[0] - b[0]);
  let remainder = "";
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start > cursor) remainder += line.text.slice(cursor, start);
    cursor = Math.max(cursor, end);
  }
  remainder += line.text.slice(cursor);
  return remainder.trim().length === 0;
}

function markdownPairs(source: string, graph: RenownGraph): readonly (readonly [number, number])[] {
  const lines = splitLinesWithStarts(source);
  if (lines.length === 0) return [];
  const byteOffsets = buildByteOffsets(source);

  const erasuresByLine = new Map<number, Erasure[]>();
  const addErasure = (erasure: Erasure): void => {
    const list = erasuresByLine.get(erasure.line);
    if (list === undefined) erasuresByLine.set(erasure.line, [erasure]);
    else list.push(erasure);
  };

  for (const [id, record] of graph.sequences) {
    if (record.virtualKind !== null) continue;
    if (graph.ragIds.has(id as RagId)) continue;
    const span = record.span;
    if (span === null) continue;
    addErasure({ line: span.startLine, startByte: span.startByte, endByte: span.startByte + 2 });
    addErasure({ line: span.endLine, startByte: span.endByte - 2, endByte: span.endByte });
    for (const erasure of tokenErasures(source, byteOffsets, graph, record.sequence[2])) addErasure(erasure);
  }

  const pairs: [number, number][] = [];
  let outLine = 0;
  for (let index = 0; index < lines.length; index++) {
    const lineNumber = index + 1;
    const erasures = erasuresByLine.get(lineNumber);
    const line = lines[index] as LineEntry;
    if (erasures !== undefined && isEmptied(line, erasures, byteOffsets)) continue;
    outLine += 1;
    pairs.push([outLine, lineNumber]);
  }
  return pairs;
}

// ─── §2.4 `compileWithMap` ────────────────────────────────────────────────────

export function compileWithMap(source: string, path: string, parser: DocumentParser): CompileOutcome {
  const documentId = path as DocumentId;
  const parsed = parser.parse(source, documentId);
  if (!parsed.ok) return { ok: false, diagnostics: parsed.diagnostics };

  const profile = nativeHostProfile(parser.profileName);
  if (profile === null) {
    // Code-host stripping needs a `CodeProfile` (its `partition`), which the
    // §2.1.3 lazy CLI seam resolves but this pure function never sees; G12
    // still holds (no line is ever removed), so identity is the honest map.
    // Frozen Renown 1.0 code-host compilation returned the original source.
    // Only a declared 1.1 document activates the newly available host-aware
    // stripper; this keeps the entire headerless lowercase corpus byte-stable.
    const declared11 = inspectRenownGrammarVersion(source).grammarVersion === "renown/1.1";
    const stripped = declared11 ? parser.strip?.(source, documentId) : undefined;
    if (stripped !== undefined && !stripped.ok) {
      return { ok: false, diagnostics: stripped.diagnostics };
    }
    const output = stripped?.output ?? source;
    return {
      ok: true,
      output,
      map: buildMap(path, identityPairs(output)),
    };
  }

  const stripped = stripDocument(source, { documentId, profile });
  if (!stripped.ok) return { ok: false, diagnostics: stripped.diagnostics };

  const pairs = stripped.output.length === 0
    ? []
    : profile.name === "markdown"
      ? markdownPairs(source, parsed.graph)
      : identityPairs(stripped.output);
  return { ok: true, output: stripped.output, map: buildMap(path, pairs) };
}

// ─── §2.1.2/.3: the CLI seam ──────────────────────────────────────────────────

const EXIT_OK = 0;
const EXIT_DIAGNOSTICS = 1;
const EXIT_USAGE = 2;

const PKG_PROFILES_CODE = "@soverain/renown-profiles-code";
const SCHEMA = "renown-compile/1";

const PROFILES: { readonly markdown: HostProfile; readonly text: HostProfile } = {
  markdown: markdownProfile,
  text: textProfile,
};

function isProfileName(name: string): name is "markdown" | "text" | "ts-js" | "python" {
  return name === "markdown" || name === "text" || name === "ts-js" || name === "python";
}

function nativeDocumentParser(profile: HostProfile): DocumentParser {
  return {
    profileName: profile.name,
    parse: (source, documentId) => parseDocument(source, { documentId, profile }),
  };
}

/** The one `await import()`: `specifier` is always the literal package constant above. */
async function loadModule(specifier: string): Promise<Record<string, unknown> | undefined> {
  try {
    return (await import(specifier)) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

async function attemptProfilesCodeAuto(file: string): Promise<DocumentParser | undefined> {
  const mod = await loadModule(PKG_PROFILES_CODE);
  if (mod === undefined) return undefined;
  const hostParserFor = mod["hostParserFor"] as (path: string) => DocumentParser | null;
  const parser = hostParserFor(file);
  return parser === null ? undefined : parser;
}

async function attemptProfilesCodeExplicit(name: "ts-js" | "python"): Promise<DocumentParser | undefined> {
  const mod = await loadModule(PKG_PROFILES_CODE);
  if (mod === undefined) return undefined;
  const codeProfileByName = mod["codeProfileByName"] as (name: string) => unknown;
  const parseHostDocument = mod["parseHostDocument"] as (
    source: string,
    documentId: DocumentId,
    profile: unknown,
  ) => ParseOutcome;
  const stripHostDocument = mod["stripHostDocument"] as (
    source: string,
    documentId: DocumentId,
    profile: unknown,
  ) => import("@soverain/renown-core").StripOutcome;
  const codeProfile = codeProfileByName(name);
  return {
    profileName: name,
    parse: (source, documentId) => parseHostDocument(source, documentId, codeProfile),
    strip: (source, documentId) => stripHostDocument(source, documentId, codeProfile),
  };
}

/** RN101: no profile for the path/extension and none supplied (m1 §4.1, H10). */
function unknownProfileDiagnostic(file: string): RenownDiagnostic {
  return {
    code: "RN101",
    severity: "error",
    message: `no host profile for '${file}'; pass --profile <markdown|text>`,
    span: null,
  };
}

type ParserResolution =
  | { readonly ok: true; readonly parser: DocumentParser }
  | { readonly ok: false; readonly reason: "diagnostics"; readonly diagnostics: readonly RenownDiagnostic[] }
  | { readonly ok: false; readonly reason: "not-installed"; readonly message: string };

/** §2.1.3, shared with `check`/`strip`/`ast`/`adopt`. */
async function resolveParser(file: string, requested: string | undefined): Promise<ParserResolution> {
  if (requested === "markdown" || requested === "text") {
    return { ok: true, parser: nativeDocumentParser(PROFILES[requested]) };
  }
  if (requested === "ts-js" || requested === "python") {
    const parser = await attemptProfilesCodeExplicit(requested);
    if (parser === undefined) {
      return {
        ok: false,
        reason: "not-installed",
        message: `renown: --profile ${requested} requires ${PKG_PROFILES_CODE} (not yet installed)`,
      };
    }
    return { ok: true, parser };
  }

  const native = profileForPath(file);
  if (native !== null) return { ok: true, parser: nativeDocumentParser(native) };

  const auto = await attemptProfilesCodeAuto(file);
  if (auto !== undefined) return { ok: true, parser: auto };

  return { ok: false, reason: "diagnostics", diagnostics: [unknownProfileDiagnostic(file)] };
}

function emitJsonLine(payload: unknown): void {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

function renderDiagnostic(file: string, diagnostic: RenownDiagnostic): string {
  const where = diagnostic.span === null ? file : `${file}:${diagnostic.span.startLine}`;
  return `${where}: ${diagnostic.severity} ${diagnostic.code}: ${diagnostic.message}\n`;
}

function reportDiagnostics(file: string, diagnostics: readonly RenownDiagnostic[]): void {
  for (const diagnostic of diagnostics) process.stderr.write(renderDiagnostic(file, diagnostic));
}

function fail(message: string): number {
  process.stderr.write(`renown compile: ${message}\n`);
  return EXIT_USAGE;
}

interface CompileArgs {
  readonly profile?: string;
  readonly map?: string;
  readonly json?: boolean;
}

/**
 * `renown compile <file> [--profile <name>] [--map <path>] [--json]` (§2.4).
 * Without `--json`, stdout is exactly the stripped host output (byte-identical
 * to `renown strip`); `--map` additionally writes the `renown-linemap/1` file.
 * With `--json`, the `renown-compile/1` envelope carries `output` and the map
 * inline; `--map` still writes the file. Exit codes as `strip`.
 */
export async function run(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number> {
  let values: CompileArgs;
  let positionals: string[];
  try {
    const parsed = parseArgs({
      args: argv as string[],
      options: {
        profile: { type: "string" },
        map: { type: "string" },
        json: { type: "boolean" },
      },
      allowPositionals: true,
    });
    values = parsed.values;
    positionals = parsed.positionals;
  } catch (error) {
    return fail(error instanceof Error ? error.message : "could not parse arguments");
  }

  const [file, ...extra] = positionals;
  if (file === undefined) return fail("compile needs a <file> operand");
  if (extra.length > 0) return fail(`unexpected operand '${extra[0]}'`);
  if (values.profile !== undefined && !isProfileName(values.profile)) {
    return fail(`unknown profile '${values.profile}' (expected markdown, text, ts-js, or python)`);
  }

  let source: string;
  try {
    source = readFileSync(file, "utf8");
  } catch (error) {
    process.stderr.write(`renown compile: ${error instanceof Error ? error.message : `cannot read '${file}'`}\n`);
    return EXIT_USAGE;
  }

  const json = values.json === true;
  const resolution = await resolveParser(file, values.profile);
  if (!resolution.ok) {
    if (resolution.reason === "not-installed") {
      process.stderr.write(`${resolution.message}\n`);
      return EXIT_USAGE;
    }
    if (json) emitJsonLine({ ok: false, schema: SCHEMA, diagnostics: resolution.diagnostics });
    else reportDiagnostics(file, resolution.diagnostics);
    return EXIT_DIAGNOSTICS;
  }

  const outcome = compileWithMap(source, file, resolution.parser);
  if (!outcome.ok) {
    if (json) emitJsonLine({ ok: false, schema: SCHEMA, diagnostics: outcome.diagnostics });
    else reportDiagnostics(file, outcome.diagnostics);
    return EXIT_DIAGNOSTICS;
  }

  if (values.map !== undefined) writeFileSync(values.map, JSON.stringify(outcome.map));

  if (json) emitJsonLine({ ok: true, schema: SCHEMA, output: outcome.output, map: outcome.map });
  else process.stdout.write(outcome.output);

  return EXIT_OK;
}
