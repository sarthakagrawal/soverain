import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";

import {
  markdownProfile,
  occurrenceLexeme,
  parseDocument,
  type DocumentId,
  type RagId,
} from "@soverain/renown-core";

const MOVEMENTS = ["who", "thinks", "wants"] as const;
const CLAIM_FIELDS = ["judgment-opening", "judgment", "portrait-opening", "claim"] as const;
const CLAIM_RECORDS = new Set(["biography-claim", "biography-component", "portrait-claim"]);
const CLAIM_RAGS = new Set(["biography-claim", "biography-component", "portrait-claim"]);

export type Movement = (typeof MOVEMENTS)[number];

export interface Judgment {
  readonly key: string;
  readonly opening: string;
  readonly movement: Movement;
  readonly line: number;
}

export interface PhilosophyClaim {
  readonly persona: string;
  readonly opening: string;
  readonly line: number;
}

export interface InvalidClaim extends PhilosophyClaim {
  readonly nearest: string;
}

export interface ClaimRow extends Judgment {
  readonly personas: readonly string[];
}

export interface CoverageReport {
  readonly portrait: string;
  readonly philosophyPaths: readonly string[];
  readonly rows: readonly ClaimRow[];
  readonly claims: readonly PhilosophyClaim[];
  readonly invalid: readonly InvalidClaim[];
  readonly orphans: readonly ClaimRow[];
  readonly overClaims: readonly ClaimRow[];
}

interface ParsedSequence {
  readonly value: string;
  readonly rags: ReadonlySet<string>;
  readonly line: number;
}

function lexicalWords(value: string): string[] {
  return value.normalize("NFKC").match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) ?? [];
}

function normalizeWords(value: string): string {
  return lexicalWords(value).map((word) => word.toLowerCase()).join(" ");
}

function firstSixWords(value: string): string {
  return lexicalWords(value).slice(0, 6).join(" ");
}

