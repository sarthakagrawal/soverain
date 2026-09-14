#!/usr/bin/env bun
/**
 * {<`fleet hygiene check` composes the repository's commit-time hygiene in a
 * fixed order while retaining a named result and a one-step rerun for every
 * component. Inspection is read-only; only stack-sprint mode may append its
 * selected reading ledger. ^contract ^hygiene ^invariant>}
 *
 * {<The stack-sprint harness invokes this shared spine once per registered
 * noun. The noun is selected by the ledger basename, which is already pinned
 * in each generated chain's arguments; command mode begins with `check` and
 * never writes a ledger. ^contract ^spine ^canonical-stdout>}
 */
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { findAdrNumberCollisions, type AdrNumberCollision } from "../../subagent/hooks/check-adr.ts";
import {
  evidenceLines,
  runSpine,
  sha256,
  summaryText,
  type SpineArgs,
  type SpineReport,
} from "../../research/stack-sprints/harness/evidence.ts";
import { inspectDocumentation } from "./docs.ts";
import { checkMaturity } from "./maturity.ts";
import { checkStreams } from "./streams.ts";
import { REPO_ROOT } from "./util.ts";

export const HYGIENE_STEP_NAMES = [
  "untracked-age",
  "streams",
  "adr-unique",
  "maturity",
  "docs",
  "worktrees",
] as const;

export type HygieneStepName = typeof HYGIENE_STEP_NAMES[number];

export interface HygieneFinding {
  readonly kind: string;
  readonly path: string;
  readonly detail: string;
  readonly ageMinutes?: number;
}

export interface HygieneMeasurement {
  readonly value: number;
  readonly unit: string;
  readonly summary: string;
  readonly findings: readonly HygieneFinding[];
  readonly fields?: Readonly<Record<string, string | number>>;
}

export interface AdrUniqueInspection {
  readonly collisions: readonly AdrNumberCollision[];
  readonly unindexed: readonly string[];
}

export interface HygieneStepResult extends HygieneMeasurement {
  readonly name: HygieneStepName;
  readonly status: "PASS" | "FAIL";
  readonly seconds: number;
  readonly exit: number;
  readonly command: string;
}

export interface HygieneRunOptions {
  readonly root?: string;
  readonly write?: (text: string) => void;
  readonly now?: () => number;
  readonly wallNow?: () => number;
  readonly executeStep?: (name: HygieneStepName) => HygieneMeasurement | Promise<HygieneMeasurement>;
}

interface ParsedArgs {
  readonly report: boolean;
  readonly json: boolean;
  readonly maxAgeMinutes: number;
  readonly step: HygieneStepName | null;
  readonly root: string | null;
}

interface WorktreeEntry {
  readonly path: string;
  readonly head: string;
  readonly branch: string | null;
  readonly detached: boolean;
}

const USAGE = "usage: fleet hygiene check [--max-age <minutes>] [--step <untracked-age|streams|adr-unique|maturity|docs|worktrees>] [--root <path>] [--report] [--json] [--help]\n";
const DEFAULT_MAX_AGE_MINUTES = 60;
const ADR_PATH = /^adr\/\d{4}-.+\.(?:rn|md)$/;

const SPRINT_DEFINITIONS: Readonly<Record<HygieneStepName, {
  readonly metric: string;
  readonly unit: string;
  readonly evidence: string;
}>> = Object.freeze({
  "untracked-age": { metric: "stale-untracked-paths", unit: "paths", evidence: "stale-untracked-paths-present" },
  streams: { metric: "missing-stream-rows", unit: "rows", evidence: "stream-defects-present" },
  "adr-unique": { metric: "adr-collisions-plus-unindexed", unit: "defects", evidence: "adr-unique-defects-present" },
  maturity: { metric: "maturity-defects", unit: "defects", evidence: "maturity-defects-present" },
  docs: { metric: "docs-defects", unit: "defects", evidence: "docs-defects-present" },
  worktrees: { metric: "orphaned-worktrees", unit: "worktrees", evidence: "orphaned-worktrees-present" },
});

function git(root: string, args: readonly string[], allowFailure = false): string {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (result.status === 0) return result.stdout;
  if (allowFailure) return "";
  throw new Error(`git ${args.join(" ")} failed: ${result.stderr.trim()}`);
}

function untrackedPaths(root: string): readonly string[] {
  return git(root, ["status", "--porcelain=v1", "-z", "--untracked-files=all"])
    .split("\0")
    .filter((record) => record.startsWith("?? "))
    .map((record) => record.slice(3))
    .sort((left, right) => left.localeCompare(right));
}

