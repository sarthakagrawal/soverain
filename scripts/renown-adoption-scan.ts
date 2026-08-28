#!/usr/bin/env bun
/**
 * Track M1 of plans/dogfooding-closure_20260828.rn — the ADR-0030 adoption
 * scanner. Emits `fleet/reports/dogfood/renown-adoption.json` (schema
 * `dogfood/renown-adoption@1`) plus a human `.rn` projection alongside it.
 *
 * {<Doc side: every tracked `.rn` file is classified by `{<` sequence count —
 * annotated (≥1 sequence per ~100 lines, or ≥3 total), thin (≥1), bare (0) —
 * and a file of ≥100 lines with zero sequences is flagged renown-in-name-only,
 * the §1 finding's own definition. Code side: every tracked non-test `.ts`,
 * `.rs`, and (Track M4) `.sh` file is scanned with the REAL host profiles
 * (`profileForPathExtended` → ts-js / rust / shell CodeProfile.scan), so only
 * prose the profile itself recognizes decides the class — for ts-js/rust that
 * means every string literal is opaque and never counts, while for shell a
 * single-quoted string or a quoted-delimiter heredoc body counts too (bash
 * disables all expansion in both, so their content is as static as a
 * comment's; a double-quoted string or a bare-delimiter heredoc stays
 * opaque, same as any other profile's strings). A file whose scan fails
 * loudly (RN102) falls back to a comment-span regex rather than being
 * dropped, and the fallback is counted honestly in the report. ^contract
 * ^invariant>}
 *
 * {<This scanner lives in `scripts/` because the protected-surface manifest
 * (fleet/config/protected-surface.manifest.json) protects only NAMED
 * `fleet/src/*.ts` files and does not cover `scripts/` at all — checked
 * before landing, per the plan's Track M free-path rule. ^decision ^why>}
 *
 * Pure core, IO shell: everything above `main` is a pure function of its
 * inputs; only `main` touches git and the filesystem.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { profileForPathExtended } from "../packages/renown-profiles-code/src/resolve.ts";
import type { CodeProfile } from "../packages/renown-profiles-code/src/resolve.ts";

// ─── Shapes ───────────────────────────────────────────────────────────────────

export type DocClassification = "annotated" | "thin" | "bare";
export type CodeClassification = "renown-commented" | "commented-plain" | "uncommented";

export interface DocResult {
  readonly path: string;
  readonly lines: number;
  readonly sequences: number;
  readonly classification: DocClassification;
  readonly inNameOnly: boolean;
}

export interface CodeResult {
  readonly path: string;
  readonly package: string;
  readonly sequences: number;
  readonly hasComments: boolean;
  readonly classification: CodeClassification;
  /** True when the host-profile scan failed and the comment-span regex decided instead. */
  readonly regexFallback: boolean;
}

export interface PackageRow {
  readonly package: string;
  readonly renownCommented: number;
  readonly commentedPlain: number;
  readonly uncommented: number;
}

export interface AdoptionReport {
  readonly generatedAt: string;
  readonly schemaVersion: "dogfood/renown-adoption@1";
  readonly docs: {
    readonly rnFiles: number;
    readonly annotated: number;
    readonly thin: number;
    readonly bare: number;
    readonly inNameOnly: readonly string[];
  };
  readonly code: {
    readonly perPackage: readonly PackageRow[];
    readonly totals: {
      readonly files: number;
      readonly renownCommented: number;
      readonly commentedPlain: number;
      readonly uncommented: number;
      readonly regexFallbacks: number;
    };
  };
}

// ─── Doc side ─────────────────────────────────────────────────────────────────

export function countRnSequences(source: string): number {
  let count = 0;
  for (let i = source.indexOf("{<"); i !== -1; i = source.indexOf("{<", i + 2)) count += 1;
  return count;
}

function lineCount(source: string): number {
  if (source.length === 0) return 0;
  let lines = 1;
  for (let i = 0; i < source.length; i++) if (source.charCodeAt(i) === 0x0a) lines += 1;
  if (source.endsWith("\n")) lines -= 1;
  return lines;
}

export function classifyDoc(path: string, source: string): DocResult {
  const lines = lineCount(source);
  const sequences = countRnSequences(source);
  // The M1 bar: annotated at ≥1 sequence per ~100 lines (floor 1) or ≥3 total.
  const floor = Math.max(1, Math.ceil(lines / 100));
  const classification: DocClassification = sequences === 0 ? "bare" : sequences >= 3 || sequences >= floor ? "annotated" : "thin";
  return { path, lines, sequences, classification, inNameOnly: lines >= 100 && sequences === 0 };
}

// ─── Code side ────────────────────────────────────────────────────────────────

/**
 * Fallback comment-span extraction for files the real profile refuses
 * (RN102): strings are skipped naively, `//…` and `/*…*​/` spans collected.
 * Warn-grade accuracy is acceptable here; the report counts every use.
 */
