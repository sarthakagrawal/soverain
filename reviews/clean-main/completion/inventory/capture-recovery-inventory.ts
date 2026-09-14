import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";

type GitResult = {
  status: number;
  stdout: string;
  stderr: string;
};

type WorktreeRegistration = {
  path: string;
  head: string;
  branchRef: string | null;
  branch: string | null;
  detached: boolean;
  bare: boolean;
  locked: string | null;
  prunable: string | null;
};

type FileMetadata = {
  exists: boolean;
  type: string;
  mode: string | null;
  size: number | null;
  mtimeNs: string | null;
  sha256: string | null;
  digestScope: string | null;
  escapeRejected: boolean;
  readError: string | null;
};

type StatusRecord = {
  kind: string;
  path: string;
  originalPath: string | null;
  xy: string | null;
  submodule: string | null;
  headMode: string | null;
  indexMode: string | null;
  worktreeMode: string | null;
  headOid: string | null;
  indexOid: string | null;
  stages: string[];
  staged: boolean;
  unstaged: boolean;
  unmerged: boolean;
  untracked: boolean;
  ignored: boolean;
  metadata: FileMetadata;
  ignore: null | {
    source: string;
    line: number;
    pattern: string;
    classification: string;
    eligibilityEffect: string;
    evidence: string[];
  };
  retainedInventory: null | {
    state: string;
    entries?: Array<FileMetadata & { path: string; collapsedClassification: string | null }>;
    entryCount?: number;
    manifestId?: string;
    manifestStartLine?: number;
    manifestEndLine?: number;
    entriesSha256?: string;
    privateManifest?: string;
    errors: string[];
    limit: number;
    limitReached: boolean;
    regularBytesHashed: number;
  };
};

type ProcessSnapshot = {
  capturedAt?: string;
  collectors?: Record<string, { status: number; available: boolean }>;
  rows?: Array<{ pid: number; matchedWorktree: string }>;
};

const repository = resolve(import.meta.dir, "../../../..");
const output = resolve(process.argv[2] ?? resolve(import.meta.dir, "recovery-inventory.json"));
const privateRoot = resolve(repository, ".soverain-dev/clean-main-completion/inventory");
const recoveryRoot = resolve(repository, ".soverain-dev/clean-main-completion/recovery");
const frozen = "archive/clean-main-20260914";
const expectedFrozenCommit = "6739f5284f4e3f69e505565432de12f970e2fa69";
const expectedFrozenTree = "c542c518040c1207a179455ac02deb7915be0f2d";
const expectedBundleSha256 = "aeaff00769358d40731e98fb5b83499fd44b4bc591ed8709cfa2e2c2e9a1ccae";
const primaryPath = "/Users/atlantic-01/dev/soverain2";
const cleanMainPath = "/Users/atlantic-01/dev/soverain2/.worktrees/clean-main";
const builderAPath = "/Users/atlantic-01/dev/soverain2/.worktrees/job-rag-documentation-build-a";

