import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { goodwillDigest, isSha256 } from "@soverain/goodwill-core";

export interface RelocationMapping { readonly from: string; readonly to: string }
export interface RelocationRange { readonly sourceStart: number; readonly sourceEnd: number; readonly destinationStart: number; readonly destinationEnd: number; readonly digest: string }
export interface RelocationEntry extends RelocationMapping { readonly sourceDigest: string; readonly destinationDigest: string; readonly unchangedRanges: readonly RelocationRange[]; readonly sourceModifiedLines: readonly number[]; readonly destinationModifiedLines: readonly number[] }
export interface DecisionRelocationReport {
  readonly schema: "fleet-decision-relocation@1";
  readonly baseCommit: string;
  readonly exactPaths: readonly string[];
  readonly entries: readonly RelocationEntry[];
  readonly relocatedLines: number;
  readonly novelChangedLines: number;
  readonly reportDigest: string;
}

function contained(root: string, candidate: string): boolean {
  const path = relative(root, candidate);
  return path === "" || (!path.startsWith("..") && !path.startsWith("/"));
}

/** Digest exact working-tree bytes without following symlinks. Missing paths model deletions. */
export function decisionCandidateDigest(rootInput: string, paths: readonly string[]): string {
  const root = realpathSync(resolve(rootInput));
  const entries = [...paths].sort().map((path) => {
    const absolute = resolve(root, path);
    if (!contained(root, absolute)) throw new Error(`decision path escapes the repository: ${path}`);
    let stat;
    try { stat = lstatSync(absolute); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { path, state: "missing" as const };
      throw error;
    }
    if (stat.isSymbolicLink()) throw new Error(`decision path is a symlink: ${path}`);
    if (!stat.isFile()) throw new Error(`decision path is not a regular file: ${path}`);
    const parent = realpathSync(dirname(absolute));
    if (!contained(root, parent)) throw new Error(`decision path parent escapes the repository: ${path}`);
    return { path, state: "file" as const, mode: stat.mode & 0o777, sha256: createHash("sha256").update(readFileSync(absolute)).digest("hex") };
  });
  return goodwillDigest({ schema: "fleet-decision-candidate@1", entries });
}

export function protectedCandidateBinding(root: string, changeId: string): { readonly baseCommit: string; readonly candidateDigest: string; readonly manifestDigest: string } | null {
  try {
    const value = JSON.parse(readFileSync(join(root, "fleet/protected-changes", changeId, "manifest.json"), "utf8")) as { repository?: { baseCommit?: unknown }; candidateDigest?: unknown };
    return typeof value.repository?.baseCommit === "string" && typeof value.candidateDigest === "string"
      ? Object.freeze({ baseCommit: value.repository.baseCommit, candidateDigest: value.candidateDigest, manifestDigest: createHash("sha256").update(`${JSON.stringify(value, null, 2)}\n`).digest("hex") })
      : null;
  } catch { return null; }
}

export function protectedRelocationBinding(root: string, changeId: string): DecisionRelocationReport | null {
  try {
    const claimed = validateDecisionRelocationReport(JSON.parse(readFileSync(join(root, "fleet/.local/protected-changes", changeId, "relocation.json"), "utf8")) as DecisionRelocationReport);
    const recomputed = createDecisionRelocationReport(root, claimed.baseCommit, claimed.exactPaths, claimed.entries.map(({ from, to }) => ({ from, to })));
    return recomputed.reportDigest === claimed.reportDigest ? recomputed : null;
  } catch { return null; }
}

export function decisionChangedLines(root: string, baseCommit: string, paths: readonly string[]): number {
  const diff = spawnSync("git", ["diff", "--no-renames", "--numstat", baseCommit, "--", ...paths], { cwd: root, encoding: "utf8", timeout: 10_000 });
  if (diff.status !== 0) throw new Error(`cannot measure decision diff: ${(diff.stderr || diff.stdout).trim()}`);
  let total = 0;
  for (const line of diff.stdout.split(/\r?\n/u).filter(Boolean)) {
    const [added, removed] = line.split("\t", 3);
    if (!/^\d+$/u.test(added ?? "") || !/^\d+$/u.test(removed ?? "")) throw new Error("binary or malformed decision diff cannot enter the one-minute inbox");
    total += Number(added) + Number(removed);
  }
  for (const path of paths) {
    const base = spawnSync("git", ["cat-file", "-e", `${baseCommit}:${path}`], { cwd: root, encoding: "utf8", timeout: 5_000 });
    if (base.status === 0) continue;
    const absolute = resolve(root, path);
    let stat;
    try { stat = lstatSync(absolute); } catch { continue; }
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`untracked decision path is not a regular file: ${path}`);
    const bytes = readFileSync(absolute);
    if (bytes.length > 0) total += bytes.toString("utf8").split("\n").length - (bytes.at(-1) === 0x0a ? 1 : 0);
  }
  return total;
}

function textLines(bytes: Buffer, path: string): readonly string[] {
  if (bytes.includes(0)) throw new Error(`binary relocation path cannot enter the one-minute inbox: ${path}`);
  const text = bytes.toString("utf8");
  if (text.length === 0) return [];
  return (text.endsWith("\n") ? text.slice(0, -1) : text).split("\n");
}