function boldOpening(value: string): string | null {
  const trimmed = value.trimStart();
  if (!trimmed.startsWith("**")) return null;
  const end = trimmed.indexOf("**", 2);
  if (end === -1) return null;
  const opening = trimmed.slice(2, end).trim();
  return opening.length === 0 ? null : opening;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function parsedSequences(path: string): ParsedSequence[] {
  const source = readFileSync(path, "utf8");
  const outcome = parseDocument(source, {
    documentId: path as DocumentId,
    profile: markdownProfile,
  });
  if (!outcome.ok) {
    const diagnostics = outcome.diagnostics
      .map((diagnostic) => {
        const location = diagnostic.span === null ? path : `${path}:${diagnostic.span.startLine}`;
        return `${location}: ${diagnostic.code} ${diagnostic.message}`;
      })
      .join("\n");
    throw new Error(diagnostics);
  }

  const rows: ParsedSequence[] = [];
  for (const [id, record] of outcome.graph.sequences) {
    if (record.span === null || outcome.graph.ragIds.has(id as RagId)) continue;
    const rags = new Set(
      record.sequence[2].map((ragId) => occurrenceLexeme(outcome.graph, ragId).name as string),
    );
    rows.push({ value: record.sequence[1], rags, line: record.span.startLine });
  }
  return rows.sort((left, right) => left.line - right.line);
}

function movementOf(rags: ReadonlySet<string>): Movement | null {
  for (const movement of MOVEMENTS) {
    if (rags.has(movement)) return movement;
  }
  return null;
}

export function extractJudgments(path: string): Judgment[] {
  const judgments: Judgment[] = [];
  const keyed = new Map<string, Judgment>();
  for (const sequence of parsedSequences(path)) {
    const movement = movementOf(sequence.rags);
    if (movement === null || !sequence.rags.has("judgment")) continue;
    const opening = boldOpening(sequence.value) ?? firstSixWords(sequence.value);
    const key = normalizeWords(opening);
    if (key.length === 0) throw new Error(`${path}:${sequence.line}: judgment has no prose opening`);
    const judgment: Judgment = {
      key,
      opening,
      movement,
      line: sequence.line,
    };
    const previous = keyed.get(key);
    if (previous !== undefined) {
      throw new Error(
        `${path}:${sequence.line}: judgment opening collides with line ${previous.line}: ${opening}`,
      );
    }
    keyed.set(key, judgment);
    judgments.push(judgment);
  }
  return judgments;
}

function recordFields(value: string): ReadonlyMap<string, string> {
  const fields = new Map<string, string>();
  for (const rawLine of value.split(/\r?\n/u)) {
    const line = rawLine.trim();
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim();
    if (!/^[a-z][a-z0-9-]*$/u.test(key)) continue;
    fields.set(key, line.slice(colon + 1).trim());
  }
  return fields;
}

function isClaimRecord(fields: ReadonlyMap<string, string>, rags: ReadonlySet<string>): boolean {
  const kind = fields.get("record");
  if (kind !== undefined && CLAIM_RECORDS.has(kind)) return true;
  for (const rag of CLAIM_RAGS) {
    if (rags.has(rag)) return true;
  }
  return false;
}

export function extractClaims(path: string, persona = basename(dirname(path))): PhilosophyClaim[] {
  const claims: PhilosophyClaim[] = [];
  for (const sequence of parsedSequences(path)) {
    const fields = recordFields(sequence.value);
    if (!isClaimRecord(fields, sequence.rags)) continue;
    const opening = CLAIM_FIELDS.map((field) => fields.get(field)).find(
      (candidate): candidate is string => candidate !== undefined && candidate.length > 0,
    );
    if (opening === undefined) {
      throw new Error(`${path}:${sequence.line}: biography claim has no supported opening field`);
    }
    claims.push({ persona, opening, line: sequence.line });
  }
  return claims;
}

function datedPortraitKey(name: string): string | null {
  const matched = /^sarthak-(\d{4})-(\d{2})-(\d{2})(?:-(\d{4}))?\.rn$/u.exec(name);
  if (matched === null) return null;
  return `${matched[1]}${matched[2]}${matched[3]}${matched[4] ?? "0000"}`;
}

export function newestPortrait(root: string): string {
  const directory = join(root, "portraits");
  const candidates = readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => ({ name: entry.name, key: datedPortraitKey(entry.name) }))
    .filter((entry): entry is { name: string; key: string } => entry.key !== null)
    .sort((left, right) => compareText(left.key, right.key) || compareText(left.name, right.name));
  const newest = candidates.at(-1);
  if (newest === undefined) throw new Error(`${directory}: no dated sarthak-*.rn portrait found`);
  return join(directory, newest.name);
}

export function philosophyPaths(root: string): string[] {
  const directory = join(root, "agents");
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(directory, entry.name, "PHILOSOPHY.rn"))
    .filter((path) => existsSync(path))
    .sort(compareText);
}

function levenshtein(left: string, right: string): number {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const substitution = previous[rightIndex - 1]! +
        (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1);
      current[rightIndex] = Math.min(
        current[rightIndex - 1]! + 1,
        previous[rightIndex]! + 1,
        substitution,
      );
    }
    for (let index = 0; index < current.length; index += 1) previous[index] = current[index]!;
  }
  return previous[right.length]!;
}

function nearestOpening(opening: string, judgments: readonly Judgment[]): string {
  const normalized = normalizeWords(opening);
  const ranked = judgments
    .map((judgment) => ({ judgment, distance: levenshtein(normalized, judgment.key) }))
    .sort(
      (left, right) =>
        left.distance - right.distance ||
        left.judgment.line - right.judgment.line ||
        compareText(left.judgment.opening, right.judgment.opening),
    );
  return ranked[0]?.judgment.opening ?? "none";
}

function matchClaim(claim: PhilosophyClaim, judgments: readonly Judgment[]): Judgment | null {
  const exact = judgments.filter((judgment) => judgment.key === normalizeWords(claim.opening));
  if (exact.length === 1) return exact[0]!;
  const abbreviated = normalizeWords(firstSixWords(claim.opening));
  const matches = judgments.filter((judgment) => judgment.key === abbreviated);
  return matches.length === 1 ? matches[0]! : null;
}

function displayPath(root: string, path: string): string {
  const rel = relative(root, path).split(sep).join("/");
  return rel.startsWith("..") ? path : rel;
}

