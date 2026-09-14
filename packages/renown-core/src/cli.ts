#!/usr/bin/env bun
/**
 * `@soverain/renown-core` — the M1 dev CLI (bin `renown`).
 *
 * Contract: specs/contracts/m1-interfaces.rn §1.7 — two verbs,
 *
 *   renown check <file> [--profile <name>] [--json]
 *   renown strip <file> [--profile <name>] [--json]
 *
 * `node:util.parseArgs` + `node:fs` only. Exit codes: `0` ok · `1` diagnostics
 * reported · `2` usage/IO error. With `--json` a single line goes to stdout:
 * check → `{"ok":boolean,"diagnostics":RenownDiagnostic[]}`; strip ok →
 * `{"ok":true,"output":string}`, else `{"ok":false,"diagnostics":[…]}`.
 * Without `--json`, `strip` writes the raw compiled bytes to stdout, which is
 * what makes the M1 demo line work:
 *
 *   renown strip f.rn | diff - f.md
 *
 * `check` = partition + parse + `validateGraph` (the partition is the parser's
 * first pass, §1.3/§9.1, so `parseDocument` performs it and propagates RN102).
 * A path whose extension has no host profile and no `--profile` override is
 * RN101 with a `null` span (H10, §4.1) — a reported diagnostic, not a usage
 * error, so it exits 1.
 *
 * This module is the only impure module in the package (fs, stdout/stderr,
 * `process.exitCode`) and is deliberately NOT re-exported from `index.ts`
 * (§1.7).
 */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { validateGraph } from "./graph.js";
import { parseDocument } from "./parse.js";
import { stripDocument } from "./strip.js";
import { markdownProfile, textProfile, profileForPath, type HostProfile } from "./tokens.js";
import { BASE_FAMILY_ALGORITHM } from "./family.js";
import { RENOWN_SUPPORTED_GRAMMAR_VERSIONS } from "./version.js";
import type { DocumentId, RenownDiagnostic } from "./types.js";

// ─── Exit codes (§1.7) ───────────────────────────────────────────────────────

const EXIT_OK = 0;
const EXIT_DIAGNOSTICS = 1;
const EXIT_USAGE = 2;

const USAGE = [
  "usage:",
  "  renown capabilities [--json]",
  "  renown check <file> [--profile <markdown|text>] [--json]",
  "  renown strip <file> [--profile <markdown|text>] [--json]",
].join("\n");

/** The M1 profile registry (§1.2); `HostProfileName` is its key set. */
const PROFILES: { readonly markdown: HostProfile; readonly text: HostProfile } = {
  markdown: markdownProfile,
  text: textProfile,
};

function isProfileName(name: string): name is keyof typeof PROFILES {
  return name === "markdown" || name === "text";
}

// ─── Reporting ───────────────────────────────────────────────────────────────

function fail(message: string): number {
  process.stderr.write(`renown: ${message}\n${USAGE}\n`);
  return EXIT_USAGE;
}

/** One human line per diagnostic; `null` spans (RN101) print without a line. */
function renderDiagnostic(file: string, diagnostic: RenownDiagnostic): string {
  const where = diagnostic.span === null ? file : `${file}:${diagnostic.span.startLine}`;
  return `${where}: ${diagnostic.severity} ${diagnostic.code}: ${diagnostic.message}\n`;
}

function reportDiagnostics(file: string, diagnostics: readonly RenownDiagnostic[]): void {
  for (const diagnostic of diagnostics) process.stderr.write(renderDiagnostic(file, diagnostic));
}