function fallbackCommentSpans(source: string): string[] {
  const spans: string[] = [];
  let i = 0;
  const n = source.length;
  while (i < n) {
    const ch = source[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      i += 1;
      while (i < n && source[i] !== quote) i += source[i] === "\\" ? 2 : 1;
      i += 1;
      continue;
    }
    if (ch === "/" && source[i + 1] === "/") {
      const end = source.indexOf("\n", i);
      spans.push(source.slice(i, end === -1 ? n : end));
      i = end === -1 ? n : end + 1;
      continue;
    }
    if (ch === "/" && source[i + 1] === "*") {
      const end = source.indexOf("*/", i + 2);
      spans.push(source.slice(i, end === -1 ? n : end + 2));
      i = end === -1 ? n : end + 2;
      continue;
    }
    i += 1;
  }
  return spans;
}

function isCodeProfile(profile: unknown): profile is CodeProfile {
  return profile !== null && typeof (profile as CodeProfile).scan === "function";
}

export function classifyCode(path: string, source: string): CodeResult {
  const pkg = packageOf(path);
  const profile = profileForPathExtended(path);
  let sequences = 0;
  let hasComments = false;
  let regexFallback = false;

  const scanned = isCodeProfile(profile) ? profile.scan(source, path as never) : null;
  if (scanned !== null && scanned.ok) {
    hasComments = scanned.blocks.length > 0;
    for (const block of scanned.blocks) {
      for (const line of block.lines) sequences += countRnSequences(line.contentText);
    }
  } else {
    regexFallback = true;
    const spans = fallbackCommentSpans(source);
    hasComments = spans.length > 0;
    for (const span of spans) sequences += countRnSequences(span);
  }

  const classification: CodeClassification =
    sequences > 0 ? "renown-commented" : hasComments ? "commented-plain" : "uncommented";
  return { path, package: pkg, sequences, hasComments, classification, regexFallback };
}

export function packageOf(path: string): string {
  const parts = path.split("/");
  if ((parts[0] === "packages" || parts[0] === "products") && parts.length > 1) return `${parts[0]}/${parts[1]}`;
  return parts[0] ?? path;
}

const TEST_PATH = /(^|\/)(test|tests|__tests__)\//;

export function shouldScanCode(path: string): boolean {
  if (path.includes("node_modules/") || path.startsWith(".worktrees/") || path.includes("/.worktrees/")) return false;
  if (TEST_PATH.test(path)) return false;
  if (path.endsWith(".test.ts") || path.endsWith(".spec.ts") || path.endsWith(".d.ts")) return false;
  // Track M4 (plans/dogfooding-closure_20260828.rn, M1 fix a): the
  // denominator gains non-test .sh files, scanned via the shell profile
  // registered in resolve.ts — ADR-0030 already named .sh in scope.
  return path.endsWith(".ts") || path.endsWith(".rs") || path.endsWith(".sh");
}

// ─── Aggregation ──────────────────────────────────────────────────────────────

export function aggregate(docs: readonly DocResult[], code: readonly CodeResult[], generatedAt: string): AdoptionReport {
  const byPackage = new Map<string, { renownCommented: number; commentedPlain: number; uncommented: number }>();
  for (const result of code) {
    const row = byPackage.get(result.package) ?? { renownCommented: 0, commentedPlain: 0, uncommented: 0 };
    if (result.classification === "renown-commented") row.renownCommented += 1;
    else if (result.classification === "commented-plain") row.commentedPlain += 1;
    else row.uncommented += 1;
    byPackage.set(result.package, row);
  }
  const perPackage: PackageRow[] = [...byPackage.entries()]
    .map(([pkg, row]) => ({ package: pkg, ...row }))
    .sort((a, b) => a.package.localeCompare(b.package));

  return {
    generatedAt,
    schemaVersion: "dogfood/renown-adoption@1",
    docs: {
      rnFiles: docs.length,
      annotated: docs.filter((d) => d.classification === "annotated").length,
      thin: docs.filter((d) => d.classification === "thin").length,
      bare: docs.filter((d) => d.classification === "bare").length,
      inNameOnly: docs.filter((d) => d.inNameOnly).map((d) => d.path),
    },
    code: {
      perPackage,
      totals: {
        files: code.length,
        renownCommented: code.filter((c) => c.classification === "renown-commented").length,
        commentedPlain: code.filter((c) => c.classification === "commented-plain").length,
        uncommented: code.filter((c) => c.classification === "uncommented").length,
        regexFallbacks: code.filter((c) => c.regexFallback).length,
      },
    },
  };
}

// ─── The .rn projection ───────────────────────────────────────────────────────

