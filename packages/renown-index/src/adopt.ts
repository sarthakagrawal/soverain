#!/usr/bin/env bun
/**
 * `@soverain/renown-index` — `adopt`: pre-existing digraph/escape collision
 * report and escape-rewrite (renown-spec §13.1.5).
 *
 * Contract: specs/contracts/r1-interfaces.rn §2.3 — the closed collision-kind
 * set over PROSE content only (opaque/exempt bytes are inert and never
 * collide); the FROZEN `renown-adopt/1` envelope; the round-trip property.
 * Normative: renown-spec-1.0.md §13.1.5 (adopt's purpose: report, change
 * nothing unless asked), §3.1 (escapes), §2.1 (exempt vs opaque).
 *
 * `adoptScan`/`adoptRewrite` are pure: the partition they scan comes from
 * `profileForPath` (M1 native profiles). A path `profileForPath` does not
 * know falls back to treating the whole document as prose — this subtask
 * exercises only the native profiles (§2.3); a resolver-selected code
 * profile's own region source is a later ADR's concern. `run` is the CLI
 * seam (§2.1.2) and is the only IO in this module.
 *
 * A literal `{<`/`>}` in prose is *always* a collision, whether or not it
 * would happen to parse as a balanced pair (renown-spec §13.1.5: adopt
 * protects literal text, it does not judge whether the text would parse). A
 * pre-existing `\{<`/`\>}`/`\^` spelling is different: it is only reported
 * (and counted `unresolvable`) when it does not bracket-match a
 * corresponding escaped counterpart elsewhere in the document. A matched
 * `\{<` … `\>}` pair — exactly what `adoptRewrite` itself produces — already
 * round-trips (strip restores the original bytes, and re-parsing the
 * unescaped pair is a balanced, harmless sequence), so it is not a collision
 * at all; that is what makes a rewritten file re-scan clean. `\^` never
 * pairs with anything and is always reported.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

import {
  markdownProfile,
  parseDocument,
  profileForPath,
  textProfile,
  type DocumentId,
  type HostProfile,
  type HostRegion,
} from "@soverain/renown-core";

import type { DocumentParser } from "./indexer.js";
import type { SpanOut } from "./query.js";

// ─── Public surface (§2.3) ───────────────────────────────────────────────────

export interface AdoptCollision {
  readonly kind: "open-digraph" | "close-digraph" | "escape";
  readonly span: SpanOut;
  readonly excerpt: string;
}

export interface AdoptFileReport {
  readonly path: string;
  readonly profile: string;
  readonly collisions: readonly AdoptCollision[];
  readonly unresolvable: number;
}

// ─── UTF-8 byte offsets (mirrors renown-core's parse.ts/strip.ts) ────────────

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
    return high >= 0xd800 && high <= 0xdbff ? 2 : 3;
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

/** Largest index whose entry is `<= value`, over an ascending array. */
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

// ─── Host partition: prose bytes only (§2.1's exempt/opaque are inert) ──────

function regionsFor(source: string, path: string, totalBytes: number): readonly HostRegion[] {
  const profile = profileForPath(path);
  if (profile === null) return [{ kind: "prose", startByte: 0, endByte: totalBytes }];
  const outcome = profile.partition(source, path as DocumentId);
  return outcome.ok ? outcome.regions : [{ kind: "prose", startByte: 0, endByte: totalBytes }];
}

// ─── The scan: candidates, then escape bracket-matching ─────────────────────

type RawKind = "open-digraph" | "close-digraph" | "escape-open" | "escape-close" | "escape-caret";

interface RawCandidate {
  readonly rawKind: RawKind;
  readonly start: number;
  readonly end: number;
}

interface CharSpan {
  readonly start: number;
  readonly end: number;
}

/**
 * One left-to-right pass over the prose stream. Escape spellings are checked
 * before the bare digraphs at every position so `\{<` is never also counted
 * as an `open-digraph` (§2.3: "an escape spelling is ONE collision").
 */
