import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

// {<X15 registers a one-sided alternative at dialectic/experiments/X15-gate-approves-by-round.rn:11; its lower tail is the sole deciding statistic. ^contract ^registered-test>}

export type GateRateVerdict = "approve" | "return";
export type GateRateDecision = "FALSIFIED" | "SURVIVES" | "UNDERPOWERED";

export interface GitCommandResult {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export type GitRunner = (repo: string, args: readonly string[]) => GitCommandResult;

export interface GateRateOptions {
  readonly repo?: string;
  readonly runner?: GitRunner;
  readonly excludeExperiment?: string;
}

export interface GateRateRef {
  readonly name: string;
  readonly tip: string;
}

export interface GateRateRow {
  readonly id: string;
  readonly experiment: string | null;
  readonly round: number;
  readonly verdict: GateRateVerdict;
  readonly note: string | null;
  readonly path: string;
  readonly blob: string;
  readonly refs: readonly GateRateRef[];
}

export type GateRateFindingKind = "missing-verdict" | "invalid-verdict" | "invalid-round";

export interface GateRateFinding {
  readonly id: string;
  readonly experiment: string | null;
  readonly round: number | null;
  readonly path: string;
  readonly blob: string;
  readonly refs: readonly GateRateRef[];
  readonly kind: GateRateFindingKind;
  readonly message: string;
}

export type GateRateIgnoredReason = "non-review-record" | "causal-self-measurement";

export interface GateRateIgnored {
  readonly id: string;
  readonly experiment: string | null;
  readonly path: string;
  readonly blob: string;
  readonly refs: readonly GateRateRef[];
  readonly reason: GateRateIgnoredReason;
}

export interface GateRateTable {
  readonly first: Readonly<Record<GateRateVerdict, number>>;
  readonly later: Readonly<Record<GateRateVerdict, number>>;
}

export interface GateRateRecord {
  readonly schema: "soverain/dialectic-gate-rate@1";
  readonly repo: string;
  readonly refs: readonly GateRateRef[];
  readonly excludeExperiment: string | null;
  readonly rows: readonly GateRateRow[];
  readonly ignored: readonly GateRateIgnored[];
  readonly findings: readonly GateRateFinding[];
  readonly table: GateRateTable;
  readonly registeredTest: "X15-gate-approves-by-round.rn:11";
  readonly tail: "one-sided-lower";
  readonly alpha: "0.15";
  readonly minN: 24;
  readonly p: string;
  readonly pDecimal: string;
  readonly twoSidedP: string;
  readonly twoSidedPDecimal: string;
  readonly decision: GateRateDecision;
}

export class GateRateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GateRateError";
  }
}

interface ReviewCandidate {
  readonly id: string;
  readonly path: string;
  readonly blob: string;
  readonly refs: GateRateRef[];
}

interface ReviewPath {
  readonly id: string;
  readonly name: string;
}

interface Rational {
  readonly num: bigint;
  readonly den: bigint;
}

interface ParsedVerdict {
  readonly verdict: GateRateVerdict;
  readonly note: string | null;
}

interface InvalidVerdict {
  readonly invalid: string;
}

type VerdictParse = ParsedVerdict | InvalidVerdict | null;