function lcsPairs(source: readonly string[], destination: readonly string[]): readonly [number, number][] {
  const rows = Array.from({ length: source.length + 1 }, () => new Uint32Array(destination.length + 1));
  for (let left = source.length - 1; left >= 0; left--) for (let right = destination.length - 1; right >= 0; right--) {
    rows[left]![right] = source[left] === destination[right] ? 1 + rows[left + 1]![right + 1]! : Math.max(rows[left + 1]![right]!, rows[left]![right + 1]!);
  }
  const pairs: [number, number][] = [];
  for (let left = 0, right = 0; left < source.length && right < destination.length;) {
    if (source[left] === destination[right]) { pairs.push([left, right]); left++; right++; }
    else if (rows[left + 1]![right]! >= rows[left]![right + 1]!) left++;
    else right++;
  }
  return pairs;
}

function relocationEntry(root: string, baseCommit: string, mapping: RelocationMapping): RelocationEntry {
  const source = spawnSync("git", ["show", `${baseCommit}:${mapping.from}`], { cwd: root, encoding: null, timeout: 10_000 });
  if (source.status !== 0 || !Buffer.isBuffer(source.stdout)) throw new Error(`cannot read relocation source ${mapping.from} at ${baseCommit}`);
  const destinationPath = resolve(root, mapping.to);
  const stat = lstatSync(destinationPath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`relocation destination is not a regular file: ${mapping.to}`);
  const destination = readFileSync(destinationPath);
  const sourceLines = textLines(source.stdout, mapping.from); const destinationLines = textLines(destination, mapping.to);
  const pairs = lcsPairs(sourceLines, destinationLines); const sourceMatched = new Set(pairs.map(([line]) => line)); const destinationMatched = new Set(pairs.map(([, line]) => line));
  const ranges: RelocationRange[] = [];
  for (let cursor = 0; cursor < pairs.length;) {
    const start = pairs[cursor]!; let end = cursor;
    while (end + 1 < pairs.length && pairs[end + 1]![0] === pairs[end]![0] + 1 && pairs[end + 1]![1] === pairs[end]![1] + 1) end++;
    const finish = pairs[end]!;
    ranges.push(Object.freeze({ sourceStart: start[0] + 1, sourceEnd: finish[0] + 1, destinationStart: start[1] + 1, destinationEnd: finish[1] + 1, digest: goodwillDigest(sourceLines.slice(start[0], finish[0] + 1)) }));
    cursor = end + 1;
  }
  return Object.freeze({ ...mapping, sourceDigest: goodwillDigest(sourceLines), destinationDigest: goodwillDigest(destinationLines), unchangedRanges: Object.freeze(ranges), sourceModifiedLines: Object.freeze(sourceLines.map((_, index) => index + 1).filter((line) => !sourceMatched.has(line - 1))), destinationModifiedLines: Object.freeze(destinationLines.map((_, index) => index + 1).filter((line) => !destinationMatched.has(line - 1))) });
}

export function createDecisionRelocationReport(root: string, baseCommit: string, exactPaths: readonly string[], mappings: readonly RelocationMapping[]): DecisionRelocationReport {
  if (!/^[0-9a-f]{40,64}$/u.test(baseCommit)) throw new Error("relocation baseCommit must be a full Git object id");
  const paths = Object.freeze([...exactPaths].sort());
  if (paths.length === 0 || new Set(paths).size !== paths.length) throw new Error("relocation exact paths must be non-empty and unique");
  const mapped = new Set<string>();
  for (const mapping of mappings) {
    if (mapped.has(mapping.from) || mapped.has(mapping.to) || !paths.includes(mapping.from) || !paths.includes(mapping.to)) throw new Error("relocation mappings must be disjoint members of exactPaths");
    mapped.add(mapping.from); mapped.add(mapping.to);
  }
  const entries = Object.freeze([...mappings].sort((left, right) => left.from < right.from ? -1 : left.from > right.from ? 1 : 0).map((mapping) => relocationEntry(root, baseCommit, mapping)));
  const relocatedLines = entries.reduce((sum, entry) => sum + entry.unchangedRanges.reduce((count, range) => count + range.sourceEnd - range.sourceStart + 1, 0), 0);
  const mappedNovel = entries.reduce((sum, entry) => sum + entry.sourceModifiedLines.length + entry.destinationModifiedLines.length, 0);
  const otherPaths = paths.filter((path) => !mapped.has(path));
  const novelChangedLines = mappedNovel + (otherPaths.length === 0 ? 0 : decisionChangedLines(root, baseCommit, otherPaths));
  const body = { schema: "fleet-decision-relocation@1" as const, baseCommit, exactPaths: paths, entries, relocatedLines, novelChangedLines };
  return Object.freeze({ ...body, reportDigest: goodwillDigest(body) });
}

export function validateDecisionRelocationReport(value: DecisionRelocationReport): DecisionRelocationReport {
  const { reportDigest, ...body } = value;
  if (body.schema !== "fleet-decision-relocation@1" || !isSha256(reportDigest) || reportDigest !== goodwillDigest(body)) throw new Error("relocation report digest mismatch");
  return Object.freeze(value);
}