function findCandidates(source: string, isProse: (index: number) => boolean): readonly RawCandidate[] {
  const matches = (needle: string, at: number): boolean => {
    for (let k = 0; k < needle.length; k++) {
      if (!isProse(at + k) || source.charCodeAt(at + k) !== needle.charCodeAt(k)) return false;
    }
    return true;
  };

  const candidates: RawCandidate[] = [];
  let i = 0;
  while (i < source.length) {
    if (!isProse(i)) {
      i++;
      continue;
    }
    if (matches("\\{<", i)) {
      candidates.push({ rawKind: "escape-open", start: i, end: i + 3 });
      i += 3;
      continue;
    }
    if (matches("\\>}", i)) {
      candidates.push({ rawKind: "escape-close", start: i, end: i + 3 });
      i += 3;
      continue;
    }
    if (matches("\\^", i)) {
      candidates.push({ rawKind: "escape-caret", start: i, end: i + 2 });
      i += 2;
      continue;
    }
    if (matches("{<", i)) {
      candidates.push({ rawKind: "open-digraph", start: i, end: i + 2 });
      i += 2;
      continue;
    }
    if (matches(">}", i)) {
      candidates.push({ rawKind: "close-digraph", start: i, end: i + 2 });
      i += 2;
      continue;
    }
    i++;
  }
  return candidates;
}

/**
 * Indices (into `candidates`) of escape spellings that stay collisions: an
 * unmatched `\{<` or `\>}`, plus every `\^` (it has no pairing partner). A
 * bracket-matched `\{<` … `\>}` pair is the round-trip-safe shape adopt's own
 * rewrite produces, so it is excluded entirely — not merely uncounted.
 */
function unresolvedEscapeIndices(candidates: readonly RawCandidate[]): ReadonlySet<number> {
  const unresolved = new Set<number>();
  const openStack: number[] = [];
  for (let index = 0; index < candidates.length; index++) {
    const kind = (candidates[index] as RawCandidate).rawKind;
    if (kind === "escape-open") {
      openStack.push(index);
      continue;
    }
    if (kind === "escape-close") {
      if (openStack.pop() === undefined) unresolved.add(index);
      continue;
    }
    if (kind === "escape-caret") unresolved.add(index);
  }
  for (const openIndex of openStack) unresolved.add(openIndex);
  return unresolved;
}

interface CollisionScan {
  readonly collisions: readonly AdoptCollision[];
  /** Char spans of the raw digraphs `--write` escapes, in document order. */
  readonly escapeTargets: readonly CharSpan[];
}

function scanCollisions(source: string, path: string): CollisionScan {
  const byteOffsets = buildByteOffsets(source);
  const totalBytes = byteOffsets[source.length] as number;
  const regions = regionsFor(source, path, totalBytes);

  const nonProse = new Uint8Array(source.length);
  for (const region of regions) {
    if (region.kind === "prose") continue;
    nonProse.fill(1, floorIndex(byteOffsets, region.startByte), floorIndex(byteOffsets, region.endByte));
  }
  const isProse = (index: number): boolean => index >= 0 && index < source.length && nonProse[index] === 0;

  const lineStarts: number[] = [0];
  for (let k = 0; k < source.length; k++) {
    if (source.charCodeAt(k) === 0x0a) lineStarts.push(k + 1);
  }
  const lineAt = (index: number): number => floorIndex(lineStarts, index) + 1;

  const candidates = findCandidates(source, isProse);
  const unresolved = unresolvedEscapeIndices(candidates);

  const toCollision = (candidate: RawCandidate): AdoptCollision => {
    const kind: AdoptCollision["kind"] =
      candidate.rawKind === "open-digraph"
        ? "open-digraph"
        : candidate.rawKind === "close-digraph"
          ? "close-digraph"
          : "escape";
    const excerpt =
      kind === "open-digraph" ? "{<" : kind === "close-digraph" ? ">}" : source.slice(candidate.start, candidate.end);
    return {
      kind,
      excerpt,
      span: {
        path,
        startByte: byteOffsets[candidate.start] as number,
        endByte: byteOffsets[candidate.end] as number,
        startLine: lineAt(candidate.start),
        endLine: lineAt(candidate.end > candidate.start ? candidate.end - 1 : candidate.start),
      },
    };
  };

  const collisions: AdoptCollision[] = [];
  const escapeTargets: CharSpan[] = [];
  for (let index = 0; index < candidates.length; index++) {
    const candidate = candidates[index] as RawCandidate;
    if (candidate.rawKind === "open-digraph" || candidate.rawKind === "close-digraph") {
      collisions.push(toCollision(candidate));
      escapeTargets.push({ start: candidate.start, end: candidate.end });
      continue;
    }
    if (unresolved.has(index)) collisions.push(toCollision(candidate));
  }

  return { collisions, escapeTargets };
}

// ─── Library (pure; §2.3) ────────────────────────────────────────────────────

export function adoptScan(source: string, path: string, parser: DocumentParser): AdoptFileReport {
  const { collisions } = scanCollisions(source, path);
  const unresolvable = collisions.filter((collision) => collision.kind === "escape").length;
  return { path, profile: parser.profileName, collisions, unresolvable };
}