const REVIEW_PATH = /^dialectic\/review\/([^/]+)\/(sol-review(?:-[^/]+)?)\.rn$/u;
const ROUND_NAME = /^sol-review(?:-(\d+))?\.rn$/u;
const RECORD_TYPE = /^\{<record:\s*([^\s\n]+)/mu;
const VERDICT_WORD = /^(approve|return)(?=$|[^\p{L}\p{N}_-])/u;
const CANONICAL_EXPERIMENT = /^[^\s/]+\/experiments$/u;
const ALPHA: Rational = { num: 3n, den: 20n };
const MIN_N = 24;

function defaultRunner(repo: string, args: readonly string[]): GitCommandResult {
  const child = spawnSync("git", ["-C", repo, ...args], { encoding: "utf8" });
  return {
    status: child.status,
    stdout: String(child.stdout ?? ""),
    stderr: String(child.stderr ?? ""),
  };
}

function runGit(runner: GitRunner, repo: string, args: readonly string[]): string {
  const result = runner(repo, args);
  if (result.status !== 0) {
    const detail = result.stderr.trim();
    throw new GateRateError(`git ${args.join(" ")} exited ${String(result.status)}${detail.length === 0 ? "" : `: ${detail}`}`);
  }
  return result.stdout;
}

function sortRefs(values: Iterable<GateRateRef>): GateRateRef[] {
  return [...values].sort((a, b) => a.name.localeCompare(b.name) || a.tip.localeCompare(b.tip));
}

function reviewPath(path: string): ReviewPath | null {
  const match = REVIEW_PATH.exec(path);
  return match === null ? null : { id: match[1]!, name: match[2]! };
}

function treeEntries(text: string): Array<{ readonly path: string; readonly blob: string }> {
  const entries: Array<{ readonly path: string; readonly blob: string }> = [];
  for (const entry of text.split("\0")) {
    if (entry.length === 0) continue;
    const tab = entry.indexOf("\t");
    if (tab === -1) continue;
    const header = entry.slice(0, tab).split(" ");
    if (header[1] !== "blob" || header[2] === undefined) continue;
    entries.push({ path: entry.slice(tab + 1), blob: header[2] });
  }
  return entries;
}

class GitObjects {
  private readonly trees = new Map<string, ReadonlyMap<string, string>>();
  private readonly sources = new Map<string, string>();

  constructor(
    private readonly runner: GitRunner,
    private readonly repo: string,
  ) {}

  tree(ref: GateRateRef): ReadonlyMap<string, string> {
    const cached = this.trees.get(ref.tip);
    if (cached !== undefined) return cached;
    const entries = treeEntries(
      runGit(this.runner, this.repo, [
        "ls-tree",
        "-r",
        "-z",
        ref.tip,
        "--",
        "dialectic/review",
        "dialectic/engineering",
        "dialectic/experiments",
      ]),
    );
    const tree = new Map(entries.map((entry) => [entry.path, entry.blob] as const));
    this.trees.set(ref.tip, tree);
    return tree;
  }

  source(blob: string): string {
    const cached = this.sources.get(blob);
    if (cached !== undefined) return cached;
    const source = runGit(this.runner, this.repo, ["cat-file", "blob", blob]);
    this.sources.set(blob, source);
    return source;
  }

  sourceAt(ref: GateRateRef, path: string): string | null {
    const blob = this.tree(ref).get(path);
    return blob === undefined ? null : this.source(blob);
  }
}

function refTips(text: string): GateRateRef[] {
  const refs: GateRateRef[] = [];
  for (const line of text.split(/\r?\n/u)) {
    if (line.trim().length === 0) continue;
    const tab = line.indexOf("\t");
    if (tab === -1) continue;
    const name = line.slice(0, tab).trim();
    const tip = line.slice(tab + 1).trim();
    if (name.length > 0 && tip.length > 0) refs.push({ name, tip });
  }
  return sortRefs(refs);
}

function roundFor(name: string): number | null {
  const match = ROUND_NAME.exec(name);
  if (match === null) return null;
  if (match[1] === undefined) return 1;
  const round = Number(match[1]);
  return Number.isSafeInteger(round) && round >= 1 ? round : null;
}

function firstRecord(source: string): string | null {
  const start = source.indexOf("{<record:");
  if (start === -1) return null;
  let depth = 0;
  for (let index = start; index < source.length - 1; index += 1) {
    if (source.startsWith("{<", index)) {
      depth += 1;
      index += 1;
    } else if (source.startsWith(">}", index)) {
      depth -= 1;
      index += 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  return source.slice(start);
}

function recordType(source: string): string | null {
  const record = firstRecord(source);
  return record === null ? null : RECORD_TYPE.exec(record)?.[1] ?? null;
}

function fieldInRecord(record: string, field: string): string | null {
  const escaped = field.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  const value = new RegExp(`^${escaped}:[ \\t]*([^\\r\\n]+)`, "mu").exec(record)?.[1]?.trim();
  return value === undefined || value.length === 0 ? null : value;
}

function fieldFor(source: string, field: string): string | null {
  const record = firstRecord(source);
  return record === null ? null : fieldInRecord(record, field);
}

function engineeringPathFor(source: string): string | null {
  const value = fieldFor(source, "engineering");
  if (value === null) return null;
  const path = value.split(",", 1)[0]!.trim();
  return path.startsWith("dialectic/engineering/") ? path : null;
}

function verdictFor(source: string): VerdictParse {
  const record = firstRecord(source);
  if (record === null) return null;
  const raw = fieldInRecord(record, "verdict");
  if (raw === null) return null;
  const word = VERDICT_WORD.exec(raw);
  if (word === null) return { invalid: raw };
  const note = raw.slice(word[0].length).trim();
  return { verdict: word[1] as GateRateVerdict, note: note.length === 0 ? null : note };
}

function canonicalExperimentFromValue(
  value: string,
  objects: GitObjects,
  refs: readonly GateRateRef[],
): string | null {
  const candidate = value.trim();
  if (CANONICAL_EXPERIMENT.test(candidate)) return candidate;
  const registrationPath = candidate.startsWith("dialectic/experiments/")
    ? candidate.endsWith(".rn")
      ? candidate
      : `${candidate}.rn`
    : `dialectic/experiments/${candidate.replace(/\.rn$/u, "")}.rn`;
  const identities = new Set<string>();
  for (const ref of refs) {
    const registration = objects.sourceAt(ref, registrationPath);
    const record = registration === null ? null : firstRecord(registration);
    const canonical = record === null ? null : fieldInRecord(record, "canonical-id");
    if (canonical !== null) identities.add(canonical);
  }
  return identities.size === 1 ? [...identities][0]! : null;
}

function canonicalExperimentFor(
  source: string,
  objects: GitObjects,
  refs: readonly GateRateRef[],
): string | null {
  const directCanonical = fieldFor(source, "canonical-id");
  if (directCanonical !== null) return directCanonical;

  const directExperiment = fieldFor(source, "experiment");
  const direct = directExperiment === null ? null : canonicalExperimentFromValue(directExperiment, objects, refs);
  if (direct !== null) return direct;

  const engineering = engineeringPathFor(source);
  if (engineering === null) return null;
  const identities = new Set<string>();
  for (const ref of refs) {
    const report = objects.sourceAt(ref, `${engineering}/report.rn`);
    if (report === null) continue;
    const reportCanonical = fieldFor(report, "canonical-id");
    if (reportCanonical !== null) {
      identities.add(reportCanonical);
      continue;
    }
    const reportExperiment = fieldFor(report, "experiment");
    if (reportExperiment !== null) {
      const resolved = canonicalExperimentFromValue(reportExperiment, objects, [ref]);
      if (resolved !== null) identities.add(resolved);
    }
  }
  return identities.size === 1 ? [...identities][0]! : null;
}

function candidateMap(objects: GitObjects, refs: readonly GateRateRef[]): Map<string, ReviewCandidate> {
  const candidates = new Map<string, ReviewCandidate>();
  for (const ref of refs) {
    for (const [path, blob] of objects.tree(ref)) {
      const entry = { path, blob };
      const parsed = reviewPath(entry.path);
      if (parsed === null) continue;
      const key = `${entry.path}\0${entry.blob}`;
      const current = candidates.get(key);
      if (current === undefined) {
        candidates.set(key, { ...parsed, path: entry.path, blob: entry.blob, refs: [ref] });
      } else if (!current.refs.some((candidateRef) => candidateRef.name === ref.name && candidateRef.tip === ref.tip)) {
        current.refs.push(ref);
      }
    }
  }
  return candidates;
}

function finding(candidate: ReviewCandidate, experiment: string | null, kind: GateRateFindingKind, round: number | null, message: string): GateRateFinding {
  return {
    id: candidate.id,
    experiment,
    round,
    path: candidate.path,
    blob: candidate.blob,
    refs: sortRefs(candidate.refs),
    kind,
    message,
  };
}

function gcd(a: bigint, b: bigint): bigint {
  let left = a < 0n ? -a : a;
  let right = b < 0n ? -b : b;
  while (right !== 0n) [left, right] = [right, left % right];
  return left;
}

function rational(num: bigint, den: bigint): Rational {
  if (den === 0n) throw new RangeError("zero denominator");
  if (den < 0n) [num, den] = [-num, -den];
  const divisor = gcd(num, den);
  return divisor === 0n ? { num: 0n, den: 1n } : { num: num / divisor, den: den / divisor };
}

function add(left: Rational, right: Rational): Rational {
  return rational(left.num * right.den + right.num * left.den, left.den * right.den);
}

function less(left: Rational, right: Rational): boolean {
  return left.num * right.den < right.num * left.den;
}

function lessOrEqual(left: Rational, right: Rational): boolean {
  return left.num * right.den <= right.num * left.den;
}

function choose(n: bigint, k: bigint): bigint {
  if (k < 0n || k > n) return 0n;
  let result = 1n;
  const m = k < n - k ? k : n - k;
  for (let index = 1n; index <= m; index += 1n) result = (result * (n - m + index)) / index;
  return result;
}

function hypergeometric(a: number, b: number, c: number, d: number, x: bigint): Rational {
  const firstRow = BigInt(a + b);
  const secondRow = BigInt(c + d);
  const approvals = BigInt(a + c);
  const total = choose(firstRow + secondRow, approvals);
  return rational(choose(firstRow, x) * choose(secondRow, approvals - x), total);
}

function fisherLowerTail(a: number, b: number, c: number, d: number): Rational {
  const firstRow = BigInt(a + b);
  const secondRow = BigInt(c + d);
  const approvals = BigInt(a + c);
  const observed = BigInt(a);
  const lower = approvals > secondRow ? approvals - secondRow : 0n;
  let total: Rational = { num: 0n, den: 1n };
  for (let x = lower; x <= observed; x += 1n) total = add(total, hypergeometric(a, b, c, d, x));
  return total;
}

function fisherTwoSided(a: number, b: number, c: number, d: number): Rational {
  const firstRow = BigInt(a + b);
  const secondRow = BigInt(c + d);
  const approvals = BigInt(a + c);
  const observed = hypergeometric(a, b, c, d, BigInt(a));
  const lower = approvals > secondRow ? approvals - secondRow : 0n;
  const upper = approvals < firstRow ? approvals : firstRow;
  let total: Rational = { num: 0n, den: 1n };
  for (let x = lower; x <= upper; x += 1n) {
    const probability = hypergeometric(a, b, c, d, x);
    if (lessOrEqual(probability, observed)) total = add(total, probability);
  }
  return total;
}

function rationalText(value: Rational): string {
  return `${value.num}/${value.den}`;
}

function decimalText(value: Rational, places = 12): string {
  const scale = 10n ** BigInt(places);
  const rounded = (value.num * scale * 2n + value.den) / (2n * value.den);
  const digits = rounded.toString().padStart(places + 1, "0");
  return `${digits.slice(0, digits.length - places)}.${digits.slice(digits.length - places)}`;
}

function tableFor(rows: readonly GateRateRow[]): GateRateTable {
  const first = { approve: 0, return: 0 };
  const later = { approve: 0, return: 0 };
  for (const row of rows) (row.round === 1 ? first : later)[row.verdict] += 1;
  return { first, later };
}

function decisionFor(p: Rational, total: number): GateRateDecision {
  if (total < MIN_N) return "UNDERPOWERED";
  return less(p, ALPHA) ? "FALSIFIED" : "SURVIVES";
}

export function readGateRate(options: GateRateOptions = {}): GateRateRecord {
  const repo = resolve(options.repo ?? process.cwd());
  const runner = options.runner ?? defaultRunner;
  const refs = refTips(runGit(runner, repo, ["for-each-ref", "--format=%(refname:short)%09%(objectname)", "refs/heads/dd/eng-*"]));
  const objects = new GitObjects(runner, repo);
  const candidates = candidateMap(objects, refs);
  const rows: GateRateRow[] = [];
  const findings: GateRateFinding[] = [];
  const ignored: GateRateIgnored[] = [];

  for (const candidate of candidates.values()) {
    const source = objects.source(candidate.blob);
    if (recordType(source) === "non-review") {
      ignored.push({ id: candidate.id, experiment: null, path: candidate.path, blob: candidate.blob, refs: sortRefs(candidate.refs), reason: "non-review-record" });
      continue;
    }
    const experiment = canonicalExperimentFor(source, objects, candidate.refs);
    if (options.excludeExperiment !== undefined && experiment === options.excludeExperiment) {
      ignored.push({ id: candidate.id, experiment, path: candidate.path, blob: candidate.blob, refs: sortRefs(candidate.refs), reason: "causal-self-measurement" });
      continue;
    }
    const round = roundFor(candidate.path.slice(candidate.path.lastIndexOf("/") + 1));
    const parsedVerdict = verdictFor(source);
    let invalid = false;
    if (round === null) {
      findings.push(finding(candidate, experiment, "invalid-round", null, "review filename has no positive numeric round suffix"));
      invalid = true;
    }
    if (parsedVerdict === null) {
      findings.push(finding(candidate, experiment, "missing-verdict", round, "review record has no verdict field"));
      invalid = true;
    } else if (!("verdict" in parsedVerdict)) {
      const value = parsedVerdict.invalid.length === 0 ? "(empty)" : `'${parsedVerdict.invalid}'`;
      findings.push(finding(candidate, experiment, "invalid-verdict", round, `review record has unsupported verdict ${value}`));
      invalid = true;
    }
    if (invalid || round === null || parsedVerdict === null || !("verdict" in parsedVerdict)) continue;
    rows.push({ id: candidate.id, experiment, round, verdict: parsedVerdict.verdict, note: parsedVerdict.note, path: candidate.path, blob: candidate.blob, refs: sortRefs(candidate.refs) });
  }

  rows.sort((a, b) => a.id.localeCompare(b.id) || a.round - b.round || a.path.localeCompare(b.path) || a.blob.localeCompare(b.blob));
  findings.sort((a, b) => a.path.localeCompare(b.path) || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0) || a.blob.localeCompare(b.blob));
  ignored.sort((a, b) => a.path.localeCompare(b.path) || a.blob.localeCompare(b.blob));
  const table = tableFor(rows);
  const registered = fisherLowerTail(table.first.approve, table.first.return, table.later.approve, table.later.return);
  const twoSided = fisherTwoSided(table.first.approve, table.first.return, table.later.approve, table.later.return);
  return {
    schema: "soverain/dialectic-gate-rate@1",
    repo,
    refs,
    excludeExperiment: options.excludeExperiment ?? null,
    rows,
    ignored,
    findings,
    table,
    registeredTest: "X15-gate-approves-by-round.rn:11",
    tail: "one-sided-lower",
    alpha: "0.15",
    minN: MIN_N,
    p: rationalText(registered),
    pDecimal: decimalText(registered),
    twoSidedP: rationalText(twoSided),
    twoSidedPDecimal: decimalText(twoSided),
    decision: decisionFor(registered, rows.length),
  };
}

export function gateRate(options: GateRateOptions = {}): GateRateRecord {
  return readGateRate(options);
}

function refText(ref: GateRateRef): string {
  return `${ref.name}@${ref.tip}`;
}

export function renderGateRate(record: GateRateRecord): string {
  const lines = [
    `gate-rate: ${record.rows.length} reviews, ${record.refs.length} refs, ${record.findings.length} findings`,
    `table (round class x verdict): first-round approve=${record.table.first.approve} return=${record.table.first.return}; later-round approve=${record.table.later.approve} return=${record.table.later.return}`,
    `registered test ${record.registeredTest}; ${record.tail}; p = ${record.p} = ${record.pDecimal}; alpha=${record.alpha}; decision=${record.decision}`,
    `two-sided p (not registered) = ${record.twoSidedP} = ${record.twoSidedPDecimal}`,
    `ref tips: ${record.refs.map(refText).join(", ")}`,
  ];
  for (const row of record.rows) lines.push(`  row id=${row.id} experiment=${row.experiment ?? "(none)"} round=${row.round} verdict=${row.verdict}${row.note === null ? "" : ` note=${JSON.stringify(row.note)}`} path=${row.path} refs=${row.refs.map(refText).join(",")}`);
  for (const ignored of record.ignored) lines.push(`  ignored id=${ignored.id} experiment=${ignored.experiment ?? "(none)"} path=${ignored.path} refs=${ignored.refs.map(refText).join(",")} reason=${ignored.reason}`);
  for (const item of record.findings) lines.push(`  finding id=${item.id} experiment=${item.experiment ?? "(none)"} round=${item.round ?? "unknown"} path=${item.path} refs=${item.refs.map(refText).join(",")}: ${item.message}`);
  return `${lines.join("\n")}\n`;
}
