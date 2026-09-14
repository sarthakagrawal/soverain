import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { NOUN } from "./evidence.ts";
import { parseRecords, rnFilesUnder, type RenownRecord } from "./records.ts";

/**
 * {<The linter loads schema.rn's `record: field-spec` sequences and validates every record the
 * program writes against them. Nothing here is transcribed from the schema; if the schema
 * gains a field the linter enforces it on the next run. This is the 2026-09-08 13:26 gate
 * reviewer's highest-value idea, taken as the design. ^decision ^schema-is-the-source>}
 */
export interface FieldSpec {
  kind: string;
  field: string;
  values: string;
  required: boolean;
}

export interface LintIssue {
  file: string;
  line: number;
  kind: string;
  field: string;
  message: string;
}

export function loadFieldSpecs(schemaSource: string, file = "<schema>"): FieldSpec[] {
  return parseRecords(schemaSource, file)
    .filter((r) => r.kind === "field-spec" && r.fields.kind && r.fields.field && r.fields.values !== undefined)
    .map((r) => ({ kind: r.fields.kind!, field: r.fields.field!, values: r.fields.values!, required: (r.fields.required ?? "no") === "yes" }));
}

const KEBAB = /^[a-z][a-z0-9-]*$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

/** Kinds whose records may carry fields the schema does not name (spine-specific reading fields). */
const OPEN_KINDS = new Set(["reading"]);

export function checkValue(value: string, shape: string, root: string): string | null {
  switch (shape) {
    case "*":
      return null;
    case "noun":
      return NOUN.test(value) ? null : `${JSON.stringify(value)} is not a compound noun`;
    case "path":
      return existsSync(join(root, value)) ? null : `path ${value} does not exist`;
    case "int":
      return /^\d+$/.test(value) ? null : `expected a non-negative integer, got ${JSON.stringify(value)}`;
    case "num":
      return value.trim() !== "" && Number.isFinite(Number(value)) ? null : `expected a number, got ${JSON.stringify(value)}`;
    case "sha256":
      return /^[0-9a-f]{64}$/.test(value) ? null : "expected sixty-four hex characters";
    case "iso-time":
      return ISO.test(value) ? null : `expected an ISO UTC timestamp, got ${JSON.stringify(value)}`;
    default: {
      const allowed = shape.split("|").map((s) => s.trim());
      return allowed.includes(value) ? null : `${JSON.stringify(value)} not in {${allowed.join(" | ")}}`;
    }
  }
}

export function lintRecords(records: RenownRecord[], specs: FieldSpec[], root: string): LintIssue[] {
  const out: LintIssue[] = [];
  const byKind = new Map<string, FieldSpec[]>();
  for (const s of specs) byKind.set(s.kind, [...(byKind.get(s.kind) ?? []), s]);
  for (const r of records) {
    const kindSpecs = byKind.get(r.kind);
    if (kindSpecs === undefined) continue;
    for (const s of kindSpecs) {
      if (s.required && !(s.field in r.fields)) out.push({ file: r.file, line: r.line, kind: r.kind, field: s.field, message: "missing required field" });
    }
    for (const [field, value] of Object.entries(r.fields)) {
      const spec = kindSpecs.find((s) => s.field === field);
      if (spec === undefined) {
        if (OPEN_KINDS.has(r.kind)) {
          if (!KEBAB.test(field)) out.push({ file: r.file, line: r.line, kind: r.kind, field, message: "spine-specific field must be kebab-case" });
        } else {
          out.push({ file: r.file, line: r.line, kind: r.kind, field, message: "unknown field; append a field-spec to schema.rn" });
        }
        continue;
      }
      const problem = checkValue(value, spec.values, root);
      if (problem !== null) out.push({ file: r.file, line: r.line, kind: r.kind, field, message: problem });
    }
  }
  return out;
}

export const PROGRAM_TARGETS = ["registry.rn", "readings", "commissions", "results", "ratchet.rn", "findings.rn", "declined.rn"];

export function lintProgram(root: string, programDir = join(root, "research", "stack-sprints")): { issues: LintIssue[]; records: number; specs: number } {
  const specs = loadFieldSpecs(readFileSync(join(programDir, "schema.rn"), "utf8"), join(programDir, "schema.rn"));
  const records: RenownRecord[] = [];
  for (const target of PROGRAM_TARGETS) {
    const p = join(programDir, target);
    if (!existsSync(p)) continue;
    const files = target.endsWith(".rn") ? [p] : rnFilesUnder(p);
    for (const f of files) records.push(...parseRecords(readFileSync(f, "utf8"), f));
  }
  return { issues: lintRecords(records, specs, root), records: records.length, specs: specs.length };
}

if (import.meta.main) {
  const root = resolve(import.meta.dir, "..", "..", "..");
  const { issues, records, specs } = lintProgram(root);
  console.log(`${records} records against ${specs} field specs: ${issues.length} issue(s)`);
  for (const i of issues) console.log(`  ${i.file.slice(root.length + 1)}:${i.line} ${i.kind}.${i.field}: ${i.message}`);
  process.exit(issues.length > 0 ? 1 : 0);
}
