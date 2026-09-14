/**
 * {<`fleet streams` derives branch state from Git and treats `dev_status.rn`
 * only as the declared-status surface. Listing never rewrites that prose;
 * checking reports drift for its owner to resolve. ^contract ^invariant>}
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { REPO_ROOT, stableJson } from "./util.ts";

export interface StreamInfo {
  readonly branch: string;
  readonly tip: string;
  readonly ahead: number;
  readonly behind: number;
  readonly subject: string;
  readonly hasStatusRow: boolean;
}

export interface StreamRow {
  readonly branches: readonly string[];
  readonly tipText: string;
  readonly tipCandidates: readonly string[];
  readonly line: number;
}

export interface StreamIssue {
  readonly kind: "missing-row" | "unresolved-row-tip";
  readonly branch: string;
  readonly detail: string;
  readonly line?: number;
}

interface RunOptions {
  readonly root?: string;
  readonly statusPath?: string;
  readonly write?: (text: string) => void;
}

const USAGE = "usage: fleet streams [check] [--no-merged <ref> | --ref <ref>] [--json] [--help]\n";
const REF_ATOM = /^[A-Za-z0-9][A-Za-z0-9._/@+-]*$/;

function git(root: string, args: readonly string[], allowFailure = false): string | null {
  const result = spawnSync("git", [...args], { cwd: root, encoding: "utf8" });
  if (result.status === 0) return result.stdout.trim();
  if (allowFailure) return null;
  throw new Error(`git ${args.join(" ")} failed: ${result.stderr.trim()}`);
}

function backtickAtoms(text: string): string[] {
  return [...text.matchAll(/`([^`]+)`/g)]
    .map((match) => match[1]!)
    .filter((value) => REF_ATOM.test(value));
}

function tipCandidates(text: string): string[] {
  const values = new Set<string>();
  for (const match of text.matchAll(/\b[0-9a-f]{7,40}\b/g)) values.add(match[0]);
  for (const value of backtickAtoms(text)) values.add(value);
  if (/\btip\s*(?:=|is)\s*main\b/i.test(text) || /\bmain(?:'s)?\s+tip\b/i.test(text)) values.add("main");
  const trimmed = text.trim();
  if (REF_ATOM.test(trimmed)) values.add(trimmed);
  return [...values];
}

export function parseStreamRows(text: string): readonly StreamRow[] {
  const rows: StreamRow[] = [];
  let inTable = false;
  for (const [offset, line] of text.split("\n").entries()) {
    if (!inTable) {
      if (/^\|\s*stream\s*\|/i.test(line)) inTable = true;
      else continue;
    } else if (!line.startsWith("|")) {
      break;
    }
    const cells = line.match(/^\|\s*(.*?)\s*\|\s*(.*?)\s*\|/);
    if (cells === null) continue;
    const first = cells[1]!.trim();
    if (first === "stream" || /^-+$/.test(first)) continue;
    const quoted = backtickAtoms(first);
    const branches = quoted.length > 0 ? quoted : REF_ATOM.test(first) ? [first] : [];
    if (branches.length === 0) continue;
    const tipText = cells[2]!.trim();
    rows.push({ branches, tipText, tipCandidates: tipCandidates(tipText), line: offset + 1 });
  }
  return rows;
}

export function inspectStreams(root: string, ref: string, statusText: string): readonly StreamInfo[] {
  const rows = parseStreamRows(statusText);
  const output = git(root, ["branch", "--no-merged", ref, "--format=%(refname:short)%09%(objectname)%09%(subject)"]);
  if (output === null || output === "") return [];
  return output.split("\n").map((line) => {
    const [branch = "", tip = "", ...subjectParts] = line.split("\t");
    const counts = git(root, ["rev-list", "--left-right", "--count", `${ref}...${branch}`])?.split(/\s+/) ?? [];
    const behind = Number(counts[0] ?? Number.NaN);
    const ahead = Number(counts[1] ?? Number.NaN);
    if (!branch || !tip || !Number.isInteger(ahead) || !Number.isInteger(behind)) {
      throw new Error(`could not derive stream state for ${branch || line}`);
    }
    return {
      branch,
      tip,
      ahead,
      behind,
      subject: subjectParts.join("\t"),
      hasStatusRow: rows.some((row) => row.branches.includes(branch)),
    };
  }).sort((left, right) => left.branch.localeCompare(right.branch));
}

export function checkStreams(root: string, ref: string, statusText: string): readonly StreamIssue[] {
  const rows = parseStreamRows(statusText);
  const branchOutput = git(root, ["branch", "--no-merged", ref, "--format=%(refname:short)"]);
  const branches = branchOutput === null || branchOutput === "" ? [] : branchOutput.split("\n").sort((left, right) => left.localeCompare(right));
  const issues: StreamIssue[] = [];
  for (const branch of branches) {
    if (!rows.some((row) => row.branches.includes(branch))) issues.push({ kind: "missing-row", branch, detail: ref });
  }
  for (const row of rows) {
    for (const branch of row.branches) {
      const candidates = row.tipCandidates.length > 0 ? row.tipCandidates : [`refs/heads/${branch}`];
      if (!candidates.some((candidate) => git(root, ["rev-parse", "--verify", `${candidate}^{commit}`], true) !== null)) {
        issues.push({ kind: "unresolved-row-tip", branch, detail: row.tipText, line: row.line });
      }
    }
  }
  return issues;
}

function parseArgv(argv: readonly string[]): { action: "list" | "check"; ref: string; json: boolean } | null {
  let action: "list" | "check" = "list";
  let ref = "main";
  let json = false;
  let index = 0;
  if (argv[0] === "check" || argv[0] === "list") {
    action = argv[0];
    index = 1;
  }
  while (index < argv.length) {
    const arg = argv[index]!;
    if (arg === "--json") {
      json = true;
      index += 1;
      continue;
    }
    if (arg === "--ref" || arg === "--no-merged") {
      const value = argv[index + 1];
      if (value === undefined) return null;
      ref = value;
      index += 2;
      continue;
    }
    return null;
  }
  return { action, ref, json };
}

export async function run(argv: readonly string[], options: RunOptions = {}): Promise<number> {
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

  const root = options.root ?? REPO_ROOT;
  const statusPath = options.statusPath ?? join(root, "dev_status.rn");
  const statusText = readFileSync(statusPath, "utf8");
  if (parsed.action === "list") {
    const streams = inspectStreams(root, parsed.ref, statusText);
    if (parsed.json) output(stableJson({ ref: parsed.ref, streams }));
    else {
      output("branch\ttip\tahead\tbehind\tstatus-row\tlast subject\n");
      for (const stream of streams) {
        const subject = stream.subject.replace(/[\r\n\t]+/g, " ");
        output(`${stream.branch}\t${stream.tip.slice(0, 12)}\t${stream.ahead}\t${stream.behind}\t${stream.hasStatusRow ? "yes" : "no"}\t${subject}\n`);
      }
    }
    return 0;
  }

  const issues = checkStreams(root, parsed.ref, statusText);
  if (parsed.json) output(stableJson({ ref: parsed.ref, ok: issues.length === 0, issues }));
  else if (issues.length === 0) output(`streams check: PASS against ${parsed.ref}\n`);
  else {
    output(`streams check: FAIL against ${parsed.ref} (${issues.length} issue${issues.length === 1 ? "" : "s"})\n`);
    for (const issue of issues) output(`${issue.kind} ${issue.branch} ${issue.detail}${issue.line === undefined ? "" : ` (line ${issue.line})`}\n`);
  }
  return issues.length === 0 ? 0 : 1;
}
