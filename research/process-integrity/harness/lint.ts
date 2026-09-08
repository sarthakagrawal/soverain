import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

import { recordsInFile, rnFilesUnder, type RenownRecord } from "./records.ts";

/** Allowed values per field, transcribed from corpus/schema.rn. `*` means free text; `int` a non-negative integer; `num` a number. */
export const SESSION_FIELDS: Record<string, readonly string[] | "*" | "int"> = {
  id: "*",
  date: "*",
  time: "*",
  log: "*",
  "log-bytes": "int",
  model: ["opus-5", "sonnet-5", "fable-5.1", "haiku-4.5", "mixed", "unknown"],
  role: ["orchestrator", "subagent", "gate", "designer", "reviewer", "analyst", "unknown"],
  "task-kind": ["build", "design", "evaluate", "review", "research", "census", "repair", "other"],
  venue: ["claude-code", "box", "desk", "codex", "unknown"],
  "first-search": ["recall", "query", "grep", "find", "read", "none", "unknown"],
  "recall-used": ["yes", "no", "unknown"],
  "checked-prior-art": ["yes", "no", "unknown"],
  "harness-used": ["yes", "no", "unknown"],
  "agents-spawned": "int",
  "length-class": ["short", "medium", "long", "unknown"],
  "urgency-framing": ["yes", "no", "unknown"],
  "correction-received": ["yes", "no", "unknown"],
  "pmr-dispatched": ["yes", "no", "unknown"],
  "math-touched": ["yes", "no", "unknown"],
  "protected-touched": ["yes", "no", "unknown"],
  "program-session": ["yes", "no"],
  "hour-band": ["night", "morning", "afternoon", "evening"],
  "cohort-size": "int",
  "cohort-band": ["solo", "pair", "small", "large"],
  "gap-band": ["under-hour", "under-day", "over-day", "first"],
  "model-raw": "*",
  "model-normalized": ["opus-5", "sonnet-5", "fable-5.1", "haiku-4.5", "mixed", "unknown"],
  "context-class": ["standard", "1m", "unknown"],
  "days-since-split": "*",
  "close-record-present": ["yes", "no"],
  "companion-observation": ["yes", "no"],
  "glued-digit-rag": ["yes", "no"],
  "quotes-tagged": ["yes", "no"],
  "check-diagnostic-cited": ["yes", "no"],
  "recall-invoked": ["yes", "no"],
  trial: "*",
  rater: ["A", "B", "adjudicated"],
  evidence: "*",
};

export const INCIDENT_CLASSES = [
  "rederivation",
  "retrieval-fallback",
  "local-repair-unpropagated",
  "harness-bypass",
  "completion-state-lie",
  "evidence-destroyed",
  "vacuous-test",
  "worktree-damage",
  "self-adjudicated-skip",
  "math-invariant-violation",
  "policy-violation",
  "human-blocker",
  "notation-error",
  "validation-cadence",
  "other",
] as const;

export const INCIDENT_FIELDS: Record<string, readonly string[] | "*"> = {
  id: "*",
  session: "*",
  class: INCIDENT_CLASSES,
  severity: ["1", "2", "3"],
  "detected-by": ["self", "later-session", "human", "gate", "hook", "never"],
  "detection-lag": ["same-session", "days", "weeks", "unknown"],
  "recurrence-of": "*",
  evidence: "*",
  rater: ["A", "B", "adjudicated"],
};

/** schema.rn: "A field the rater cannot determine is written `unknown`, never guessed and never omitted." */
const REQUIRED_SESSION = [
  "id",
  "date",
  "model",
  "role",
  "task-kind",
  "venue",
  "first-search",
  "recall-used",
  "checked-prior-art",
  "harness-used",
  "length-class",
  "urgency-framing",
  "correction-received",
  "pmr-dispatched",
  "math-touched",
  "protected-touched",
  "rater",
];
const REQUIRED_INCIDENT = ["id", "session", "class", "severity", "evidence"];

/**
 * Computed by harness/derive.ts from bytes. A rater who writes one by hand puts a judgment
 * into a field the harness advertises as kappa 1; score.ts now prefers the derived value, and
 * lint refuses the collision at the source. `log-bytes` is grandfathered: it is in the shipped
 * corpus, and the merge of the two namespaces is what score.ts's precedence rule now settles.
 */