export function renderRnProjection(report: AdoptionReport): string {
  const { docs, code } = report;
  const docDenominator = docs.rnFiles === 0 ? 1 : docs.rnFiles;
  const codeDenominator = code.totals.files === 0 ? 1 : code.totals.files;
  const docPct = Math.round((docs.annotated / docDenominator) * 100);
  const codePct = Math.round((code.totals.renownCommented / codeDenominator) * 100);
  const worstInNameOnly = docs.inNameOnly.slice(0, 10);

  const lines: string[] = [];
  lines.push("# Renown adoption — ADR-0030 measured");
  lines.push("");
  lines.push(`Generated ${report.generatedAt} by \`bun run scan:renown-adoption\`. Machine`);
  lines.push("twin: `fleet/reports/dogfood/renown-adoption.json` (`dogfood/renown-adoption@1`).");
  lines.push("");
  lines.push("{<Definition, pinned: sequence = counted occurrence of `{<` — a literal");
  lines.push("substring count, not a grammar-validated parse (Track M1 fix b, plans/");
  lines.push("dogfooding-closure_20260828.rn). An unclosed opener, or one sitting inside a");
  lines.push("string/heredoc payload the shell profile also treats as prose, still counts;");
  lines.push("this is deliberate honesty over precision, the scanner's own definition, not");
  lines.push("a claim every count names a well-formed sequence. ^definition ^measurement>}");
  lines.push("");
  lines.push("{<Deviation, owed: this scanner deep-imports");
  lines.push("`packages/renown-profiles-code/src/resolve.ts` directly instead of the");
  lines.push("package barrel (`src/index.ts`) — `rustProfile` and `shellProfile` already");
  lines.push("dispatch correctly through `profileForPathExtended`/`codeProfileByName`, but");
  lines.push("neither is re-exported from the protected barrel yet (Track M3/M4 fix c,");
  lines.push("plans/dogfooding-closure_20260828.rn §3). Retiring this deep import is an");
  lines.push("owed export ceremony, tracked here until it lands. ^deviation ^owed>}");
  lines.push("");
  lines.push(`{<Docs: ${docs.annotated}/${docs.rnFiles} tracked .rn files are annotated (${docPct}%),`);
  lines.push(`${docs.thin} thin, ${docs.bare} bare; ${docs.inNameOnly.length} are renown-in-name-only`);
  lines.push("(≥100 lines, zero sequences). ^measurement ^docs-adoption>}");
  lines.push("");
  lines.push(`{<Code: ${code.totals.renownCommented}/${code.totals.files} tracked non-test .ts/.rs/.sh files`);
  lines.push(`carry at least one renown sequence in comments (${codePct}%); ${code.totals.commentedPlain} are`);
  lines.push(`commented in plain prose, ${code.totals.uncommented} have no comments at all,`);
  lines.push(`${code.totals.regexFallbacks} needed the regex fallback instead of a host-profile scan.`);
  lines.push("^measurement ^code-adoption>}");
  lines.push("");
  lines.push("## Renown-in-name-only (worst offenders, first 10)");
  lines.push("");
  if (worstInNameOnly.length === 0) lines.push("- none");
  for (const path of worstInNameOnly) lines.push(`- \`${path}\``);
  lines.push("");
  lines.push("## Per-package code adoption");
  lines.push("");
  lines.push("| Package | renown-commented | commented-plain | uncommented |");
  lines.push("|---|---:|---:|---:|");
  for (const row of code.perPackage) {
    lines.push(`| ${row.package} | ${row.renownCommented} | ${row.commentedPlain} | ${row.uncommented} |`);
  }
  lines.push("");
  return lines.join("\n");
}

// ─── IO shell ─────────────────────────────────────────────────────────────────

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

function gitLsFiles(pattern: string): string[] {
  const out = execFileSync("git", ["ls-files", pattern], { cwd: REPO_ROOT, encoding: "utf8" });
  return out.split("\n").filter((line) => line.length > 0);
}

function main(): void {
  const docs: DocResult[] = gitLsFiles("*.rn")
    .filter((path) => !path.includes("node_modules/") && !path.startsWith(".worktrees/"))
    .map((path) => classifyDoc(path, readFileSync(join(REPO_ROOT, path), "utf8")));

  const code: CodeResult[] = [...gitLsFiles("*.ts"), ...gitLsFiles("*.rs"), ...gitLsFiles("*.sh")]
    .filter(shouldScanCode)
    .map((path) => classifyCode(path, readFileSync(join(REPO_ROOT, path), "utf8")));

  const report = aggregate(docs, code, new Date().toISOString());

  const outDir = join(REPO_ROOT, "fleet", "reports", "dogfood");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "renown-adoption.json"), `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(join(outDir, "renown-adoption.rn"), renderRnProjection(report));

  process.stdout.write(
    `renown-adoption: ${report.docs.annotated}/${report.docs.rnFiles} docs annotated ` +
      `(${report.docs.inNameOnly.length} in-name-only); ` +
      `${report.code.totals.renownCommented}/${report.code.totals.files} code files renown-commented, ` +
      `${report.code.totals.commentedPlain} commented-plain, ${report.code.totals.uncommented} uncommented\n`,
  );
}

if (import.meta.main) main();