export function inspectUntrackedAge(root: string, maxAgeMinutes: number, nowMs: number = Date.now()): readonly HygieneFinding[] {
  const findings: HygieneFinding[] = [];
  const maxAgeMs = maxAgeMinutes * 60_000;
  for (const path of untrackedPaths(root)) {
    try {
      const ageMs = Math.max(0, nowMs - lstatSync(join(root, path)).mtimeMs);
      if (ageMs <= maxAgeMs) continue;
      const ageMinutes = Number((ageMs / 60_000).toFixed(3));
      findings.push({
        kind: "stale-untracked",
        path,
        detail: `${ageMinutes} minutes old; maximum ${maxAgeMinutes}`,
        ageMinutes,
      });
    } catch (error) {
      findings.push({
        kind: "unstatable-untracked",
        path,
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return findings;
}

function adrFiles(root: string): readonly string[] {
  return readdirSync(join(root, "adr"), { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `adr/${entry.name}`)
    .filter((path) => ADR_PATH.test(path))
    .sort((left, right) => left.localeCompare(right));
}

export function inspectAdrUnique(root: string): AdrUniqueInspection {
  const files = adrFiles(root);
  const index = readFileSync(join(root, "adr/INDEX.rn"), "utf8");
  const indexed = new Set(
    [...index.matchAll(/^file:\s+(adr\/\S+)\s*$/gm)].map((match) => match[1]!),
  );
  return {
    collisions: findAdrNumberCollisions(files),
    unindexed: files.filter((file) => !indexed.has(file)),
  };
}

function parseWorktrees(text: string): readonly WorktreeEntry[] {
  const entries: WorktreeEntry[] = [];
  for (const block of text.trim().split(/\n\n+/)) {
    if (block.trim() === "") continue;
    let path = "";
    let head = "";
    let branch: string | null = null;
    let detached = false;
    for (const line of block.split("\n")) {
      if (line.startsWith("worktree ")) path = line.slice("worktree ".length);
      else if (line.startsWith("HEAD ")) head = line.slice("HEAD ".length);
      else if (line.startsWith("branch ")) branch = line.slice("branch ".length);
      else if (line === "detached") detached = true;
    }
    if (path !== "" && head !== "") entries.push({ path, head, branch, detached });
  }
  return entries;
}

export function inspectWorktrees(root: string): readonly HygieneFinding[] {
  const entries = parseWorktrees(git(root, ["worktree", "list", "--porcelain"]));
  const branches = new Set(
    git(root, ["branch", "--list", "--format=%(refname)"])
      .trim()
      .split("\n")
      .filter(Boolean),
  );
  const findings: HygieneFinding[] = [];
  for (const entry of entries) {
    if (entry.branch !== null && !branches.has(entry.branch)) {
      findings.push({ kind: "missing-worktree-branch", path: entry.path, detail: entry.branch });
      continue;
    }
    if (!entry.detached) continue;
    const containingBranches = git(root, ["branch", "--list", "--contains", entry.head, "--format=%(refname)"], true).trim();
    const containingTags = git(root, ["tag", "--list", "--contains", entry.head], true).trim();
    if (containingBranches === "" && containingTags === "") {
      findings.push({
        kind: "unreachable-detached",
        path: entry.path,
        detail: `${entry.head} is reached by no local branch or tag`,
      });
    }
  }
  return findings.sort((left, right) => left.path.localeCompare(right.path) || left.kind.localeCompare(right.kind));
}

async function measureStep(
  name: HygieneStepName,
  root: string,
  maxAgeMinutes: number,
  wallNow: () => number,
): Promise<HygieneMeasurement> {
  if (name === "untracked-age") {
    const findings = inspectUntrackedAge(root, maxAgeMinutes, wallNow());
    return {
      value: findings.length,
      unit: "paths",
      summary: `${findings.length} untracked path${findings.length === 1 ? "" : "s"} older than ${maxAgeMinutes} minutes`,
      findings,
      fields: { "max-age-minutes": maxAgeMinutes, "stale-paths": findings.length },
    };
  }
  if (name === "streams") {
    const issues = checkStreams(root, "main", readFileSync(join(root, "dev_status.rn"), "utf8"));
    const findings = issues.map((issue) => ({
      kind: issue.kind,
      path: issue.branch,
      detail: `${issue.detail}${issue.line === undefined ? "" : ` at line ${issue.line}`}`,
    }));
    const missing = issues.filter((issue) => issue.kind === "missing-row").length;
    const unresolved = issues.length - missing;
    return {
      value: missing,
      unit: "rows",
      summary: `${missing} missing stream rows, ${unresolved} unresolved row tips`,
      findings,
      fields: { "missing-rows": missing, "unresolved-row-tips": unresolved },
    };
  }
  if (name === "adr-unique") {
    const inspection = inspectAdrUnique(root);
    const findings: HygieneFinding[] = [
      ...inspection.collisions.map((collision) => ({
        kind: "number-collision",
        path: collision.number,
        detail: collision.files.join(", "),
      })),
      ...inspection.unindexed.map((path) => ({ kind: "unindexed-adr", path, detail: "absent from adr/INDEX.rn" })),
    ];
    return {
      value: inspection.collisions.length + inspection.unindexed.length,
      unit: "defects",
      summary: `${inspection.collisions.length} collisions, ${inspection.unindexed.length} unindexed ADRs`,
      findings,
      fields: { collisions: inspection.collisions.length, unindexed: inspection.unindexed.length },
    };
  }
  if (name === "maturity") {
    const issues = checkMaturity(root);
    const findings = issues.map((issue) => ({ kind: issue.kind, path: issue.path, detail: issue.detail }));
    return {
      value: findings.length,
      unit: "defects",
      summary: `${findings.length} maturity defects`,
      findings,
      fields: { defects: findings.length },
    };
  }
  if (name === "docs") {
    const report = inspectDocumentation(root);
    const findings = report.findings.map((finding) => ({
      kind: finding.code,
      path: finding.path,
      detail: finding.evidence,
    }));
    return {
      value: findings.length,
      unit: "defects",
      summary: `${findings.length} documentation defects across ${report.projects} projects`,
      findings,
      fields: { defects: findings.length, projects: report.projects, readmes: report.readmes, edges: report.edges },
    };
  }
  const findings = inspectWorktrees(root);
  return {
    value: findings.length,
    unit: "worktrees",
    summary: `${findings.length} orphaned worktrees`,
    findings,
    fields: {
      orphaned: findings.length,
      "missing-branches": findings.filter((finding) => finding.kind === "missing-worktree-branch").length,
      "unreachable-detached": findings.filter((finding) => finding.kind === "unreachable-detached").length,
    },
  };
}

function rerunCommand(name: HygieneStepName, maxAgeMinutes: number): string {
  if (name === "streams") return "bun run fleet streams check";
  if (name === "maturity") return "bun run fleet maturity check";
  if (name === "docs") return "bun run fleet docs check";
  if (name === "untracked-age") return `bun run fleet hygiene check --step untracked-age --max-age ${maxAgeMinutes}`;
  return `bun run fleet hygiene check --step ${name}`;
}

function parseArgv(argv: readonly string[]): ParsedArgs | null {
  if (argv[0] !== "check") return null;
  let report = false;
  let json = false;
  let maxAgeMinutes = DEFAULT_MAX_AGE_MINUTES;
  let step: HygieneStepName | null = null;
  let root: string | null = null;
  for (let index = 1; index < argv.length; index += 1) {
    const arg = argv[index]!;
    if (arg === "--report") {
      report = true;
      continue;
    }
    if (arg === "--json") {
      json = true;
      continue;
    }
    if (arg === "--max-age") {
      const value = Number(argv[index + 1]);
      if (!Number.isFinite(value) || value < 0) return null;
      maxAgeMinutes = value;
      index += 1;
      continue;
    }
    if (arg === "--step") {
      const value = argv[index + 1];
      if (value === undefined || !HYGIENE_STEP_NAMES.includes(value as HygieneStepName)) return null;
      step = value as HygieneStepName;
      index += 1;
      continue;
    }
    if (arg === "--root") {
      const value = argv[index + 1];
      if (value === undefined) return null;
      root = value;
      index += 1;
      continue;
    }
    return null;
  }
  return { report, json, maxAgeMinutes, step, root };
}

function aggregateReport(steps: readonly HygieneStepResult[]): SpineReport {
  const failed = steps.filter((step) => step.exit !== 0);
  const fields: Record<string, string | number> = {};
  for (const step of steps) fields[`${step.name}-value`] = step.value;
  return {
    sprint: "hygiene",
    metric: "failing-steps",
    value: failed.length,
    unit: "steps",
    direction: "lower",
    fields,
    summary: { ...fields, failed: failed.length, passed: steps.length - failed.length, steps: steps.length },
    evidence: failed.length === 0 ? ["measured"] : ["measured", "hygiene-failures-present"],
    inputsDigest: sha256(steps.flatMap((step) => [step.name, step.value, JSON.stringify(step.findings)])),
  };
}

function renderStep(step: HygieneStepResult): string {
  const rerun = step.exit === 0 ? "" : `; rerun: ${step.command}`;
  let output = `${step.status} ${step.name} ${step.seconds.toFixed(2)}s — exit ${step.exit}; ${step.summary}${rerun}\n`;
  for (const finding of step.findings) output += `  ${finding.kind}\t${finding.path}\t${finding.detail}\n`;
  return output;
}

export async function run(argv: readonly string[], options: HygieneRunOptions = {}): Promise<number> {
  const output = options.write ?? ((text: string) => { process.stdout.write(text); });
  if (argv.includes("--help") || argv.includes("-h")) {
    output(USAGE);
    return 0;
  }
  const parsed = parseArgv(argv);
  if (parsed === null) {
    output(USAGE);
    return 2;
  }
  const root = resolve(parsed.root ?? options.root ?? REPO_ROOT);
  const now = options.now ?? (() => performance.now());
  const wallNow = options.wallNow ?? (() => Date.now());
  const execute = options.executeStep ?? ((name: HygieneStepName) => measureStep(name, root, parsed.maxAgeMinutes, wallNow));
  const names = parsed.step === null ? HYGIENE_STEP_NAMES : [parsed.step];
  const steps: HygieneStepResult[] = [];
  for (const name of names) {
    const start = now();
    let measurement: HygieneMeasurement;
    let exit = 0;
    try {
      measurement = await execute(name);
      exit = measurement.findings.length === 0 ? 0 : 1;
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      measurement = {
        value: 1,
        unit: "defects",
        summary: `uncheckable: ${detail}`,
        findings: [{ kind: "uncheckable", path: name, detail }],
      };
      exit = 2;
    }
    const seconds = Math.max(0, now() - start) / 1000;
    steps.push({
      ...measurement,
      name,
      status: exit === 0 ? "PASS" : "FAIL",
      seconds,
      exit,
      command: rerunCommand(name, parsed.maxAgeMinutes),
    });
  }

  const aggregate = aggregateReport(steps);
  const failed = steps.filter((step) => step.exit !== 0).length;
  if (parsed.json) {
    output(`${JSON.stringify({
      ok: failed === 0,
      report: parsed.report,
      root,
      "max-age-minutes": parsed.maxAgeMinutes,
      steps,
      evidence: aggregate.evidence,
      summary: aggregate.summary,
    }, null, 2)}\n`);
  } else {
    for (const step of steps) output(renderStep(step));
    output(evidenceLines(aggregate.evidence));
    output(summaryText(aggregate));
    output(`hygiene check: ${failed === 0 ? "PASS" : "FAIL"} — ${steps.length - failed} passed, ${failed} failed\n`);
  }
  return parsed.report ? 0 : failed === 0 ? 0 : 1;
}

function sprintName(args: SpineArgs): HygieneStepName {
  const selected = args.rest.ledger === undefined ? "untracked-age" : basename(args.rest.ledger, ".rn");
  if (!HYGIENE_STEP_NAMES.includes(selected as HygieneStepName)) {
    throw new Error(`ledger basename must select one of: ${HYGIENE_STEP_NAMES.join(", ")}`);
  }
  return selected as HygieneStepName;
}

export async function measureSprint(args: SpineArgs): Promise<SpineReport> {
  const name = sprintName(args);
  const maxAgeMinutes = args.rest["max-age"] === undefined ? DEFAULT_MAX_AGE_MINUTES : Number(args.rest["max-age"]);
  if (!Number.isFinite(maxAgeMinutes) || maxAgeMinutes < 0) throw new Error("--max-age must be a non-negative number");
  const measurement = await measureStep(name, args.root, maxAgeMinutes, () => Date.parse(args.now));
  const definition = SPRINT_DEFINITIONS[name];
  const evidence = measurement.findings.length === 0
    ? ["measured"]
    : ["measured", definition.evidence];
  const fields = { ...(measurement.fields ?? {}), findings: measurement.findings.length };
  return {
    sprint: name,
    metric: definition.metric,
    value: measurement.value,
    unit: definition.unit,
    direction: "lower",
    fields: {
      ...fields,
      ...Object.fromEntries(measurement.findings.slice(0, 10).map((finding, index) => [
        `finding-${index + 1}`,
        `${finding.kind}:${finding.path}:${finding.detail}`,
      ])),
    },
    summary: fields,
    evidence,
    inputsDigest: sha256([name, JSON.stringify(measurement.findings), JSON.stringify(measurement.fields ?? {})]),
  };
}

if (import.meta.main) {
  const argv = Bun.argv.slice(2);
  process.exit(argv[0] === "check" || argv.includes("--help") || argv.includes("-h")
    ? await run(argv)
    : await runSpine(argv, "research/stack-sprints/readings/untracked-age.rn", measureSprint));
}