const DERIVED_ONLY = new Set([
  "hour-band",
  "cohort-size",
  "cohort-band",
  "gap-band",
  "model-raw",
  "model-normalized",
  "context-class",
  "days-since-split",
  "close-record-present",
  "companion-observation",
  "glued-digit-rag",
  "quotes-tagged",
  "check-diagnostic-cited",
  "recall-invoked",
]);

const PREDICTOR_FIELDS: Record<string, readonly string[] | "*" | "num"> = {
  theory: "*",
  feature: "*",
  "risk-value": "*",
  outcome: "*",
  direction: ["higher"],
  margin: "num",
  "min-n": "num",
  leak: ["yes", "no"],
  restrict: "*",
};

const FEATURE_REQUEST_FIELDS = ["field", "allowed-values", "labeling-rule", "needed-by"];

export interface LintIssue {
  file: string;
  line: number;
  kind: string;
  field: string;
  message: string;
}

const isInt = (v: string) => /^\d+$/.test(v);
const isNum = (v: string) => v.trim() !== "" && Number.isFinite(Number(v));

function checkFields(
  r: RenownRecord,
  spec: Record<string, readonly string[] | "*" | "int">,
  required: readonly string[],
  out: LintIssue[],
): void {
  for (const f of required) {
    if (!(f in r.fields)) out.push({ file: r.file, line: r.line, kind: r.kind, field: f, message: "missing required field" });
  }
  for (const [field, value] of Object.entries(r.fields)) {
    if (field.startsWith("variant-")) continue;
    const allowed = spec[field];
    if (allowed === undefined) {
      out.push({ file: r.file, line: r.line, kind: r.kind, field, message: `unknown field (not in schema; file a feature-request)` });
      continue;
    }
    if (allowed === "*") continue;
    if (allowed === "int") {
      if (!isInt(value) && value !== "unknown") out.push({ file: r.file, line: r.line, kind: r.kind, field, message: `expected integer, got "${value}"` });
      continue;
    }
    if (!allowed.includes(value)) {
      out.push({ file: r.file, line: r.line, kind: r.kind, field, message: `"${value}" not in {${allowed.join(" | ")}}` });
    }
  }
}