function run(command: string, args: string[], cwd = repository, input?: string): GitResult {
  const result = spawnSync(command, args, {
    cwd,
    input,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  return {
    status: result.status ?? 128,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

function git(args: string[], cwd = repository, accepted = [0]): GitResult {
  const result = run("git", args, cwd);
  if (!accepted.includes(result.status)) throw new Error(`git-failed:${args[0]}:${result.status}`);
  return result;
}

function sha256Bytes(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

function sha256File(path: string): string {
  const result = run("shasum", ["-a", "256", path]);
  if (result.status !== 0) throw new Error(`sha256-failed:${path}`);
  return result.stdout.trim().split(/\s+/, 1)[0] ?? "";
}

function modeOf(value: number): string {
  return (value & 0o7777).toString(8).padStart(4, "0");
}

function parseWorktrees(raw: string): WorktreeRegistration[] {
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
    .filter((row) => row.path && row.head);
}

function parseRefs(raw: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const line of raw.split("\n")) {
    if (!line) continue;
    const split = line.indexOf(" ");
    if (split < 0) throw new Error("unparseable-ref");
    result.set(line.slice(split + 1), line.slice(0, split));
  }
  return result;
}

function forEachRefs(prefixes: string[]): Map<string, string> {
  const result = git(["for-each-ref", "--format=%(objectname) %(refname)", ...prefixes]).stdout;
  return parseRefs(result);
}

function parseStatus(raw: string): Array<Omit<StatusRecord, "metadata" | "ignore">> {
  const tokens = raw.split("\0");
  const records: Array<Omit<StatusRecord, "metadata" | "ignore">> = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!token) continue;
    const code = token.slice(0, 1);
    if (code === "1") {
      const fields = token.split(" ");
      const xy = fields[1] ?? "..";
      records.push({
        kind: "ordinary",
        path: fields.slice(8).join(" "),
        originalPath: null,
        xy,
        submodule: fields[2] ?? null,
        headMode: fields[3] ?? null,
        indexMode: fields[4] ?? null,
        worktreeMode: fields[5] ?? null,
        headOid: fields[6] ?? null,
        indexOid: fields[7] ?? null,
        stages: [],
        staged: xy[0] !== ".",
        unstaged: xy[1] !== ".",
        unmerged: false,
        untracked: false,
        ignored: false,
      });
    } else if (code === "2") {
      const fields = token.split(" ");
      const xy = fields[1] ?? "..";
      records.push({
        kind: "rename-or-copy",
        path: fields.slice(9).join(" "),
        originalPath: tokens[index + 1] ?? null,
        xy,
        submodule: fields[2] ?? null,
        headMode: fields[3] ?? null,
        indexMode: fields[4] ?? null,
        worktreeMode: fields[5] ?? null,
        headOid: fields[6] ?? null,
        indexOid: fields[7] ?? null,
        stages: [fields[8] ?? ""],
        staged: xy[0] !== ".",
        unstaged: xy[1] !== ".",
        unmerged: false,
        untracked: false,
        ignored: false,
      });
      index += 1;
    } else if (code === "u") {
      const fields = token.split(" ");
      records.push({
        kind: "unmerged",
        path: fields.slice(10).join(" "),
        originalPath: null,
        xy: fields[1] ?? null,
        submodule: fields[2] ?? null,
        headMode: fields[3] ?? null,
        indexMode: fields[4] ?? null,
        worktreeMode: fields[6] ?? null,
        headOid: fields[7] ?? null,
        indexOid: null,
        stages: [fields[8] ?? "", fields[9] ?? ""],
        staged: true,
        unstaged: true,
        unmerged: true,
        untracked: false,
        ignored: false,
      });
    } else if (code === "?") {
      records.push({
        kind: "untracked",
        path: token.slice(2),
        originalPath: null,
        xy: null,
        submodule: null,
        headMode: null,
        indexMode: null,
        worktreeMode: null,
        headOid: null,
        indexOid: null,
        stages: [],
        staged: false,
        unstaged: false,
        unmerged: false,
        untracked: true,
        ignored: false,
      });
    } else if (code === "!") {
      records.push({
        kind: "ignored",
        path: token.slice(2),
        originalPath: null,
        xy: null,
        submodule: null,
        headMode: null,
        indexMode: null,
        worktreeMode: null,
        headOid: null,
        indexOid: null,
        stages: [],
        staged: false,
        unstaged: false,
        unmerged: false,
        untracked: false,
        ignored: true,
      });
    } else {
      throw new Error(`unknown-status-record:${code}`);
    }
  }
  return records;
}

function emptyMetadata(type = "missing"): FileMetadata {
  return {
    exists: false,
    type,
    mode: null,
    size: null,
    mtimeNs: null,
    sha256: null,
    digestScope: null,
    escapeRejected: false,
    readError: null,
  };
}

function fileMetadata(worktreePath: string, relativePath: string, hashRegular: boolean): FileMetadata {
  const cleanRelative = relativePath.replace(/\/$/, "");
  const absolute = resolve(worktreePath, cleanRelative);
  const lexical = relative(worktreePath, absolute);
  if (lexical.startsWith(`..${sep}`) || lexical === ".." || resolve(absolute) === resolve(worktreePath)) {
    return { ...emptyMetadata("escape"), escapeRejected: true };
  }
  if (!existsSync(absolute)) return emptyMetadata();
  let stat;
  try {
    stat = lstatSync(absolute, { bigint: true });
  } catch {
    return emptyMetadata("lstat-error");
  }
  let type = "other";
  if (stat.isSymbolicLink()) type = "symlink";
  else if (stat.isFile()) type = "regular";
  else if (stat.isDirectory()) type = "directory";
  else if (stat.isSocket()) type = "socket";
  else if (stat.isFIFO()) type = "fifo";
  const base: FileMetadata = {
    exists: true,
    type,
    mode: modeOf(Number(stat.mode)),
    size: Number(stat.size),
    mtimeNs: stat.mtimeNs.toString(),
    sha256: null,
    digestScope: null,
    escapeRejected: false,
    readError: null,
  };
  if (type === "symlink") {
    try {
      base.sha256 = sha256Bytes(readlinkSync(absolute, { encoding: "buffer" }));
      base.digestScope = "symlink-target-bytes";
    } catch {
      base.readError = "readlink-failed";
    }
    return base;
  }
  if (type !== "regular" || !hashRegular) return base;
  let parentReal: string;
  let rootReal: string;
  try {
    parentReal = realpathSync(dirname(absolute));
    rootReal = realpathSync(worktreePath);
  } catch {
    return { ...base, escapeRejected: true };
  }
  const parentRelative = relative(rootReal, parentReal);
  if (parentRelative.startsWith(`..${sep}`) || parentRelative === "..") {
    return { ...base, escapeRejected: true };
  }
  try {
    base.sha256 = sha256Bytes(readFileSync(absolute));
    base.digestScope = "file-bytes";
  } catch {
    base.readError = "read-failed";
  }
  return base;
}

function ignoreRules(cwd: string, paths: string[]) {
  const result = new Map<string, { source: string; line: number; pattern: string }>();
  if (paths.length === 0) return result;
  const command = spawnSync("git", ["check-ignore", "-v", "-z", "--stdin"], {
    cwd,
    input: `${paths.join("\0")}\0`,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (![0, 1].includes(command.status ?? 128)) return result;
  const fields = (command.stdout ?? "").split("\0");
  for (let index = 0; index + 3 < fields.length; index += 4) {
    result.set(fields[index + 3], {
      source: fields[index],
      line: Number(fields[index + 1]),
      pattern: fields[index + 2],
    });
  }
  return result;
}

function classifyIgnored(
  worktreePath: string,
  path: string,
  metadata: FileMetadata,
  rule: { source: string; line: number; pattern: string } | undefined,
) {
  const evidence = [
    metadata.type,
    rule ? `${rule.source}:${rule.line}:${rule.pattern}` : "ignore-rule-unresolved",
  ];
  if (path === ".worktrees/" || path === ".claude/worktrees/") {
    return { classification: "registered-worktree-container", eligibilityEffect: "preserve", evidence };
  }
  if (metadata.type === "symlink") {
    return { classification: "dependency-or-state-link", eligibilityEffect: "preserve", evidence };
  }
  if (path.startsWith(".soverain-dev/")) {
    return { classification: "recovery-and-local-state", eligibilityEffect: "preserve", evidence };
  }
  if (path.startsWith("fleet/type-change-candidates/staging/")) {
    return { classification: "protected-staging-state", eligibilityEffect: "preserve", evidence };
  }
  if (
    path === ".subagent-config.json" ||
    path === "TASK_STATUS.md" ||
    path === "subagent_tasks.sqlite" ||
    path === "subagent_tasks.sqlite-shm" ||
    path === "subagent_tasks.sqlite-wal" ||
    path.startsWith("fleet/.local/")
  ) {
    return { classification: "orchestration-state", eligibilityEffect: "preserve", evidence };
  }
  const trimmed = path.replace(/\/$/, "");
  const name = basename(trimmed);
  if (name === "node_modules" && metadata.type === "directory" && rule?.pattern.includes("node_modules")) {
    return { classification: "dependency-cache", eligibilityEffect: "generated-candidate", evidence };
  }
  if (name === ".lake" && metadata.type === "directory") {
    evidence.push("lean-build-and-dependency-root");
    return { classification: "dependency-cache", eligibilityEffect: "generated-candidate", evidence };
  }
  if (name === "dist" && metadata.type === "directory" && rule?.pattern.includes("dist/")) {
    const marker = ["package.json", "tsconfig.json", "Cargo.toml"]
      .map((candidate) => join(dirname(trimmed), candidate))
      .find((candidate) => existsSync(resolve(worktreePath, candidate)));
    if (marker) {
      evidence.push(`build-marker:${marker}`);
      return { classification: "build-output", eligibilityEffect: "generated-candidate", evidence };
    }
  }
  if (name.endsWith(".tsbuildinfo") && metadata.type === "regular" && rule?.pattern.includes("tsbuildinfo")) {
    evidence.push("typescript-build-metadata");
    return { classification: "compiler-cache", eligibilityEffect: "generated-candidate", evidence };
  }
  if ([".next", ".turbo", "coverage", "target"].includes(name) && metadata.type === "directory") {
    evidence.push(`known-build-root:${name}`);
    return { classification: "build-output", eligibilityEffect: "generated-candidate", evidence };
  }
  if ((name === "__pycache__" || name === ".pytest_cache") && metadata.type === "directory") {
    evidence.push("python-cache-root");
    return { classification: "compiler-cache", eligibilityEffect: "generated-candidate", evidence };
  }
  if (name === ".DS_Store" && metadata.type === "regular") {
    evidence.push("macos-directory-metadata");
    return { classification: "operating-system-cache", eligibilityEffect: "generated-candidate", evidence };
  }
  return { classification: "unknown-ignored-content", eligibilityEffect: "preserve", evidence };
}

function retainedDirectoryInventory(worktreePath: string, rootPath: string) {
  const limit = 20_000;
  const rootName = basename(rootPath.replace(/\/$/, ""));
  if (["node_modules", "dist", ".next", ".turbo", "target", ".lake", "__pycache__", ".pytest_cache"].includes(rootName)) {
    return {
      state: "collapsed-generated-root-preserved-by-parent-policy",
      entries: [],
      errors: [],
      limit,
      limitReached: false,
      regularBytesHashed: 0,
    };
  }
  if (rootPath === ".worktrees/" || rootPath === ".claude/worktrees/") {
    return {
      state: "covered-by-worktree-registrations",
      entries: [],
      errors: [],
      limit,
      limitReached: false,
      regularBytesHashed: 0,
    };
  }
  const entries: Array<FileMetadata & { path: string; collapsedClassification: string | null }> = [];
  const errors: string[] = [];
  const queue = [rootPath.replace(/\/$/, "")];
  let regularBytesHashed = 0;
  const collapseNames = new Set(["node_modules", "dist", ".next", ".turbo", "target", ".lake", "__pycache__", ".pytest_cache"]);
  while (queue.length > 0 && entries.length < limit) {
    const directory = queue.shift() ?? "";
    const absolute = resolve(worktreePath, directory);
    let children;
    try {
      children = readdirSync(absolute, { withFileTypes: true });
    } catch {
      errors.push(`readdir-failed:${directory}`);
      continue;
    }
    for (const child of children.sort((left, right) => left.name.localeCompare(right.name))) {
      const childPath = join(directory, child.name);
      const metadata = fileMetadata(worktreePath, childPath, true);
      let collapsedClassification: string | null = null;
      if (childPath === ".soverain-dev/clean-main-completion/inventory") {
        collapsedClassification = "collector-owned-state";
      } else if (metadata.type === "directory" && collapseNames.has(child.name)) {
        collapsedClassification = "generated-boundary-inside-retained-root";
      }
      entries.push({ path: childPath, collapsedClassification, ...metadata });
      if (metadata.readError) errors.push(`${metadata.readError}:${childPath}`);
      if (metadata.type === "regular" && metadata.sha256) regularBytesHashed += metadata.size ?? 0;
      if (entries.length >= limit) break;
      if (metadata.type === "directory" && !collapsedClassification && !metadata.escapeRejected) queue.push(childPath);
    }
  }
  return {
    state: errors.length > 0 ? "partial-errors-preserve" : queue.length > 0 ? "partial-limit-preserve" : "complete",
    entries,
    errors,
    limit,
    limitReached: queue.length > 0,
    regularBytesHashed,
  };
}

function processSnapshot(): ProcessSnapshot | null {
  const candidates = [
    resolve(repository, ".soverain-dev/clean-main-completion/checks/process-snapshot-r01.json"),
    resolve(privateRoot, "process-snapshot-local.json"),
  ];
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    return JSON.parse(readFileSync(candidate, "utf8")) as ProcessSnapshot;
  }
  return null;
}

function parsePriorWorktrees(raw: string): Map<string, WorktreeRegistration> {
  return new Map(parseWorktrees(raw).map((row) => [row.path, row]));
}

const capturedAtStart = new Date().toISOString();
const refsAtStartRaw = git(["for-each-ref", "--format=%(objectname) %(refname)"]).stdout;
const worktreesAtStartRaw = git(["worktree", "list", "--porcelain"]).stdout;
const worktrees = parseWorktrees(worktreesAtStartRaw);
const localBranches = forEachRefs(["refs/heads/"]);
const allRefs = parseRefs(refsAtStartRaw);
const frozenMerged = new Set(
  git(["for-each-ref", `--merged=${frozen}`, "--format=%(refname)", "refs/heads/"]).stdout.split("\n").filter(Boolean),
);
const mainMerged = new Set(
  git(["for-each-ref", "--merged=refs/heads/main", "--format=%(refname)", "refs/heads/"]).stdout.split("\n").filter(Boolean),
);
const beforeRefs = parseRefs(readFileSync(resolve(recoveryRoot, "refs-before.refs"), "utf8"));
const beforeWorktreesRaw = readFileSync(resolve(recoveryRoot, "worktrees-before.git-state"), "utf8");
const beforeWorktrees = parsePriorWorktrees(beforeWorktreesRaw);
const worktreeTipOids = readFileSync(resolve(recoveryRoot, "worktree-tips.oids"), "utf8")
  .split("\n")
  .filter(Boolean);
const bundlePath = resolve(recoveryRoot, "complete-20260914.bundle");
const restoredGit = resolve(recoveryRoot, "restored.git");
const bundleHeadsResult = git(["bundle", "list-heads", bundlePath]);
const bundleHeads = parseRefs(bundleHeadsResult.stdout);
const restoredRefs = parseRefs(
  git([`--git-dir=${restoredGit}`, "for-each-ref", "--format=%(objectname) %(refname)"]).stdout,
);
const restoredTipCheck = spawnSync("git", [`--git-dir=${restoredGit}`, "cat-file", "--batch-check=%(objectname) %(objecttype)"], {
  cwd: repository,
  input: `${worktreeTipOids.join("\n")}\n`,
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
});
const restoredTipRows = (restoredTipCheck.stdout ?? "").split("\n").filter(Boolean);
const bundleVerify = git(["bundle", "verify", bundlePath]);
const restoredFsck = git([`--git-dir=${restoredGit}`, "fsck", "--full", "--strict"]);
const processEvidence = processSnapshot();
const processByWorktree = new Map<string, number[]>();
for (const row of processEvidence?.rows ?? []) {
  processByWorktree.set(row.matchedWorktree, [...(processByWorktree.get(row.matchedWorktree) ?? []), row.pid]);
}

const sortedPaths = worktrees.map((row) => row.path).sort((left, right) => right.length - left.length);
const worktreeRows = [];
for (let rowIndex = 0; rowIndex < worktrees.length; rowIndex += 1) {
  const registration = worktrees[rowIndex];
  const path = registration.path;
  const prior = beforeWorktrees.get(path) ?? null;
  const isExternal = path.startsWith("/sessions/") || path.startsWith("/private/tmp/");
  const isPrimary = path === primaryPath;
  const isCleanMain = path === cleanMainPath;
  const isBuilderA = path === builderAPath;
  const parentRegistration = sortedPaths.find(
    (candidate) => candidate !== primaryPath && candidate !== path && path.startsWith(`${candidate}/`),
  ) ?? null;
  let pathState = "missing";
  let rootType = "missing";
  let realPath: string | null = null;
  try {
    const rootStat = lstatSync(path);
    rootType = rootStat.isSymbolicLink() ? "symlink" : rootStat.isDirectory() ? "directory" : "other";
    pathState = "exists";
    if (rootType === "directory") realPath = realpathSync(path);
  } catch {
    pathState = "missing";
  }
  const realPathWithinRepository = realPath === primaryPath || Boolean(realPath?.startsWith(`${primaryPath}/`));
  let scanState = "not-scanned";
  let statusError: string | null = null;
  let unstable = false;
  let statusRaw = "";
  if (pathState === "exists" && rootType === "directory" && !isExternal && realPathWithinRepository) {
    const first = run("git", ["status", "--porcelain=v2", "-z", "--ignored=matching", "--untracked-files=all"], path);
    if (first.status === 0) {
      const second = run("git", ["status", "--porcelain=v2", "-z", "--ignored=matching", "--untracked-files=all"], path);
      statusRaw = second.stdout;
      unstable = first.stdout !== second.stdout;
      scanState = "complete";
    } else {
      scanState = "failed";
      statusError = `git-status-exit-${first.status}`;
    }
  } else if (isExternal) {
    scanState = "external-read-only-registration";
  } else if (rootType === "symlink") {
    scanState = "symlink-root-rejected";
  } else if (pathState === "missing") {
    scanState = "missing-registration";
  } else if (!realPathWithinRepository) {
    scanState = "resolved-escape-rejected";
  }
  const parsed = statusRaw
    ? parseStatus(statusRaw).filter((record) => resolve(path, record.path.replace(/\/$/, "")) !== output)
    : [];
  const ignoredPaths = parsed.filter((record) => record.ignored).map((record) => record.path);
  const rules = scanState === "complete" ? ignoreRules(path, ignoredPaths) : new Map();
  const statuses: StatusRecord[] = parsed.map((record) => {
    let metadata = fileMetadata(path, record.path, !record.ignored);
    const rule = rules.get(record.path);
    const classified = record.ignored ? classifyIgnored(path, record.path, metadata, rule) : null;
    if (classified?.eligibilityEffect === "preserve" && metadata.type === "regular") {
      metadata = fileMetadata(path, record.path, true);
    }
    const retainedInventory = classified?.eligibilityEffect === "preserve" && metadata.type === "directory"
      ? retainedDirectoryInventory(path, record.path)
      : null;
    return {
      ...record,
      metadata,
      ignore: classified
        ? {
            source: rule?.source ?? "unresolved",
            line: rule?.line ?? 0,
            pattern: rule?.pattern ?? "unresolved",
            ...classified,
          }
        : null,
      retainedInventory,
    };
  });
  const counts = {
    staged: statuses.filter((record) => record.staged).length,
    unstaged: statuses.filter((record) => record.unstaged).length,
    unmerged: statuses.filter((record) => record.unmerged).length,
    untracked: statuses.filter((record) => record.untracked).length,
    ignored: statuses.filter((record) => record.ignored).length,
    ignoredPreserve: statuses.filter((record) => record.ignore?.eligibilityEffect === "preserve").length,
    ignoredGeneratedCandidates: statuses.filter((record) => record.ignore?.eligibilityEffect === "generated-candidate").length,
    symlinks: statuses.filter((record) => record.metadata.type === "symlink").length,
    escapeRejected: statuses.filter((record) => record.metadata.escapeRejected).length,
    retainedIgnoredEntries: statuses.reduce((sum, record) => sum + (record.retainedInventory?.entries?.length ?? 0), 0),
    retainedIgnoredInventoryPartial: statuses.filter(
      (record) => record.retainedInventory !== null && record.retainedInventory.state !== "complete" && record.retainedInventory.state !== "covered-by-worktree-registrations",
    ).length,
  };
  const activePids = processByWorktree.get(path) ?? [];
  const headInFrozen = git(["merge-base", "--is-ancestor", registration.head, frozen], repository, [0, 1]).status === 0;
  const preserveReasons: string[] = [];
  if (isPrimary) preserveReasons.push("active-primary-explicit");
  if (isCleanMain) preserveReasons.push("active-clean-main-program");
  if (isBuilderA) preserveReasons.push("builder-a-explicit-preservation");
  if (isExternal) preserveReasons.push("external-registration-read-only");
  if (parentRegistration) preserveReasons.push("nested-worktree");
  if (registration.locked !== null) preserveReasons.push("locked-registration");
  if (scanState === "failed" || scanState === "resolved-escape-rejected" || scanState === "symlink-root-rejected") {
    preserveReasons.push("scan-uncertain");
  }
  if (unstable) preserveReasons.push("status-changed-during-capture");
  if (counts.staged > 0) preserveReasons.push("staged-work");
  if (counts.unstaged > 0) preserveReasons.push("unstaged-work");
  if (counts.unmerged > 0) preserveReasons.push("unmerged-index");
  if (counts.untracked > 0) preserveReasons.push("untracked-work");
  if (counts.ignoredPreserve > 0) preserveReasons.push("retained-ignored-content");
  if (counts.symlinks > 0) preserveReasons.push("dependency-or-state-link");
  if (counts.escapeRejected > 0) preserveReasons.push("path-escape-rejected");
  if (counts.retainedIgnoredInventoryPartial > 0) preserveReasons.push("retained-ignored-inventory-partial");
  if (activePids.length > 0) preserveReasons.push("running-process-cwd-or-argv");
  if (!headInFrozen) preserveReasons.push("head-outside-frozen-integration");
  let decision = "preserve";
  let decisionReason = preserveReasons;
  if (pathState === "missing" && registration.prunable !== null && !isExternal) {
    decision = "prune-registration-candidate";
    decisionReason = ["missing-internal-path", "git-marks-prunable", "recovery-object-verified"];
  } else if (preserveReasons.length === 0 && scanState === "complete" && headInFrozen) {
    decision = "delete-worktree-candidate";
    decisionReason = counts.ignoredGeneratedCandidates > 0
      ? ["clean-integrated", "ignored-content-classified-generated"]
      : ["clean-integrated", "no-unfinished-files"];
  }
  worktreeRows.push({
    ...registration,
    prior: prior ? { head: prior.head, branch: prior.branch } : null,
    addedAfterRecoverySnapshot: prior === null,
    headChangedAfterRecoverySnapshot: prior !== null && prior.head !== registration.head,
    branchChangedAfterRecoverySnapshot: prior !== null && prior.branch !== registration.branch,
    pathState,
    rootType,
    realPath,
    realPathWithinRepository,
    externalReadOnly: isExternal,
    parentRegistration,
    knownOwnership: isPrimary
      ? "active-primary-task"
      : isCleanMain
        ? "clean-main-completion-shared"
        : isBuilderA
          ? "historical-builder-a"
          : "unresolved",
    scanState,
    statusError,
    unstable,
    statusDigest: sha256Bytes(statusRaw),
    counts,
    statuses,
    activePids,
    headInFrozen,
    decision,
    decisionReason,
    capturedAt: new Date().toISOString(),
  });
  if ((rowIndex + 1) % 20 === 0 || rowIndex + 1 === worktrees.length) {
    process.stdout.write(`worktrees ${rowIndex + 1}/${worktrees.length}\n`);
  }
}

const worktreeByBranch = new Map<string, typeof worktreeRows>();
for (const row of worktreeRows) {
  if (!row.branch) continue;
  worktreeByBranch.set(row.branch, [...(worktreeByBranch.get(row.branch) ?? []), row]);
}
const branchRows = [...localBranches.entries()]
  .map(([ref, tip]) => {
    const name = ref.replace(/^refs\/heads\//, "");
    const checkedOut = worktreeByBranch.get(name) ?? [];
    const preserveReasons: string[] = [];
    if (name === "main") preserveReasons.push("canonical-main");
    if (name === "wip/primary-2026-09-12") preserveReasons.push("active-primary-branch");
    if (name === "codex/clean-main-completion-20260914") preserveReasons.push("active-clean-main-branch");
    if (!frozenMerged.has(ref)) preserveReasons.push("tip-outside-frozen-integration");
    if (checkedOut.some((row) => row.decision === "preserve")) preserveReasons.push("preserved-worktree-owner");
    const decision = preserveReasons.length > 0 ? "preserve" : "delete-branch-candidate";
    return {
      name,
      ref,
      tip,
      inFrozenIntegration: frozenMerged.has(ref),
      inMain: mainMerged.has(ref),
      checkedOutWorktrees: checkedOut.map((row) => row.path),
      recoverySnapshotTip: beforeRefs.get(ref) ?? null,
      recoverySnapshotState: !beforeRefs.has(ref) ? "added" : beforeRefs.get(ref) === tip ? "unchanged" : "moved",
      bundleExact: bundleHeads.get(ref) === (beforeRefs.get(ref) ?? tip),
      restoredExact: beforeRefs.has(ref) ? restoredRefs.get(ref) === beforeRefs.get(ref) : null,
      decision,
      decisionReason: preserveReasons.length > 0 ? preserveReasons : ["integrated-tip", "no-preserved-worktree-owner"],
    };
  })
  .sort((left, right) => left.name.localeCompare(right.name));

const currentWorktreePaths = new Set(worktrees.map((row) => row.path));
const removedWorktreesAfterRecovery = [...beforeWorktrees.keys()].filter((path) => !currentWorktreePaths.has(path)).sort();
const refChanges = {
  added: [...allRefs.entries()]
    .filter(([ref]) => !beforeRefs.has(ref))
    .map(([ref, oid]) => ({ ref, oid }))
    .sort((left, right) => left.ref.localeCompare(right.ref)),
  moved: [...allRefs.entries()]
    .filter(([ref, oid]) => beforeRefs.has(ref) && beforeRefs.get(ref) !== oid)
    .map(([ref, oid]) => ({ ref, before: beforeRefs.get(ref), now: oid }))
    .sort((left, right) => left.ref.localeCompare(right.ref)),
  deleted: [...beforeRefs.entries()]
    .filter(([ref]) => !allRefs.has(ref))
    .map(([ref, oid]) => ({ ref, oid }))
    .sort((left, right) => left.ref.localeCompare(right.ref)),
};
const frozenCommit = git(["rev-parse", frozen]).stdout.trim();
const frozenTree = git(["rev-parse", `${frozen}^{tree}`]).stdout.trim();
const restoredFrozenTree = git([`--git-dir=${restoredGit}`, "rev-parse", `${expectedFrozenCommit}^{tree}`]).stdout.trim();
const bundleWorktreeHeads = [...bundleHeads.keys()].filter(
  (name) => name === "HEAD" || name === "main-worktree/HEAD" || /^worktrees\/.+\/HEAD$/.test(name),
);
const recordedRefsExactInBundle = [...beforeRefs].filter(([ref, oid]) => bundleHeads.get(ref) === oid).length;
const recordedRefsExactInRestored = [...beforeRefs].filter(([ref, oid]) => restoredRefs.get(ref) === oid).length;
const bundleTipOids = new Set(bundleWorktreeHeads.map((name) => bundleHeads.get(name) ?? ""));
const distinctTipsRepresentedByBundleHeads = worktreeTipOids.filter((oid) => bundleTipOids.has(oid)).length;
const restoredTipsExisting = restoredTipRows.filter((row) => !row.endsWith(" missing") && row.split(" ")[1] === "commit").length;
const refsAtEndRaw = git(["for-each-ref", "--format=%(objectname) %(refname)"]).stdout;
const worktreesAtEndRaw = git(["worktree", "list", "--porcelain"]).stdout;
if (refsAtEndRaw !== refsAtStartRaw || worktreesAtEndRaw !== worktreesAtStartRaw) {
  throw new Error("repository-refs-or-worktree-registrations-moved-during-capture");
}

const retainedManifestRelative = ".soverain-dev/clean-main-completion/inventory/retained-ignored-files.jsonl";
const retainedManifestPath = resolve(repository, retainedManifestRelative);
const retainedManifestLines: string[] = [];
let retainedManifestLine = 1;
for (const worktree of worktreeRows) {
  for (const status of worktree.statuses) {
    const retained = status.retainedInventory;
    if (!retained) continue;
    const entries = retained.entries ?? [];
    const manifestId = sha256Bytes(`${worktree.path}\0${status.path}`).slice(0, 24);
    const start = retainedManifestLine;
    const encodedEntries = entries.map((entry) => JSON.stringify({ manifestId, worktree: worktree.path, ignoredRoot: status.path, ...entry }));
    retainedManifestLines.push(...encodedEntries);
    retainedManifestLine += encodedEntries.length;
    status.retainedInventory = {
      state: retained.state,
      entryCount: entries.length,
      manifestId,
      manifestStartLine: entries.length > 0 ? start : 0,
      manifestEndLine: entries.length > 0 ? retainedManifestLine - 1 : 0,
      entriesSha256: sha256Bytes(`${entries.map((entry) => JSON.stringify(entry)).join("\n")}\n`),
      privateManifest: retainedManifestRelative,
      errors: retained.errors,
      limit: retained.limit,
      limitReached: retained.limitReached,
      regularBytesHashed: retained.regularBytesHashed,
    };
  }
}
const retainedManifestBytes = `${retainedManifestLines.join("\n")}${retainedManifestLines.length > 0 ? "\n" : ""}`;

const inventory = {
  schema: "soverain/recovery-inventory@1",
  capturedAtStart,
  capturedAtEnd: new Date().toISOString(),
  repository,
  advisoryOnly: true,
  baseline: {
    main: localBranches.get("refs/heads/main") ?? null,
    frozenCommit,
    frozenTree,
    expectedFrozenCommit,
    expectedFrozenTree,
  },
  counts: {
    currentRefs: allRefs.size,
    currentLocalBranches: localBranches.size,
    branchesOutsideFrozenIntegration: branchRows.filter((row) => !row.inFrozenIntegration).length,
    branchPreserve: branchRows.filter((row) => row.decision === "preserve").length,
    branchDeleteCandidates: branchRows.filter((row) => row.decision === "delete-branch-candidate").length,
    worktrees: worktreeRows.length,
    worktreePreserve: worktreeRows.filter((row) => row.decision === "preserve").length,
    worktreeDeleteCandidates: worktreeRows.filter((row) => row.decision === "delete-worktree-candidate").length,
    pruneRegistrationCandidates: worktreeRows.filter((row) => row.decision === "prune-registration-candidate").length,
    worktreeStagedFiles: worktreeRows.reduce((sum, row) => sum + row.counts.staged, 0),
    worktreeUnstagedFiles: worktreeRows.reduce((sum, row) => sum + row.counts.unstaged, 0),
    worktreeUnmergedFiles: worktreeRows.reduce((sum, row) => sum + row.counts.unmerged, 0),
    worktreeUntrackedFiles: worktreeRows.reduce((sum, row) => sum + row.counts.untracked, 0),
    worktreeIgnoredEntries: worktreeRows.reduce((sum, row) => sum + row.counts.ignored, 0),
    retainedIgnoredEntries: worktreeRows.reduce((sum, row) => sum + row.counts.retainedIgnoredEntries, 0),
    retainedIgnoredInventoryPartial: worktreeRows.reduce((sum, row) => sum + row.counts.retainedIgnoredInventoryPartial, 0),
    removedWorktreesAfterRecovery: removedWorktreesAfterRecovery.length,
  },
  recovery: {
    bundle: {
      path: bundlePath,
      sha256: sha256File(bundlePath),
      expectedSha256: expectedBundleSha256,
      digestMatches: sha256File(bundlePath) === expectedBundleSha256,
      verifyExit: bundleVerify.status,
      headCount: bundleHeads.size,
      worktreeHeadCount: bundleWorktreeHeads.length,
      recordedRefsExact: recordedRefsExactInBundle,
      recordedRefCount: beforeRefs.size,
      distinctRecordedTipsRepresentedByWorktreeHeads: distinctTipsRepresentedByBundleHeads,
      distinctRecordedTipCount: worktreeTipOids.length,
    },
    restored: {
      gitDir: restoredGit,
      fsckExit: restoredFsck.status,
      fsckStdoutSha256: sha256Bytes(restoredFsck.stdout),
      fsckStderrSha256: sha256Bytes(restoredFsck.stderr),
      refCount: restoredRefs.size,
      recordedRefsExact: recordedRefsExactInRestored,
      recordedRefCount: beforeRefs.size,
      extraRefs: [...restoredRefs.keys()].filter((ref) => !beforeRefs.has(ref)).sort(),
      distinctRecordedTipsExisting: restoredTipsExisting,
      distinctRecordedTipCount: worktreeTipOids.length,
      frozenTree: restoredFrozenTree,
      frozenTreeMatches: restoredFrozenTree === expectedFrozenTree,
    },
    sourceDigests: {
      refsBefore: sha256File(resolve(recoveryRoot, "refs-before.refs")),
      worktreeTips: sha256File(resolve(recoveryRoot, "worktree-tips.oids")),
      worktreesBefore: sha256File(resolve(recoveryRoot, "worktrees-before.git-state")),
      bundleVerification: sha256File(resolve(recoveryRoot, "bundle-verification.git-state")),
      restorationFsck: sha256File(resolve(recoveryRoot, "restoration-fsck.git-state")),
    },
  },
  processEvidence: processEvidence ?? { unavailable: true },
  refChangesAfterRecovery: refChanges,
  worktreeChangesAfterRecovery: {
    added: worktreeRows.filter((row) => row.addedAfterRecoverySnapshot).map((row) => row.path),
    removed: removedWorktreesAfterRecovery,
    headChanged: worktreeRows.filter((row) => row.headChangedAfterRecoverySnapshot).map((row) => row.path),
    branchChanged: worktreeRows.filter((row) => row.branchChangedAfterRecoverySnapshot).map((row) => row.path),
  },
  retainedIgnoredManifest: {
    path: retainedManifestRelative,
    sha256: sha256Bytes(retainedManifestBytes),
    rows: retainedManifestLines.length,
    format: "json-lines",
  },
  branches: branchRows,
  worktrees: worktreeRows,
};

mkdirSync(dirname(output), { recursive: true });
mkdirSync(privateRoot, { recursive: true });
writeFileSync(retainedManifestPath, retainedManifestBytes, { mode: 0o600 });
writeFileSync(output, `${JSON.stringify(inventory, null, 2)}\n`);
writeFileSync(
  resolve(privateRoot, "capture-summary.json"),
  `${JSON.stringify({ capturedAtStart, capturedAtEnd: inventory.capturedAtEnd, counts: inventory.counts }, null, 2)}\n`,
  { mode: 0o600 },
);
process.stdout.write(`${JSON.stringify({ output, counts: inventory.counts, recovery: inventory.recovery }, null, 2)}\n`);
