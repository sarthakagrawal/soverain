import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";

type RunResult = { status: number; stdout: string; stderr: string };

type WorktreeRow = {
  path: string;
  head: string;
  branchRef: string | null;
  branch: string | null;
  detached: boolean;
  bare: boolean;
  locked: string | null;
  prunable: string | null;
};

const repository = resolve(import.meta.dir, "../../../../..");
const privateRelative = ".soverain-dev/clean-main-completion/resume-20260914/inventory";
const privateRoot = resolve(repository, privateRelative);
const scopeCommit = "cbeb47c791f7eea8a5e61b6f734b1886f301877e";
const expectedMain = "5993a2c891288d238f60c4fecf8abb77c85de690";
const expectedArchiveRefs = new Map([
  ["refs/tags/archive/local-main-before-canonical-20260914", expectedMain],
  ["refs/tags/archive/clean-main-completion-before-canonical-20260914", scopeCommit],
]);

function run(args: string[]): RunResult {
  const result = spawnSync("git", args, {
    cwd: repository,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  return {
    status: result.status ?? 128,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

function git(args: string[]): string {
  const result = run(args);
  if (result.status !== 0) throw new Error(`git-failed:${args[0]}:${result.status}:${result.stderr.trim()}`);
  return result.stdout;
}

function digest(bytes: string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function parseRefs(raw: string): Map<string, string> {
  const rows = new Map<string, string>();
  for (const line of raw.split("\n")) {
    if (!line) continue;
    const split = line.indexOf(" ");
    if (split < 1) throw new Error("unparseable-ref-row");
    rows.set(line.slice(split + 1), line.slice(0, split));
  }
  return rows;
}

function parseWorktrees(raw: string): WorktreeRow[] {
  return raw
    .trim()
    .split("\n\n")
    .filter(Boolean)
    .map((block) => {
      const fields = new Map<string, string>();
      for (const line of block.split("\n")) {
        const split = line.indexOf(" ");
        fields.set(split < 0 ? line : line.slice(0, split), split < 0 ? "" : line.slice(split + 1));
      }
      const branchRef = fields.get("branch") ?? null;
      return {
        path: fields.get("worktree") ?? "",
        head: fields.get("HEAD") ?? "",
        branchRef,
        branch: branchRef?.replace(/^refs\/heads\//, "") ?? null,
        detached: fields.has("detached"),
        bare: fields.has("bare"),
        locked: fields.has("locked") ? fields.get("locked") ?? "" : null,
        prunable: fields.has("prunable") ? fields.get("prunable") ?? "" : null,
      };
    })
    .filter((row) => row.path.length > 0 && row.head.length > 0);
}

function assertInside(root: string, candidate: string): void {
  if (candidate !== root && !candidate.startsWith(`${root}${sep}`)) throw new Error(`output-escape:${candidate}`);
}

const capturedAtStart = new Date().toISOString();
const headAtStart = git(["rev-parse", "HEAD"]).trim();
const refsAtStart = git(["for-each-ref", "--format=%(objectname) %(refname)"]);
const worktreesAtStart = git(["worktree", "list", "--porcelain"]);
const refs = parseRefs(refsAtStart);
const worktrees = parseWorktrees(worktreesAtStart);
const mainAtStart = refs.get("refs/heads/main") ?? null;
const additiveArchiveRefs = [...expectedArchiveRefs].map(([ref, expected]) => ({
  ref,
  expected,
  observed: refs.get(ref) ?? null,
  exact: refs.get(ref) === expected,
}));

if (headAtStart !== scopeCommit) throw new Error(`scope-head-mismatch:${headAtStart}`);
if (mainAtStart !== expectedMain) throw new Error(`main-preimage-mismatch:${mainAtStart}`);
if (additiveArchiveRefs.some((row) => !row.exact)) throw new Error("additive-archive-ref-mismatch");

const primary = worktrees.find((row) => row.path === "/Users/atlantic-01/dev/soverain2");
const builderA = worktrees.find((row) => row.path === "/Users/atlantic-01/dev/soverain2/.worktrees/job-rag-documentation-build-a");
if (primary?.branch !== "wip/primary-2026-09-12") throw new Error(`primary-owner-mismatch:${primary?.branch ?? "missing"}`);
if (!builderA) throw new Error("builder-a-registration-missing");

const distinctTips = [...new Set(worktrees.map((row) => row.head))].sort();
const tipMapBytes = `${worktrees.map((row) => JSON.stringify(row)).join("\n")}\n`;
const distinctTipBytes = `${distinctTips.join("\n")}\n`;
const refNamesBytes = `${[...refs.keys()].sort().join("\n")}\n`;
const refsAtEnd = git(["for-each-ref", "--format=%(objectname) %(refname)"]);
const worktreesAtEnd = git(["worktree", "list", "--porcelain"]);
const headAtEnd = git(["rev-parse", "HEAD"]).trim();
if (refsAtStart !== refsAtEnd || worktreesAtStart !== worktreesAtEnd || headAtStart !== headAtEnd) {
  throw new Error("guard-moved-during-capture");
}

mkdirSync(privateRoot, { recursive: true, mode: 0o700 });
const repositoryReal = realpathSync(repository);
const privateReal = realpathSync(privateRoot);
assertInside(repositoryReal, privateReal);

const artifacts = new Map<string, string>([
  ["guarded-refs.refs", refsAtStart],
  ["guarded-ref-names.txt", refNamesBytes],
  ["guarded-worktrees.git-state", worktreesAtStart],
  ["guarded-worktree-tip-map.jsonl", tipMapBytes],
  ["guarded-distinct-worktree-tips.oids", distinctTipBytes],
]);
for (const [name, bytes] of artifacts) {
  const output = resolve(privateRoot, name);
  assertInside(privateRoot, output);
  if (existsSync(output)) throw new Error(`output-exists:${name}`);
  writeFileSync(output, bytes, { flag: "wx", mode: 0o600 });
}

const receipt = {
  schema: "soverain/guarded-ref-worktree-snapshot@1",
  scope: "canonical-execution-1/r01b",
  scopeCommit,
  capturedAtStart,
  capturedAtEnd: new Date().toISOString(),
  repository,
  guard: {
    refsStable: refsAtStart === refsAtEnd,
    worktreesStable: worktreesAtStart === worktreesAtEnd,
    headStable: headAtStart === headAtEnd,
    head: headAtStart,
    main: mainAtStart,
  },
  counts: {
    refs: refs.size,
    localBranches: [...refs.keys()].filter((ref) => ref.startsWith("refs/heads/")).length,
    worktreeRegistrations: worktrees.length,
    distinctWorktreeTips: distinctTips.length,
  },
  primary,
  builderA,
  additiveArchiveRefs,
  artifacts: [...artifacts].map(([name, bytes]) => ({
    path: `${privateRelative}/${name}`,
    sha256: digest(bytes),
    bytes: Buffer.byteLength(bytes),
  })),
};
const receiptName = "guarded-ref-snapshot-receipt.json";
const receiptPath = resolve(privateRoot, receiptName);
if (existsSync(receiptPath)) throw new Error(`output-exists:${receiptName}`);
writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`, { flag: "wx", mode: 0o600 });
process.stdout.write(`${JSON.stringify({
  receipt: relative(repository, receiptPath),
  receiptSha256: digest(`${JSON.stringify(receipt, null, 2)}\n`),
  counts: receipt.counts,
  additiveArchiveRefs,
}, null, 2)}\n`);