export function adoptRewrite(
  source: string,
  path: string,
  parser: DocumentParser,
): { readonly output: string; readonly report: AdoptFileReport } {
  const { collisions, escapeTargets } = scanCollisions(source, path);
  const unresolvable = collisions.filter((collision) => collision.kind === "escape").length;

  let output = "";
  let cursor = 0;
  for (const target of escapeTargets) {
    output += source.slice(cursor, target.start);
    output += "\\";
    output += source.slice(target.start, target.end);
    cursor = target.end;
  }
  output += source.slice(cursor);

  return { output, report: { path, profile: parser.profileName, collisions, unresolvable } };
}

// ─── The CLI (§2.1.2 seam; routed from cli.ts's frozen verb table) ──────────

const EXIT_OK = 0;
const EXIT_COLLISIONS = 1;
const EXIT_USAGE = 2;

const PROFILES: { readonly markdown: HostProfile; readonly text: HostProfile } = {
  markdown: markdownProfile,
  text: textProfile,
};

function isNativeProfileName(name: string): name is "markdown" | "text" {
  return name === "markdown" || name === "text";
}

const USAGE = "usage: renown adopt <file>... [--profile <markdown|text>] [--write] [--json]";

function fail(message: string): number {
  process.stderr.write(`renown: ${message}\n${USAGE}\n`);
  return EXIT_USAGE;
}

function emitJsonLine(payload: unknown): void {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

/** Unpinned (§2.3): one line per file, one line per collision found. */
function humanReport(report: AdoptFileReport): string {
  if (report.collisions.length === 0) return `${report.path}: clean\n`;
  const lines = report.collisions.map(
    (collision) => `${report.path}:${collision.span.startLine}  ${collision.kind}  ${JSON.stringify(collision.excerpt)}`,
  );
  return `${lines.join("\n")}\n`;
}

interface AdoptFlags {
  readonly profile?: string | undefined;
  readonly write?: boolean | undefined;
  readonly json?: boolean | undefined;
}

export async function run(
  argv: readonly string[],
  _env: Readonly<Record<string, string | undefined>>,
): Promise<number> {
  let values: AdoptFlags;
  let positionals: readonly string[];
  try {
    const parsed = parseArgs({
      args: [...argv],
      options: {
        profile: { type: "string" },
        write: { type: "boolean" },
        json: { type: "boolean" },
      },
      allowPositionals: true,
      strict: true,
    });
    values = parsed.values;
    positionals = parsed.positionals;
  } catch (error) {
    return fail(error instanceof Error ? error.message : "could not parse arguments");
  }

  if (positionals.length === 0) return fail("adopt needs at least one <file> operand");

  const requested = values.profile;
  if (requested !== undefined && !isNativeProfileName(requested)) {
    return fail(`unknown profile '${requested}' (expected markdown or text)`);
  }

  const write = values.write === true;
  const json = values.json === true;

  const reports: AdoptFileReport[] = [];

  for (const file of positionals) {
    let source: string;
    try {
      source = readFileSync(file, "utf8");
    } catch (error) {
      process.stderr.write(`renown: ${error instanceof Error ? error.message : `cannot read '${file}'`}\n`);
      return EXIT_USAGE;
    }

    const profile = requested !== undefined ? PROFILES[requested] : profileForPath(file);
    if (profile === null) {
      process.stderr.write(`renown: no host profile for '${file}'; pass --profile <markdown|text>\n`);
      return EXIT_USAGE;
    }

    const parser: DocumentParser = {
      profileName: profile.name,
      parse: (text, documentId) => parseDocument(text, { documentId, profile }),
    };

    if (write) {
      const { output, report } = adoptRewrite(source, file, parser);
      try {
        writeFileSync(file, output);
      } catch (error) {
        process.stderr.write(`renown: ${error instanceof Error ? error.message : `cannot write '${file}'`}\n`);
        return EXIT_USAGE;
      }
      reports.push(report);
    } else {
      reports.push(adoptScan(source, file, parser));
    }
  }

  const failing = write
    ? reports.some((report) => report.unresolvable > 0)
    : reports.some((report) => report.collisions.length > 0);

  if (json) {
    emitJsonLine({ ok: true, schema: "renown-adopt/1", written: write, files: reports });
  } else {
    for (const report of reports) process.stdout.write(humanReport(report));
  }

  return failing ? EXIT_COLLISIONS : EXIT_OK;
}