function emitJsonLine(payload: unknown): void {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

// ─── Input resolution ────────────────────────────────────────────────────────

/** RN101: no profile for the path/extension and none supplied (H10, §4.1). */
function unknownProfileDiagnostic(file: string): RenownDiagnostic {
  return {
    code: "RN101",
    severity: "error",
    message: `no host profile for '${file}'; pass --profile <markdown|text>`,
    span: null,
  };
}

type Resolution =
  | { readonly ok: true; readonly source: string; readonly profile: HostProfile }
  | { readonly ok: false; readonly diagnostics: readonly RenownDiagnostic[] };

/**
 * Read the file, then pick the profile. The order matters: an unreadable path
 * (missing file, directory) is an IO error the caller turns into exit 2, and
 * that verdict must not be pre-empted by the extension dispatch — a directory
 * has no extension either.
 */
function resolve(file: string, requested: string | undefined): Resolution {
  const source = readFileSync(file, "utf8");
  const profile = requested === undefined ? profileForPath(file) : PROFILES[requested as keyof typeof PROFILES];
  if (profile === null) return { ok: false, diagnostics: [unknownProfileDiagnostic(file)] };
  return { ok: true, source, profile };
}

// ─── Verbs ───────────────────────────────────────────────────────────────────

function runCheck(file: string, resolution: Resolution, json: boolean): number {
  if (!resolution.ok) {
    if (json) emitJsonLine({ ok: false, diagnostics: resolution.diagnostics });
    else reportDiagnostics(file, resolution.diagnostics);
    return EXIT_DIAGNOSTICS;
  }

  const documentId = file as DocumentId;
  const outcome = parseDocument(resolution.source, { documentId, profile: resolution.profile });
  if (!outcome.ok) {
    if (json) emitJsonLine({ ok: false, diagnostics: outcome.diagnostics });
    else reportDiagnostics(file, outcome.diagnostics);
    return EXIT_DIAGNOSTICS;
  }

  // `check` = partition + parse + validateGraph (§1.7). An accepted parse
  // always yields a valid graph (§1.3, a conformance property), so a violation
  // here is an internal breach rather than an authoring error: it has no
  // RN-class code (§4.1 has none for GI1–GI10), so it is reported in full on
  // stderr and only its verdict reaches the pinned `--json` shape.
  const violations = validateGraph(outcome.graph);
  for (const violation of violations) {
    process.stderr.write(`${file}: error ${violation.invariant}: ${violation.message}\n`);
  }

  const ok = violations.length === 0;
  reportDiagnostics(file, outcome.warnings ?? []);
  if (json) emitJsonLine({ ok, diagnostics: outcome.lints });
  else reportDiagnostics(file, outcome.lints);
  return ok ? EXIT_OK : EXIT_DIAGNOSTICS;
}

function runStrip(file: string, resolution: Resolution, json: boolean): number {
  if (!resolution.ok) {
    if (json) emitJsonLine({ ok: false, diagnostics: resolution.diagnostics });
    else reportDiagnostics(file, resolution.diagnostics);
    return EXIT_DIAGNOSTICS;
  }

  const documentId = file as DocumentId;
  const outcome = stripDocument(resolution.source, { documentId, profile: resolution.profile });
  if (!outcome.ok) {
    if (json) emitJsonLine({ ok: false, diagnostics: outcome.diagnostics });
    else reportDiagnostics(file, outcome.diagnostics);
    return EXIT_DIAGNOSTICS;
  }

  // Lints are `check`'s business: the pinned strip shape carries `output` and
  // nothing else (§1.7), and the raw path has to stay pipe-clean for
  // `renown strip f.rn | diff - f.md`.
  if (json) emitJsonLine({ ok: true, output: outcome.output });
  else process.stdout.write(outcome.output);
  return EXIT_OK;
}

// ─── Entry point ─────────────────────────────────────────────────────────────

function main(argv: readonly string[]): number {
  let values: { readonly profile?: string | undefined; readonly json?: boolean | undefined };
  let positionals: readonly string[];
  try {
    const parsed = parseArgs({
      args: [...argv],
      options: {
        profile: { type: "string" },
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

  const [verb, file, ...extra] = positionals;
  if (verb === undefined) return fail("missing verb");
  if (verb === "capabilities") {
    if (file !== undefined) return fail(`unexpected operand '${file}'`);
    const capabilities = {
      schema: "renown-capabilities/1",
      grammarVersions: RENOWN_SUPPORTED_GRAMMAR_VERSIONS,
      familyAlgorithm: BASE_FAMILY_ALGORITHM,
      familyQuery: false,
    };
    if (values.json === true) emitJsonLine({ ok: true, ...capabilities });
    else process.stdout.write(`${JSON.stringify(capabilities, null, 2)}\n`);
    return EXIT_OK;
  }
  if (verb !== "check" && verb !== "strip") return fail(`unknown verb '${verb}'`);
  if (file === undefined) return fail(`${verb} needs a <file> operand`);
  if (extra.length > 0) return fail(`unexpected operand '${extra[0]}'`);

  const requested = values.profile;
  if (requested !== undefined && !isProfileName(requested)) {
    return fail(`unknown profile '${requested}' (expected markdown or text)`);
  }

  let resolution: Resolution;
  try {
    resolution = resolve(file, requested);
  } catch (error) {
    process.stderr.write(`renown: ${error instanceof Error ? error.message : `cannot read '${file}'`}\n`);
    return EXIT_USAGE;
  }

  const json = values.json === true;
  return verb === "check" ? runCheck(file, resolution, json) : runStrip(file, resolution, json);
}

process.exitCode = main(process.argv.slice(2));