export function analyzeCoverage(root: string, selectedPortrait?: string): CoverageReport {
  const absoluteRoot = resolve(root);
  const portrait = selectedPortrait === undefined
    ? newestPortrait(absoluteRoot)
    : isAbsolute(selectedPortrait)
      ? selectedPortrait
      : resolve(absoluteRoot, selectedPortrait);
  if (!existsSync(portrait)) throw new Error(`${portrait}: portrait does not exist`);

  const judgments = extractJudgments(portrait);
  const paths = philosophyPaths(absoluteRoot);
  if (paths.length === 0) throw new Error(`${join(absoluteRoot, "agents")}: no */PHILOSOPHY.rn files found`);
  const claims = paths.flatMap((path) => extractClaims(path));
  const personasByKey = new Map(judgments.map((judgment) => [judgment.key, new Set<string>()]));
  const invalid: InvalidClaim[] = [];

  for (const claim of claims) {
    const judgment = matchClaim(claim, judgments);
    if (judgment === null) {
      invalid.push({ ...claim, nearest: nearestOpening(claim.opening, judgments) });
      continue;
    }
    personasByKey.get(judgment.key)!.add(claim.persona);
  }

  const rows = judgments.map((judgment): ClaimRow => ({
    ...judgment,
    personas: [...personasByKey.get(judgment.key)!].sort(compareText),
  }));
  return {
    portrait: displayPath(absoluteRoot, portrait),
    philosophyPaths: paths.map((path) => displayPath(absoluteRoot, path)),
    rows,
    claims,
    invalid,
    orphans: rows.filter((row) => row.personas.length === 0),
    overClaims: rows.filter((row) => row.personas.length >= 4),
  };
}

function listLine(row: ClaimRow): string {
  return `${row.movement}\t${row.opening}\t${row.personas.join(", ") || "—"}`;
}

export function formatCoverage(report: CoverageReport): string {
  const lines = [
    `PORTRAIT ${report.portrait}`,
    `PHILOSOPHIES ${report.philosophyPaths.length}`,
    "",
    "CLAIM TABLE",
    "movement\tjudgment\tpersonas",
    ...report.rows.map(listLine),
    "",
    `ORPHANS (${report.orphans.length})`,
    ...(report.orphans.length === 0
      ? ["none"]
      : report.orphans.map((row) => `- ${row.movement}: ${row.opening}`)),
    "",
    `OVER-CLAIMS (${report.overClaims.length})`,
    ...(report.overClaims.length === 0
      ? ["none"]
      : report.overClaims.map((row) => `- ${row.movement}: ${row.opening} <- ${row.personas.join(", ")}`)),
    "",
    `INVALID (${report.invalid.length})`,
    ...(report.invalid.length === 0
      ? ["none"]
      : report.invalid.map(
          (claim) =>
            `- ${claim.persona}: ${claim.opening} (nearest: ${claim.nearest}; ${claim.line})`,
        )),
    "",
    "COUNTS",
    `judgments=${report.rows.length} claims=${report.claims.length} valid=${report.claims.length - report.invalid.length} orphans=${report.orphans.length} over-claims=${report.overClaims.length} invalid=${report.invalid.length}`,
  ];
  return `${lines.join("\n")}\n`;
}

export function coverageExitCode(report: CoverageReport, reportOnly = false): number {
  if (reportOnly) return 0;
  return report.orphans.length > 0 || report.invalid.length > 0 ? 1 : 0;
}

export function runCli(argv: readonly string[]): number {
  try {
    const parsed = parseArgs({
      args: [...argv],
      options: {
        portrait: { type: "string" },
        root: { type: "string" },
        "report-only": { type: "boolean", default: false },
      },
      allowPositionals: false,
      strict: true,
    });
    const root = resolve(parsed.values.root ?? resolve(import.meta.dir, ".."));
    const report = analyzeCoverage(root, parsed.values.portrait);
    process.stdout.write(formatCoverage(report));
    return coverageExitCode(report, parsed.values["report-only"]);
  } catch (error) {
    process.stderr.write(`coverage: ${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }
}

if (import.meta.main) process.exitCode = runCli(process.argv.slice(2));