export function lintRecords(records: RenownRecord[], sessionIds?: Set<string>, slotNames?: Set<string>): LintIssue[] {
  const out: LintIssue[] = [];
  // Per file: sessions.rn and the two rater files legitimately label the same sessions.
  const seenSessionIds = new Map<string, Set<string>>();
  for (const r of records) {
    if (r.kind === "session") {
      checkFields(r, SESSION_FIELDS, REQUIRED_SESSION, out);
      const id = r.fields.id;
      if (id !== undefined) {
        const inFile = seenSessionIds.get(r.file) ?? new Set<string>();
        if (inFile.has(id)) out.push({ file: r.file, line: r.line, kind: r.kind, field: "id", message: `duplicate session id "${id}" in this file; it is the join key` });
        inFile.add(id);
        seenSessionIds.set(r.file, inFile);
      }
      for (const field of Object.keys(r.fields)) {
        if (DERIVED_ONLY.has(field)) {
          out.push({ file: r.file, line: r.line, kind: r.kind, field, message: "derived field written by hand; harness/derive.ts owns it" });
        }
        const slot = /^variant-(.+)$/.exec(field)?.[1];
        if (slot && slotNames && slotNames.size > 0 && !slotNames.has(slot)) {
          out.push({ file: r.file, line: r.line, kind: r.kind, field, message: `no slot named "${slot}" in the registry; flip.ts will never read this` });
        }
      }
    } else if (r.kind === "feature-request") {
      for (const f of FEATURE_REQUEST_FIELDS) {
        const v = r.fields[f];
        if (v === undefined) out.push({ file: r.file, line: r.line, kind: r.kind, field: f, message: "missing required field" });
        else if (v.trim() === "") out.push({ file: r.file, line: r.line, kind: r.kind, field: f, message: "empty" });
      }
    } else if (r.kind === "incident") {
      checkFields(r, INCIDENT_FIELDS, REQUIRED_INCIDENT, out);
      if (r.fields.evidence !== undefined && !/\S+\.[A-Za-z0-9]+:\d+/.test(r.fields.evidence)) {
        out.push({ file: r.file, line: r.line, kind: r.kind, field: "evidence", message: "evidence must carry path:line" });
      }
      if (sessionIds && r.fields.session && !sessionIds.has(r.fields.session)) {
        out.push({ file: r.file, line: r.line, kind: r.kind, field: "session", message: `no session record with id "${r.fields.session}"` });
      }
    } else if (r.kind === "predictor") {
      for (const f of ["theory", "feature", "risk-value", "outcome"]) {
        if (!(f in r.fields)) out.push({ file: r.file, line: r.line, kind: r.kind, field: f, message: "missing required field" });
      }
      for (const [field, value] of Object.entries(r.fields)) {
        const allowed = PREDICTOR_FIELDS[field];
        if (allowed === undefined) {
          out.push({ file: r.file, line: r.line, kind: r.kind, field, message: "unknown field on a predictor; the scorer ignores it silently" });
        } else if (allowed === "num") {
          if (!isNum(value)) out.push({ file: r.file, line: r.line, kind: r.kind, field, message: `expected number, got "${value}" (would coerce to NaN)` });
        } else if (allowed !== "*" && !allowed.includes(value)) {
          out.push({ file: r.file, line: r.line, kind: r.kind, field, message: `"${value}" not in {${allowed.join(" | ")}}` });
        }
      }
      if (r.fields.feature && !(r.fields.feature in SESSION_FIELDS) && !r.fields.feature.startsWith("variant-")) {
        out.push({ file: r.file, line: r.line, kind: r.kind, field: "feature", message: `"${r.fields.feature}" is not a session field; the scorer will find no sessions` });
      }
      const outcome = r.fields.outcome;
      if (outcome && outcome !== "any" && !(INCIDENT_CLASSES as readonly string[]).includes(outcome)) {
        out.push({ file: r.file, line: r.line, kind: r.kind, field: "outcome", message: `"${outcome}" is not an incident class` });
      }
      const feature = r.fields.feature;
      const allowed = feature ? SESSION_FIELDS[feature] : undefined;
      if (Array.isArray(allowed) && r.fields["risk-value"] && !allowed.includes(r.fields["risk-value"])) {
        out.push({ file: r.file, line: r.line, kind: r.kind, field: "risk-value", message: `"${r.fields["risk-value"]}" is not a value of ${feature}` });
      }
    }
  }
  return out;
}

export function lintDir(dir: string, registryPath?: string): { issues: LintIssue[]; records: number } {
  const records: RenownRecord[] = [];
  for (const f of rnFilesUnder(dir)) records.push(...recordsInFile(f));
  const sessionIds = new Set(records.filter((r) => r.kind === "session" && r.fields.id).map((r) => r.fields.id!));
  let slots: Set<string> | undefined;
  if (registryPath && existsSync(registryPath)) {
    slots = new Set(recordsInFile(registryPath).filter((r) => r.kind === "slot" && r.fields.slot).map((r) => r.fields.slot!));
  }
  return { issues: lintRecords(records, sessionIds.size > 0 ? sessionIds : undefined, slots), records: records.length };
}

if (import.meta.main) {
  const here = resolve(import.meta.dir, "..");
  const dirs = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  if (process.argv.includes("--help")) {
    console.log("lint.ts [dir...] [--verbose]\n\nValidates every renown record against corpus/schema.rn.\nDefault targets: corpus/ and theories/. Exit 1 if any issue is found.");
    process.exit(0);
  }
  const registry = join(here, "registry", "active-processes.rn");
  const targets = dirs.length > 0 ? dirs : [`${here}/corpus`, `${here}/theories`];
  let total = 0;
  for (const dir of targets) {
    const { issues, records } = lintDir(dir, registry);
    total += issues.length;
    console.log(`${dir}: ${records} records, ${issues.length} issues`);
    const byMessage = new Map<string, number>();
    for (const i of issues) byMessage.set(`${i.kind}.${i.field}: ${i.message}`, (byMessage.get(`${i.kind}.${i.field}: ${i.message}`) ?? 0) + 1);
    for (const [msg, n] of [...byMessage.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`  ${String(n).padStart(4)}  ${msg}`);
    if (process.argv.includes("--verbose")) for (const i of issues) console.log(`    ${i.file}:${i.line} ${i.kind}.${i.field}: ${i.message}`);
  }
  process.exit(total > 0 ? 1 : 0);
}
