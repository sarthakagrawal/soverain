#!/usr/bin/env bun

import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const PRODUCTION_ROOT = "/Users/atlantic-01/dev/soverain2/.worktrees/clean-main";
const DEFINITION_RELATIVE = "reviews/clean-main/completion/approved-20260914/signing/governance-phase-one.transaction.json";
const PROGRAM_RELATIVE = "reviews/clean-main/completion/approved-20260914/signing/governance-phase-one.ts";
const SIGNING_PACKET_PREFIX = "reviews/clean-main/completion/approved-20260914/signing";
const STATE_RELATIVE = ".soverain-dev/clean-main-completion/approved-20260914/signing";
const MANIFEST_RELATIVE = `${STATE_RELATIVE}/governance-phase-one.execution-manifest.json`;
const MANIFEST_DIGEST_RELATIVE = `${STATE_RELATIVE}/governance-phase-one.execution-manifest.sha256`;
const RECEIPT_RELATIVE = `${STATE_RELATIVE}/governance-phase-one.execution-receipt.json`;

type CommandResult = {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
};

type FileDescriptor = {
  readonly commit: string;
  readonly mode: string;
  readonly blob: string;
  readonly sha256: string;
  readonly size: number;
};

type CandidateDescriptor = {
  readonly mode: string;
  readonly sha256: string;
  readonly size: number;
  readonly source: string;
};

type TransactionEntry = {
  readonly path: string;
  readonly operation: "add" | "modify";
  readonly classification: "governance";
  readonly route: "direct-human";
  readonly base: FileDescriptor | null;
  readonly candidate: CandidateDescriptor;
};

type ArtifactDescriptor = {
  readonly path: string;
  readonly sha256: string;
};

type LocalFileDescriptor = ArtifactDescriptor & {
  readonly mode: string;
  readonly size: number;
};

export type TaskStateSnapshot = {
  readonly taskIdAbsent: boolean;
  readonly taskFailedAbsent: boolean;
  readonly taskDatabase: LocalFileDescriptor | null;
  readonly taskStatus: LocalFileDescriptor | null;
  readonly taskStatusCanonicalSha256: string | null;
  readonly taskStatusGeneratedAt: string | null;
  readonly prerequisiteValidated: boolean;
};

type TransactionDefinition = {
  readonly schema: string;
  readonly status: string;
  readonly expectedRoot: string;
  readonly expectedBranch: string;
  readonly minimumRecordCommit: string;
  readonly targetPreimageAnchor: string;
  readonly preparationValiditySeconds: number;
  readonly publicArtifacts: Readonly<Record<string, ArtifactDescriptor>>;
  readonly privateEvidence: Readonly<Record<string, ArtifactDescriptor>>;
  readonly union: {
    readonly schema: string;
    readonly counts: Readonly<Record<string, number>>;
    readonly payloadSha256: string;
  };
  readonly policy: {
    readonly protectedManifestPath: string;
    readonly signerPolicyPath: string;
    readonly allowedSignersPath: string;
    readonly classifierPath: string;
    readonly allowedPrincipal: string;
    readonly requiredKeyType: string;
    readonly allowedKeyFingerprint: string;
    readonly gitSignatureNamespace: string;
  };
  readonly hooks: {
    readonly configuredPath: string;
    readonly required: readonly string[];
    readonly taskIdMustBeAbsent: boolean;
    readonly taskFailedMustBeAbsent: boolean;
  };
  readonly runtime: {
    readonly bunPath: string;
    readonly version: string;
    readonly sha256: string;
  };
  readonly commit: {
    readonly subject: string;
    readonly author: {
      readonly name: string;
      readonly email: string;
    };
    readonly staticTrailers: Readonly<Record<string, string>>;
  };
  readonly phaseOne: {
    readonly count: number;
    readonly entries: readonly TransactionEntry[];
  };
  readonly held: {
    readonly protectedAndOrdinaryCount: number;
    readonly protectedAndOrdinaryPaths: readonly string[];
    readonly finalGovernanceTest: string;
  };
};

type Snapshot = {
  readonly schema: "soverain/direct-human-governance-snapshot@1";
  readonly root: string;
  readonly branch: string;
  readonly recordCheckpoint: string;
  readonly recordTree: string;
  readonly definition: ArtifactDescriptor & { readonly mode: string; readonly blob: string };
  readonly program: ArtifactDescriptor & { readonly mode: string; readonly blob: string };
  readonly signingPacketFiles: readonly (ArtifactDescriptor & { readonly mode: string; readonly blob: string })[];
  readonly approvedArtifacts: readonly ArtifactDescriptor[];
  readonly privateEvidence: readonly ArtifactDescriptor[];
  readonly policyFiles: readonly (ArtifactDescriptor & { readonly mode: string; readonly blob: string })[];
  readonly allowedSigner: {
    readonly principal: string;
    readonly keyType: string;
    readonly publicKey: string;
    readonly fingerprint: string;
  };
  readonly protectedManifestDigest: string;
  readonly hookPath: string;
  readonly hookFiles: readonly (ArtifactDescriptor & { readonly mode: string; readonly blob: string })[];
  readonly runtime: TransactionDefinition["runtime"];
  readonly taskState: TaskStateSnapshot;
  readonly preimageDigest: string;
  readonly candidatePayloadDigest: string;
  readonly entries: readonly TransactionEntry[];
  readonly held: TransactionDefinition["held"];
};

type ExecutionManifest = Omit<Snapshot, "schema"> & {
  readonly schema: "soverain/direct-human-governance-execution-manifest@1";
  readonly status: "prepared-unexecuted";
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly nonce: string;
};

type TransactionOptions = {
  readonly root: string;
  readonly definitionPath: string;
  readonly manifestPath: string;
  readonly manifestDigestPath: string;
  readonly receiptPath: string;
  readonly fixture: boolean;
};

type ExecuteOptions = TransactionOptions & {
};

function invariant(condition: unknown, code: string): asserts condition {
  if (!condition) throw new Error(code);
}

function sha256Bytes(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function sha256File(path: string): string {
  return sha256Bytes(readFileSync(path));
}

function gitBlob(bytes: Uint8Array): string {
  const header = Buffer.from(`blob ${bytes.byteLength}\0`);
  return createHash("sha1").update(header).update(bytes).digest("hex");
}

function normalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => [key, normalize(child)]));
  }
  return value;
}

function stableJson(value: unknown): string {
  return `${JSON.stringify(normalize(value), null, 2)}\n`;
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

function run(command: string, args: readonly string[], options: { readonly cwd: string; readonly env?: NodeJS.ProcessEnv; readonly stdin?: "inherit" } ): CommandResult {
  const result = spawnSync(command, [...args], {
    cwd: options.cwd,
    encoding: "utf8",
    env: options.env ?? process.env,
    stdio: [options.stdin ?? "ignore", "pipe", "pipe"],
    timeout: 600_000,
  });
  return {
    status: result.status ?? 255,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

function runGit(root: string, args: readonly string[], env?: NodeJS.ProcessEnv): CommandResult {
  return run("git", ["-C", root, ...args], { cwd: root, env: env ?? isolatedGitEnvironment() });
}

function gitText(root: string, args: readonly string[]): string {
  const result = runGit(root, args);
  invariant(result.status === 0, `git:${args[0]}:${result.stderr.trim() || result.stdout.trim()}`);
  return result.stdout.trim();
}

function validateRelative(path: string): void {
  invariant(path.length > 0, "path:empty");
  invariant(!isAbsolute(path), `path:absolute:${path}`);
  invariant(!path.includes("\\"), `path:backslash:${path}`);
  invariant(!path.includes("\0"), `path:nul:${path}`);
  const parts = path.split("/");
  invariant(parts.every((part) => part.length > 0 && part !== "." && part !== ".."), `path:component:${path}`);
  invariant(parts[0] !== ".git", `path:git:${path}`);
}

function contained(root: string, relativePath: string): string {
  validateRelative(relativePath);
  const absolute = resolve(root, relativePath);
  invariant(absolute.startsWith(`${root}${sep}`), `path:escape:${relativePath}`);
  return absolute;
}

function checkComponents(root: string, relativePath: string, finalMayBeAbsent = false): string {
  const absolute = contained(root, relativePath);
  let current = root;
  const parts = relativePath.split("/");
  for (let index = 0; index < parts.length; index += 1) {
    current = join(current, parts[index] ?? "");
    const final = index === parts.length - 1;
    if (!existsSync(current)) {
      invariant(final && finalMayBeAbsent, `path:missing:${relativePath}`);
      break;
    }
    const metadata = lstatSync(current);
    invariant(!metadata.isSymbolicLink(), `path:symlink:${relativePath}`);
    if (!final) invariant(metadata.isDirectory(), `path:parent:${relativePath}`);
    if (final) invariant(metadata.isFile(), `path:file:${relativePath}`);
  }
  return absolute;
}

function ensureDirectoryChain(root: string, relativePath: string): string {
  validateRelative(relativePath);
  let current = root;
  for (const part of relativePath.split("/")) {
    current = join(current, part);
    if (!existsSync(current)) mkdirSync(current, { mode: 0o700 });
    const metadata = lstatSync(current);
    invariant(metadata.isDirectory() && !metadata.isSymbolicLink(), `directory:unsafe:${relativePath}`);
  }
  return current;
}

function assertOptionPaths(options: TransactionOptions): void {
  invariant(options.definitionPath === join(options.root, DEFINITION_RELATIVE), "options:definition-path");
  invariant(options.manifestPath === join(options.root, MANIFEST_RELATIVE), "options:manifest-path");
  invariant(options.manifestDigestPath === join(options.root, MANIFEST_DIGEST_RELATIVE), "options:manifest-digest-path");
  invariant(options.receiptPath === join(options.root, RECEIPT_RELATIVE), "options:receipt-path");
}

function worktreeMode(path: string): string {
  return (statSync(path).mode & 0o111) === 0 ? "100644" : "100755";
}

function treeEntry(root: string, ref: string, relativePath: string): { readonly mode: string; readonly blob: string } | null {
  const result = runGit(root, ["ls-tree", "-z", ref, "--", relativePath]);
  invariant(result.status === 0, `tree:read:${relativePath}`);
  if (result.stdout.length === 0) return null;
  const match = /^(\d+) blob ([0-9a-f]{40})\t/.exec(result.stdout);
  invariant(match, `tree:entry:${relativePath}`);
  return { mode: match[1] ?? "", blob: match[2] ?? "" };
}

function trackedDescriptor(root: string, ref: string, relativePath: string): ArtifactDescriptor & { readonly mode: string; readonly blob: string } {
  const entry = treeEntry(root, ref, relativePath);
  invariant(entry, `tracked:absent:${relativePath}`);
  const absolute = checkComponents(root, relativePath);
  const bytes = readFileSync(absolute);
  invariant(worktreeMode(absolute) === entry.mode, `tracked:mode:${relativePath}`);
  invariant(gitBlob(bytes) === entry.blob, `tracked:blob:${relativePath}`);
  return { path: relativePath, sha256: sha256Bytes(bytes), mode: entry.mode, blob: entry.blob };
}

function artifactDescriptor(root: string, descriptor: ArtifactDescriptor): ArtifactDescriptor {
  const absolute = checkComponents(root, descriptor.path);
  const actual = sha256File(absolute);
  invariant(actual === descriptor.sha256, `artifact:digest:${descriptor.path}`);
  return descriptor;
}

function localFileDescriptor(root: string, relativePath: string): LocalFileDescriptor | null {
  const absolute = contained(root, relativePath);
  if (!existsSync(absolute)) return null;
  checkComponents(root, relativePath);
  const metadata = statSync(absolute);
  return {
    path: relativePath,
    sha256: sha256File(absolute),
    mode: worktreeMode(absolute),
    size: metadata.size,
  };
}

const GENERATED_STATUS_PREFIX = "> Generated: ";
const CANONICAL_GENERATED_TIMESTAMP = "2000-01-01T00:00:00.000Z";

export function inspectGeneratedTaskStatus(value: Uint8Array | string): { readonly generatedAt: string; readonly canonicalSha256: string; readonly size: number } {
  const bytes = typeof value === "string" ? Buffer.from(value, "utf8") : Buffer.from(value);
  const lineStarts = [0];
  for (let index = 0; index < bytes.byteLength; index += 1) {
    if (bytes[index] === 0x0a) lineStarts.push(index + 1);
  }
  const marker = Buffer.from("> Generated", "ascii");
  const generatedIndexes = lineStarts.flatMap((start, index) => bytes.subarray(start, start + marker.byteLength).equals(marker) ? [index] : []);
  invariant(generatedIndexes.length === 1, "task-status:generated-count");
  invariant(generatedIndexes[0] === 2, "task-status:generated-position");
  const lineStart = lineStarts[2] ?? -1;
  const nextLine = bytes.indexOf(0x0a, lineStart);
  const lineEnd = nextLine === -1 ? bytes.byteLength : nextLine;
  const line = bytes.subarray(lineStart, lineEnd);
  invariant(line.every((byte) => byte <= 0x7f), "task-status:generated-ascii");
  const match = /^> Generated: (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)$/.exec(line.toString("ascii"));
  invariant(match, "task-status:generated-format");
  const generatedAt = match[1] ?? "";
  const milliseconds = Date.parse(generatedAt);
  invariant(Number.isFinite(milliseconds) && new Date(milliseconds).toISOString() === generatedAt, "task-status:generated-value");
  const timestampStart = lineStart + Buffer.byteLength(GENERATED_STATUS_PREFIX);
  const canonical = Buffer.concat([
    bytes.subarray(0, timestampStart),
    Buffer.from(CANONICAL_GENERATED_TIMESTAMP, "ascii"),
    bytes.subarray(lineEnd),
  ]);
  return { generatedAt, canonicalSha256: sha256Bytes(canonical), size: bytes.byteLength };
}

function assertGeneratedTaskStatus(root: string, state: TaskStateSnapshot, code: string): void {
  const current = localFileDescriptor(root, "TASK_STATUS.md");
  invariant(current && state.taskStatus, `${code}:missing`);
  invariant(current.path === state.taskStatus.path, `${code}:path`);
  invariant(current.mode === state.taskStatus.mode, `${code}:mode`);
  invariant(current.size === state.taskStatus.size, `${code}:size`);
  const inspected = inspectGeneratedTaskStatus(readFileSync(contained(root, "TASK_STATUS.md")));
  invariant(inspected.canonicalSha256 === state.taskStatusCanonicalSha256, `${code}:content`);
}

async function generateTaskStatusReadOnly(root: string, database: LocalFileDescriptor): Promise<Buffer> {
  const databasePath = checkComponents(root, database.path);
  const generatorPath = checkComponents(root, "subagent/generate-plan.ts");
  const generator = await import(`${pathToFileURL(generatorPath).href}?task-state=${sha256File(generatorPath)}`) as {
    generateDevelopmentPlan: (database: unknown) => string;
  };
  const sqliteModule = "bun:sqlite";
  const sqlite = await import(sqliteModule) as { Database: new (path: string, options: { readonly: boolean }) => { close: (throwOnError?: boolean) => void } };
  const opened = new sqlite.Database(databasePath, { readonly: true });
  try {
    return Buffer.from(generator.generateDevelopmentPlan(opened), "utf8");
  } finally {
    opened.close(false);
  }
}

export async function captureValidatedTaskState(root: string): Promise<TaskStateSnapshot> {
  const taskDatabase = localFileDescriptor(root, "subagent_tasks.sqlite");
  const taskStatus = localFileDescriptor(root, "TASK_STATUS.md");
  const taskIdAbsent = !existsSync(join(root, ".task-id"));
  const taskFailedAbsent = !existsSync(join(root, ".task-failed"));
  if (!taskDatabase) {
    return {
      taskIdAbsent,
      taskFailedAbsent,
      taskDatabase,
      taskStatus,
      taskStatusCanonicalSha256: null,
      taskStatusGeneratedAt: null,
      prerequisiteValidated: true,
    };
  }
  invariant(taskStatus, "task-state:status-required");
  const current = inspectGeneratedTaskStatus(readFileSync(contained(root, taskStatus.path)));
  const generated = inspectGeneratedTaskStatus(await generateTaskStatusReadOnly(root, taskDatabase));
  invariant(current.canonicalSha256 === generated.canonicalSha256, "task-state:status-not-generated");
  invariant(sameLocalFile(localFileDescriptor(root, taskDatabase.path), taskDatabase), "task-state:database-read-mutated");
  invariant(sameLocalFile(localFileDescriptor(root, taskStatus.path), taskStatus), "task-state:status-read-mutated");
  return {
    taskIdAbsent,
    taskFailedAbsent,
    taskDatabase,
    taskStatus,
    taskStatusCanonicalSha256: current.canonicalSha256,
    taskStatusGeneratedAt: current.generatedAt,
    prerequisiteValidated: true,
  };
}

function sorted(values: readonly string[]): readonly string[] {
  return [...values].sort((a, b) => a.localeCompare(b));
}

function parseNul(value: string): readonly string[] {
  return value.split("\0").filter(Boolean);
}

function listTracked(root: string, prefix: string): readonly string[] {
  const result = runGit(root, ["ls-files", "-z", "--", prefix]);
  invariant(result.status === 0, `tracked:list:${prefix}`);
  return sorted(parseNul(result.stdout));
}

function fingerprint(publicKey: string): string {
  const fields = publicKey.trim().split(/\s+/);
  invariant(fields.length >= 2, "signer:public-format");
  const blob = Buffer.from(fields[1] ?? "", "base64");
  invariant(blob.length > 0, "signer:public-empty");
  return `SHA256:${createHash("sha256").update(blob).digest("base64").replace(/=+$/, "")}`;
}

function allowedSigner(root: string, definition: TransactionDefinition): Snapshot["allowedSigner"] {
  const path = checkComponents(root, definition.policy.allowedSignersPath);
  const rows = readFileSync(path, "utf8").split(/\r?\n/).map((row) => row.trim()).filter((row) => row && !row.startsWith("#"));
  const matches = rows.map((row) => row.split(/\s+/)).filter((fields) => fields[0] === definition.policy.allowedPrincipal);
  invariant(matches.length === 1, "signer:principal-count");
  const fields = matches[0] ?? [];
  invariant(fields.length >= 3, "signer:allowlist-format");
  invariant(fields[1] === definition.policy.requiredKeyType, "signer:key-type");
  const publicKey = `${fields[1]} ${fields[2]}`;
  const actualFingerprint = fingerprint(publicKey);
  invariant(actualFingerprint === definition.policy.allowedKeyFingerprint, "signer:fingerprint");
  return {
    principal: definition.policy.allowedPrincipal,
    keyType: definition.policy.requiredKeyType,
    publicKey,
    fingerprint: actualFingerprint,
  };
}

function isolatedGitEnvironment(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = { ...process.env };
  const exact = new Set([
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_COMMON_DIR",
    "GIT_PREFIX",
    "GIT_CONFIG_COUNT",
    "GIT_CONFIG_PARAMETERS",
    "GIT_EXEC_PATH",
    "GIT_TEMPLATE_DIR",
    "GIT_SSH",
    "GIT_SSH_COMMAND",
    "GIT_SSH_VARIANT",
    "GIT_NAMESPACE",
    "GIT_SHALLOW_FILE",
    "GIT_GRAFT_FILE",
    "GIT_REPLACE_REF_BASE",
  ]);
  for (const key of Object.keys(environment)) {
    if (exact.has(key) || /^GIT_CONFIG_(KEY|VALUE)_\d+$/.test(key)) delete environment[key];
  }
  return {
    ...environment,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_OPTIONAL_LOCKS: "0",
    GIT_NO_REPLACE_OBJECTS: "1",
    LC_ALL: "C",
    ...extra,
  };
}

function isolateProcessGit(fixture: boolean): void {
  const exact = new Set([
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_COMMON_DIR",
    "GIT_PREFIX",
    "GIT_CONFIG_COUNT",
    "GIT_CONFIG_PARAMETERS",
    "GIT_EXEC_PATH",
    "GIT_TEMPLATE_DIR",
    "GIT_SSH",
    "GIT_SSH_COMMAND",
    "GIT_SSH_VARIANT",
    "GIT_NAMESPACE",
    "GIT_SHALLOW_FILE",
    "GIT_GRAFT_FILE",
    "GIT_REPLACE_REF_BASE",
  ]);
  for (const key of Object.keys(process.env)) {
    if (exact.has(key) || /^GIT_CONFIG_(KEY|VALUE)_\d+$/.test(key) || (!fixture && /^GIT_TRACE/.test(key))) delete process.env[key];
  }
  process.env.GIT_CONFIG_NOSYSTEM = "1";
  process.env.GIT_CONFIG_GLOBAL = "/dev/null";
  process.env.GIT_OPTIONAL_LOCKS = "0";
  process.env.GIT_NO_REPLACE_OBJECTS = "1";
  process.env.LC_ALL = "C";
}

function assertGitState(root: string, definition: TransactionDefinition, expectedHead?: string): { readonly head: string; readonly tree: string; readonly branch: string } {
  invariant(realpathSync(root) === root, "root:identity");
  invariant(definition.expectedRoot === PRODUCTION_ROOT, "root:definition");
  const branch = gitText(root, ["symbolic-ref", "--short", "HEAD"]);
  invariant(branch === definition.expectedBranch, `branch:${branch}`);
  const head = gitText(root, ["rev-parse", "HEAD"]);
  if (expectedHead) invariant(head === expectedHead, `head:${head}`);
  const ancestor = runGit(root, ["merge-base", "--is-ancestor", definition.minimumRecordCommit, head]);
  invariant(ancestor.status === 0, "head:minimum-record");
  const preimageAncestor = runGit(root, ["merge-base", "--is-ancestor", definition.targetPreimageAnchor, head]);
  invariant(preimageAncestor.status === 0, "head:preimage-anchor");
  const status = runGit(root, ["status", "--porcelain=v1", "-z", "--untracked-files=no"]);
  invariant(status.status === 0 && status.stdout.length === 0, "worktree:tracked-dirty");
  const staged = runGit(root, ["diff", "--cached", "--quiet", "--"]);
  invariant(staged.status === 0, "index:dirty");
  const unstaged = runGit(root, ["diff", "--quiet", "--"]);
  invariant(unstaged.status === 0, "worktree:dirty");
  for (const state of ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "BISECT_LOG"]) {
    const path = gitText(root, ["rev-parse", "--git-path", state]);
    invariant(!existsSync(resolve(root, path)), `git:operation:${state}`);
  }
  const tree = gitText(root, ["rev-parse", "HEAD^{tree}"]);
  return { head, tree, branch };
}

function projectEntry(entry: TransactionEntry): TransactionEntry {
  return {
    path: entry.path,
    operation: entry.operation,
    classification: entry.classification,
    route: entry.route,
    base: entry.base,
    candidate: entry.candidate,
  };
}

function assertUnion(root: string, definition: TransactionDefinition): void {
  const unionArtifact = definition.publicArtifacts.heldUnion;
  invariant(unionArtifact, "union:artifact");
  const union = readJson<any>(contained(root, unionArtifact.path));
  invariant(union.schema === definition.union.schema, "union:schema");
  invariant(stableJson(union.counts) === stableJson(definition.union.counts), "union:counts");
  invariant(union.payloadSha256 === definition.union.payloadSha256, "union:payload");
  invariant(Array.isArray(union.entries), "union:entries");
  const selected = union.entries.filter((entry: any) => entry.classification === "governance" && entry.path !== definition.held.finalGovernanceTest).map(projectEntry);
  invariant(stableJson(selected) === stableJson(definition.phaseOne.entries), "union:phase-one");
  const held = union.entries.filter((entry: any) => entry.classification === "protected" || entry.classification === "ordinary").map((entry: any) => entry.path);
  invariant(stableJson(held) === stableJson(definition.held.protectedAndOrdinaryPaths), "union:held-paths");
  invariant(held.length === definition.held.protectedAndOrdinaryCount, "union:held-count");
  const final = union.entries.filter((entry: any) => entry.path === definition.held.finalGovernanceTest);
  invariant(final.length === 1 && final[0].classification === "governance", "union:final-governance-test");
}

function assertDefinition(definition: TransactionDefinition): void {
  invariant(definition.schema === "soverain/direct-human-governance-transaction-definition@1", "definition:schema");
  invariant(definition.status === "approved-preparation-unexecuted", "definition:status");
  invariant(definition.phaseOne.count === 11, "definition:phase-count");
  invariant(definition.phaseOne.entries.length === 11, "definition:entry-count");
  invariant(definition.held.protectedAndOrdinaryCount === 43, "definition:held-count");
  invariant(definition.held.protectedAndOrdinaryPaths.length === 43, "definition:held-path-count");
  invariant(definition.preparationValiditySeconds === 86_400, "definition:validity");
  invariant(definition.policy.gitSignatureNamespace === "git", "definition:git-namespace");
  invariant(definition.commit.author.name === "Codex Orchestrator", "definition:author-name");
  invariant(definition.commit.author.email === "codex-orchestrator@soverain.invalid", "definition:author-email");
  invariant(definition.runtime.bunPath === "/Users/atlantic-01/.bun/bin/bun", "definition:bun-path");
  const paths = definition.phaseOne.entries.map((entry) => entry.path);
  invariant(new Set(paths).size === paths.length, "definition:duplicate-path");
  invariant(stableJson(paths) === stableJson(sorted(paths)), "definition:path-order");
  invariant(!paths.includes(definition.held.finalGovernanceTest), "definition:final-test-in-phase");
  invariant(paths.every((path) => !definition.held.protectedAndOrdinaryPaths.includes(path)), "definition:held-in-phase");
  for (const entry of definition.phaseOne.entries) {
    validateRelative(entry.path);
    validateRelative(entry.candidate.source);
    invariant(entry.classification === "governance" && entry.route === "direct-human", `definition:route:${entry.path}`);
    invariant(entry.operation === "add" || entry.operation === "modify", `definition:operation:${entry.path}`);
    invariant(entry.candidate.mode === "100644" || entry.candidate.mode === "100755", `definition:candidate-mode:${entry.path}`);
    invariant(/^[0-9a-f]{64}$/.test(entry.candidate.sha256), `definition:candidate-digest:${entry.path}`);
    if (entry.operation === "add") invariant(entry.base === null, `definition:add-base:${entry.path}`);
    if (entry.operation === "modify") invariant(entry.base !== null, `definition:modify-base:${entry.path}`);
  }
}

async function buildSnapshot(options: TransactionOptions, definition: TransactionDefinition, expectedHead?: string): Promise<Snapshot> {
  const { root } = options;
  if (options.fixture) {
    const ownerRoot = dirname(root);
    invariant(ownerRoot.startsWith("/private/tmp/soverain-r03d-"), "root:fixture-prefix");
    invariant(root === join(ownerRoot, "repo"), "root:fixture-layout");
    invariant(realpathSync(ownerRoot) === ownerRoot, "root:fixture-identity");
    const ownerMetadata = lstatSync(ownerRoot);
    invariant(ownerMetadata.isDirectory() && !ownerMetadata.isSymbolicLink(), "root:fixture-directory");
    invariant((ownerMetadata.mode & 0o777) === 0o700, "root:fixture-mode");
    invariant(process.env.TMPDIR === join(ownerRoot, "tmp"), "root:tmpdir");
    invariant(process.env.TMP === join(ownerRoot, "tmp"), "root:tmp");
    invariant(process.env.TEMP === join(ownerRoot, "tmp"), "root:temp");
    invariant(process.env.GIT_CEILING_DIRECTORIES === ownerRoot, "root:git-ceiling");
    const temporaryMetadata = lstatSync(join(ownerRoot, "tmp"));
    invariant(temporaryMetadata.isDirectory() && !temporaryMetadata.isSymbolicLink(), "root:temporary-directory");
    invariant((temporaryMetadata.mode & 0o777) === 0o700, "root:temporary-mode");
    const discovery = runGit(ownerRoot, ["rev-parse", "--show-toplevel"]);
    invariant(discovery.status !== 0, "root:git-discovery");
  } else {
    invariant(root === PRODUCTION_ROOT, "root:production");
  }
  assertDefinition(definition);
  const gitState = assertGitState(root, definition, expectedHead);
  const definitionRelative = relative(root, options.definitionPath).split(sep).join("/");
  invariant(definitionRelative === DEFINITION_RELATIVE, "definition:path");
  const definitionDescriptor = trackedDescriptor(root, gitState.head, definitionRelative);
  const programDescriptor = trackedDescriptor(root, gitState.head, PROGRAM_RELATIVE);
  const approvedArtifacts = Object.values(definition.publicArtifacts).map((artifact) => artifactDescriptor(root, artifact));
  const privateEvidence = Object.values(definition.privateEvidence).map((artifact) => artifactDescriptor(root, artifact));
  for (const artifact of Object.values(definition.publicArtifacts)) {
    const committed = trackedDescriptor(root, gitState.head, artifact.path);
    invariant(committed.sha256 === artifact.sha256, `artifact:committed:${artifact.path}`);
  }
  assertUnion(root, definition);

  const policyPaths = [
    definition.policy.protectedManifestPath,
    definition.policy.signerPolicyPath,
    definition.policy.allowedSignersPath,
    definition.policy.classifierPath,
  ];
  const policyFiles = policyPaths.map((path) => trackedDescriptor(root, gitState.head, path));
  const signerPolicy = readJson<any>(contained(root, definition.policy.signerPolicyPath));
  invariant(signerPolicy.humanRatified === true, "policy:ratification");
  invariant(signerPolicy.governanceChangesRequireDirectHumanApproval === true, "policy:direct-human");
  invariant(signerPolicy.allowedPrincipal === definition.policy.allowedPrincipal, "policy:principal");
  invariant(signerPolicy.requiredKeyType === definition.policy.requiredKeyType, "policy:key-type");
  invariant(signerPolicy.allowedSignersFile === definition.policy.allowedSignersPath, "policy:allowlist-path");

  const classifierUrl = `${pathToFileURL(contained(root, definition.policy.classifierPath)).href}?checkpoint=${gitState.head}`;
  const classifier = await import(classifierUrl) as {
    loadProtectedManifest: (root: string) => any;
    isProtectedPath: (path: string, manifest: any) => boolean;
    isGovernancePath: (path: string, manifest: any) => boolean;
    protectedManifestDigest: (manifest: any) => string;
  };
  const protectedManifest = classifier.loadProtectedManifest(root);
  for (const entry of definition.phaseOne.entries) {
    invariant(classifier.isProtectedPath(entry.path, protectedManifest), `classification:protected:${entry.path}`);
    invariant(classifier.isGovernancePath(entry.path, protectedManifest), `classification:governance:${entry.path}`);
  }

  const preimages: unknown[] = [];
  const candidates: unknown[] = [];
  for (const entry of definition.phaseOne.entries) {
    const target = contained(root, entry.path);
    const tree = treeEntry(root, gitState.head, entry.path);
    if (entry.operation === "add") {
      invariant(tree === null, `preimage:tracked-add:${entry.path}`);
      invariant(!existsSync(target), `preimage:worktree-add:${entry.path}`);
    } else {
      invariant(entry.base && tree, `preimage:missing:${entry.path}`);
      invariant(tree.mode === entry.base.mode, `preimage:tree-mode:${entry.path}`);
      invariant(tree.blob === entry.base.blob, `preimage:tree-blob:${entry.path}`);
      const absolute = checkComponents(root, entry.path);
      const bytes = readFileSync(absolute);
      invariant(worktreeMode(absolute) === entry.base.mode, `preimage:mode:${entry.path}`);
      invariant(bytes.byteLength === entry.base.size, `preimage:size:${entry.path}`);
      invariant(sha256Bytes(bytes) === entry.base.sha256, `preimage:digest:${entry.path}`);
    }
    const source = checkComponents(root, entry.candidate.source);
    const sourceMetadata = statSync(source);
    invariant(sourceMetadata.nlink === 1, `source:links:${entry.path}`);
    const sourceBytes = readFileSync(source);
    invariant(sourceBytes.byteLength === entry.candidate.size, `source:size:${entry.path}`);
    invariant(sha256Bytes(sourceBytes) === entry.candidate.sha256, `source:digest:${entry.path}`);
    preimages.push({ path: entry.path, operation: entry.operation, base: entry.base });
    candidates.push({ path: entry.path, mode: entry.candidate.mode, sha256: entry.candidate.sha256, size: entry.candidate.size, source: entry.candidate.source });
  }

  const hookPathResult = runGit(root, ["config", "--get", "core.hooksPath"]);
  invariant(hookPathResult.status === 0 && hookPathResult.stdout.trim() === definition.hooks.configuredPath, "hooks:path");
  const hookTracked = listTracked(root, definition.hooks.configuredPath);
  const hookFiles = hookTracked.map((path) => trackedDescriptor(root, gitState.head, path));
  for (const required of definition.hooks.required) {
    const descriptor = hookFiles.find((entry) => entry.path === required);
    invariant(descriptor?.mode === "100755", `hooks:required:${required}`);
  }
  if (definition.hooks.taskIdMustBeAbsent) invariant(!existsSync(join(root, ".task-id")), "hooks:task-id");
  if (definition.hooks.taskFailedMustBeAbsent) invariant(!existsSync(join(root, ".task-failed")), "hooks:task-failed");
  const bunMetadata = lstatSync(definition.runtime.bunPath);
  invariant(bunMetadata.isFile() && !bunMetadata.isSymbolicLink(), "runtime:bun-file");
  invariant(realpathSync(process.execPath) === definition.runtime.bunPath, "runtime:current-bun");
  invariant(sha256File(definition.runtime.bunPath) === definition.runtime.sha256, "runtime:bun-digest");
  const bunVersion = run(definition.runtime.bunPath, ["--version"], { cwd: root });
  invariant(bunVersion.status === 0 && bunVersion.stdout.trim() === definition.runtime.version, "runtime:bun-version");
  const taskState = await captureValidatedTaskState(root);

  const signingFiles = listTracked(root, SIGNING_PACKET_PREFIX);
  const requiredSigningFiles = [
    DEFINITION_RELATIVE,
    PROGRAM_RELATIVE,
    `${SIGNING_PACKET_PREFIX}/renown-search-debt.rn`,
    `${SIGNING_PACKET_PREFIX}/signing-preparation.rn`,
    `${SIGNING_PACKET_PREFIX}/signing-resumption-index.rn`,
  ];
  for (const required of requiredSigningFiles) invariant(signingFiles.includes(required), `packet:missing:${required}`);
  const signingPacketFiles = signingFiles.map((path) => trackedDescriptor(root, gitState.head, path));

  return {
    schema: "soverain/direct-human-governance-snapshot@1",
    root,
    branch: gitState.branch,
    recordCheckpoint: gitState.head,
    recordTree: gitState.tree,
    definition: definitionDescriptor,
    program: programDescriptor,
    signingPacketFiles,
    approvedArtifacts,
    privateEvidence,
    policyFiles,
    allowedSigner: allowedSigner(root, definition),
    protectedManifestDigest: classifier.protectedManifestDigest(protectedManifest),
    hookPath: definition.hooks.configuredPath,
    hookFiles,
    runtime: definition.runtime,
    taskState,
    preimageDigest: sha256Bytes(stableJson(preimages)),
    candidatePayloadDigest: sha256Bytes(stableJson(candidates)),
    entries: definition.phaseOne.entries,
    held: definition.held,
  };
}

function writeExclusive(path: string, content: string | Uint8Array, mode = 0o444): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  invariant(!existsSync(path), `output:exists:${path}`);
  const temporary = `${path}.tmp-${process.pid}-${randomBytes(8).toString("hex")}`;
  const descriptor = openSync(temporary, "wx", 0o600);
  try {
    writeFileSync(descriptor, content);
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
  renameSync(temporary, path);
  chmodSync(path, mode);
}

export async function prepareGovernancePhaseOne(options: TransactionOptions): Promise<{ readonly manifest: ExecutionManifest; readonly digest: string }> {
  isolateProcessGit(options.fixture);
  assertOptionPaths(options);
  const definition = readJson<TransactionDefinition>(options.definitionPath);
  const snapshot = await buildSnapshot(options, definition);
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + definition.preparationValiditySeconds * 1000);
  const manifest: ExecutionManifest = {
    ...snapshot,
    schema: "soverain/direct-human-governance-execution-manifest@1",
    status: "prepared-unexecuted",
    createdAt: createdAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
    nonce: randomBytes(32).toString("hex"),
  };
  const bytes = stableJson(manifest);
  const digest = sha256Bytes(bytes);
  ensureDirectoryChain(options.root, STATE_RELATIVE);
  writeExclusive(options.manifestPath, bytes);
  writeExclusive(options.manifestDigestPath, `${digest}\n`);
  return { manifest, digest };
}

function sameSnapshot(manifest: ExecutionManifest, snapshot: Snapshot): boolean {
  const projected: Snapshot = {
    schema: "soverain/direct-human-governance-snapshot@1",
    root: manifest.root,
    branch: manifest.branch,
    recordCheckpoint: manifest.recordCheckpoint,
    recordTree: manifest.recordTree,
    definition: manifest.definition,
    program: manifest.program,
    signingPacketFiles: manifest.signingPacketFiles,
    approvedArtifacts: manifest.approvedArtifacts,
    privateEvidence: manifest.privateEvidence,
    policyFiles: manifest.policyFiles,
    allowedSigner: manifest.allowedSigner,
    protectedManifestDigest: manifest.protectedManifestDigest,
    hookPath: manifest.hookPath,
    hookFiles: manifest.hookFiles,
    runtime: manifest.runtime,
    taskState: manifest.taskState,
    preimageDigest: manifest.preimageDigest,
    candidatePayloadDigest: manifest.candidatePayloadDigest,
    entries: manifest.entries,
    held: manifest.held,
  };
  return stableJson(projected) === stableJson(snapshot);
}

function configuredSigningKey(root: string): { readonly path: string; readonly publicKey: string } {
  const configured = runGit(root, ["config", "--local", "--path", "--get", "user.signingkey"]);
  invariant(configured.status === 0, "signing-key:local-config");
  const path = configured.stdout.trim();
  invariant(isAbsolute(path), "signing-key:absolute");
  const metadata = lstatSync(path);
  invariant(metadata.isFile() && !metadata.isSymbolicLink(), "signing-key:file");
  const publicPath = `${path}.pub`;
  const publicMetadata = lstatSync(publicPath);
  invariant(publicMetadata.isFile() && !publicMetadata.isSymbolicLink(), "signing-key:public-file");
  const fields = readFileSync(publicPath, "utf8").trim().split(/\s+/);
  invariant(fields.length >= 2, "signing-key:public-format");
  return { path, publicKey: `${fields[0]} ${fields[1]}` };
}

function backupAndApply(root: string, entries: readonly TransactionEntry[], runRoot: string): void {
  const backupRoot = join(runRoot, "preimages");
  mkdirSync(backupRoot, { recursive: true, mode: 0o700 });
  for (const entry of entries) {
    const target = contained(root, entry.path);
    checkComponents(root, entry.path, entry.operation === "add");
    if (entry.operation === "modify") {
      const backup = join(backupRoot, entry.path);
      mkdirSync(dirname(backup), { recursive: true, mode: 0o700 });
      writeExclusive(backup, readFileSync(target), 0o600);
    }
    const source = checkComponents(root, entry.candidate.source);
    const temporary = `${target}.approved-${process.pid}-${randomBytes(8).toString("hex")}`;
    try {
      const descriptor = openSync(temporary, "wx", entry.candidate.mode === "100755" ? 0o755 : 0o644);
      try {
        writeFileSync(descriptor, readFileSync(source));
        fsyncSync(descriptor);
      } finally {
        closeSync(descriptor);
      }
      chmodSync(temporary, entry.candidate.mode === "100755" ? 0o755 : 0o644);
      renameSync(temporary, target);
    } finally {
      if (existsSync(temporary)) unlinkSync(temporary);
    }
  }
}

function restoreBeforeCommit(root: string, entries: readonly TransactionEntry[]): void {
  const modifications = entries.filter((entry) => entry.operation === "modify").map((entry) => entry.path);
  const additions = entries.filter((entry) => entry.operation === "add").map((entry) => entry.path);
  if (modifications.length > 0) {
    const restored = runGit(root, ["restore", "--source=HEAD", "--staged", "--worktree", "--", ...modifications], isolatedGitEnvironment({ GIT_OPTIONAL_LOCKS: "1" }));
    invariant(restored.status === 0, "rollback:modifications");
  }
  if (additions.length > 0) {
    for (const path of additions) {
      const indexed = runGit(root, ["ls-files", "--error-unmatch", "--", path]);
      if (indexed.status === 0) {
        const unstaged = runGit(root, ["restore", "--staged", "--", path], isolatedGitEnvironment({ GIT_OPTIONAL_LOCKS: "1" }));
        invariant(unstaged.status === 0, `rollback:addition-index:${path}`);
      }
      const absolute = contained(root, path);
      if (existsSync(absolute)) unlinkSync(absolute);
    }
  }
}

function assertCandidateFiles(root: string, entries: readonly TransactionEntry[]): void {
  for (const entry of entries) {
    const target = checkComponents(root, entry.path);
    const bytes = readFileSync(target);
    invariant(bytes.byteLength === entry.candidate.size, `candidate:size:${entry.path}`);
    invariant(sha256Bytes(bytes) === entry.candidate.sha256, `candidate:digest:${entry.path}`);
    invariant(worktreeMode(target) === entry.candidate.mode, `candidate:mode:${entry.path}`);
  }
}

function assertChangedSet(root: string, entries: readonly TransactionEntry[], cached: boolean): void {
  const args = ["diff"];
  if (cached) args.push("--cached");
  args.push("--name-only", "-z", "--diff-filter=ACDMRTUXB", "--");
  const result = runGit(root, args);
  invariant(result.status === 0, `diff:${cached ? "cached" : "worktree"}`);
  const expected = sorted(entries.map((entry) => entry.path));
  invariant(stableJson(sorted(parseNul(result.stdout))) === stableJson(expected), `diff:paths:${cached ? "cached" : "worktree"}`);
}

function assertIndex(root: string, entries: readonly TransactionEntry[]): void {
  assertChangedSet(root, entries, true);
  const unstaged = runGit(root, ["diff", "--quiet", "--"]);
  invariant(unstaged.status === 0, "index:unstaged-after-add");
  for (const entry of entries) {
    const result = runGit(root, ["ls-files", "-s", "--", entry.path]);
    invariant(result.status === 0, `index:read:${entry.path}`);
    const match = /^(\d+) ([0-9a-f]{40}) 0\t/.exec(result.stdout);
    invariant(match, `index:entry:${entry.path}`);
    const candidateBytes = readFileSync(contained(root, entry.candidate.source));
    invariant(match[1] === entry.candidate.mode, `index:mode:${entry.path}`);
    invariant(match[2] === gitBlob(candidateBytes), `index:blob:${entry.path}`);
  }
}

function writeLog(path: string, value: string): ArtifactDescriptor {
  writeExclusive(path, value, 0o444);
  return { path, sha256: sha256File(path) };
}

function sameLocalFile(left: LocalFileDescriptor | null, right: LocalFileDescriptor | null): boolean {
  return stableJson(left) === stableJson(right);
}

export function predictPostCommitState(root: string, state: TaskStateSnapshot, runRoot: string): ArtifactDescriptor | null {
  invariant(sameLocalFile(localFileDescriptor(root, "subagent_tasks.sqlite"), state.taskDatabase), "task-state:database-changed");
  invariant(sameLocalFile(localFileDescriptor(root, "TASK_STATUS.md"), state.taskStatus), "task-state:status-changed");
  if (!state.taskDatabase) return null;
  invariant(state.taskStatus && state.taskStatusCanonicalSha256 && state.prerequisiteValidated, "task-state:status-required");
  const output = join(runRoot, "predicted-task-status.md");
  const result = run(process.execPath, [join(root, "subagent/orchestrator-commands/generate-plan.ts"), "--output", output], {
    cwd: root,
    env: isolatedGitEnvironment(),
  });
  const log = writeLog(join(runRoot, "post-commit-prediction.log"), `${result.stdout}${result.stderr}`);
  invariant(result.status === 0, "task-state:prediction-failed");
  invariant(sameLocalFile(localFileDescriptor(root, "subagent_tasks.sqlite"), state.taskDatabase), "task-state:prediction-database-changed");
  invariant(sameLocalFile(localFileDescriptor(root, "TASK_STATUS.md"), state.taskStatus), "task-state:prediction-status-changed");
  const predicted = inspectGeneratedTaskStatus(readFileSync(output));
  invariant(predicted.size === state.taskStatus.size, "task-state:prediction-size");
  invariant(predicted.canonicalSha256 === state.taskStatusCanonicalSha256, "task-state:prediction-content");
  return log;
}

export function assertPostCommitState(root: string, state: TaskStateSnapshot): void {
  invariant(sameLocalFile(localFileDescriptor(root, "subagent_tasks.sqlite"), state.taskDatabase), "postcommit:task-database");
  if (state.taskDatabase) assertGeneratedTaskStatus(root, state, "postcommit:task-status");
  else invariant(sameLocalFile(localFileDescriptor(root, "TASK_STATUS.md"), state.taskStatus), "postcommit:task-status");
  invariant(!existsSync(join(root, ".task-id")), "postcommit:task-id");
  invariant(!existsSync(join(root, ".task-failed")), "postcommit:task-failed");
}

function commitMessage(definition: TransactionDefinition, manifest: ExecutionManifest, manifestDigest: string): string {
  const trailers = {
    ...definition.commit.staticTrailers,
    "Governance-Execution-Manifest-SHA256": manifestDigest,
    "Preparation-Checkpoint": manifest.recordCheckpoint,
  };
  return `${definition.commit.subject}\n\n${Object.entries(trailers).map(([key, value]) => `${key}: ${value}`).join("\n")}\n`;
}

function verifyCommitSignature(root: string, commit: string, manifest: ExecutionManifest, definition: TransactionDefinition, env: NodeJS.ProcessEnv): { readonly output: string; readonly digest: string } {
  const allowed = contained(root, definition.policy.allowedSignersPath);
  const result = runGit(root, ["-c", `gpg.ssh.allowedSignersFile=${allowed}`, "verify-commit", "--raw", commit], env);
  const output = `${result.stdout}${result.stderr}`;
  invariant(result.status === 0, "signature:verify");
  invariant(/Good "git" signature|Good SSH signature/i.test(output), "signature:good");
  invariant(output.includes(manifest.allowedSigner.principal), "signature:principal");
  return { output, digest: sha256Bytes(output) };
}

export async function executeGovernancePhaseOne(options: ExecuteOptions): Promise<Record<string, unknown>> {
  isolateProcessGit(options.fixture);
  assertOptionPaths(options);
  checkComponents(options.root, MANIFEST_RELATIVE);
  checkComponents(options.root, MANIFEST_DIGEST_RELATIVE);
  invariant(!existsSync(options.receiptPath), "receipt:exists");
  const definition = readJson<TransactionDefinition>(options.definitionPath);
  const manifestBytes = readFileSync(options.manifestPath);
  const manifestDigest = sha256Bytes(manifestBytes);
  invariant(readFileSync(options.manifestDigestPath, "utf8").trim() === manifestDigest, "manifest:digest-file");
  const manifest = JSON.parse(manifestBytes.toString("utf8")) as ExecutionManifest;
  invariant(manifest.schema === "soverain/direct-human-governance-execution-manifest@1", "manifest:schema");
  invariant(manifest.status === "prepared-unexecuted", "manifest:status");
  invariant(new Date(manifest.expiresAt).getTime() >= Date.now(), "manifest:expired");
  invariant(new Date(manifest.createdAt).getTime() <= Date.now() + 60_000, "manifest:future");
  const snapshot = await buildSnapshot(options, definition, manifest.recordCheckpoint);
  invariant(sameSnapshot(manifest, snapshot), "manifest:snapshot");
  const signingKey = configuredSigningKey(options.root);
  invariant(signingKey.publicKey === manifest.allowedSigner.publicKey, "signing-key:not-allowlisted");
  invariant(fingerprint(signingKey.publicKey) === manifest.allowedSigner.fingerprint, "signing-key:fingerprint");

  const runRoot = contained(options.root, `${STATE_RELATIVE}/runs/${manifest.nonce}`);
  invariant(!existsSync(runRoot), "run:exists");
  ensureDirectoryChain(options.root, `${STATE_RELATIVE}/runs`);
  mkdirSync(runRoot, { mode: 0o700 });
  const postCommitPredictionLog = predictPostCommitState(options.root, manifest.taskState, runRoot);
  const base = manifest.recordCheckpoint;
  const messagePath = join(runRoot, "commit-message.txt");
  const message = commitMessage(definition, manifest, manifestDigest);
  writeExclusive(messagePath, message, 0o444);
  let commitCreated = false;
  let candidateCommit = "";
  let commitLog: ArtifactDescriptor | null = null;
  try {
    backupAndApply(options.root, manifest.entries, runRoot);
    assertCandidateFiles(options.root, manifest.entries);
    const added = runGit(options.root, ["add", "--", ...manifest.entries.map((entry) => entry.path)], isolatedGitEnvironment({ GIT_OPTIONAL_LOCKS: "1" }));
    invariant(added.status === 0, `index:add:${added.stderr.trim()}`);
    assertIndex(options.root, manifest.entries);

    const gitEnv = isolatedGitEnvironment({
      GIT_AUTHOR_NAME: definition.commit.author.name,
      GIT_AUTHOR_EMAIL: definition.commit.author.email,
      GIT_COMMITTER_NAME: definition.commit.author.name,
      GIT_COMMITTER_EMAIL: definition.commit.author.email,
      GIT_OPTIONAL_LOCKS: "1",
      PATH: `${dirname(definition.runtime.bunPath)}:${process.env.PATH ?? ""}`,
    });
    const committed = runGit(options.root, [
      "-c", `core.hooksPath=${manifest.hookPath}`,
      "-c", "gpg.format=ssh",
      "-c", `user.name=${definition.commit.author.name}`,
      "-c", `user.email=${definition.commit.author.email}`,
      "-c", `user.signingkey=${signingKey.path}`,
      "commit", "-S", "-F", messagePath,
    ], gitEnv);
    commitLog = writeLog(join(runRoot, "git-commit.log"), `${committed.stdout}${committed.stderr}`);
    invariant(committed.status === 0, "commit:failed");
    candidateCommit = gitText(options.root, ["rev-parse", "HEAD"]);
    commitCreated = true;
    invariant(gitText(options.root, ["rev-parse", "HEAD^"]) === base, "commit:parent");
    const changed = runGit(options.root, ["diff", "--name-only", "-z", "--diff-filter=ACDMRTUXB", `${base}..${candidateCommit}`, "--"]);
    invariant(changed.status === 0, "commit:diff");
    invariant(stableJson(sorted(parseNul(changed.stdout))) === stableJson(sorted(manifest.entries.map((entry) => entry.path))), "commit:paths");
    assertCandidateFiles(options.root, manifest.entries);
    const signature = verifyCommitSignature(options.root, candidateCommit, manifest, definition, gitEnv);
    const signatureLog = writeLog(join(runRoot, "git-verify-commit.log"), signature.output);

    const classifierUrl = `${pathToFileURL(contained(options.root, definition.policy.classifierPath)).href}?candidate=${candidateCommit}`;
    const classifier = await import(classifierUrl) as {
      checkProtectedSurface: (input: { root: string; base: string; candidate: string; submitter: "human" }) => {
        ok: boolean;
        errors: readonly string[];
        changedFiles: readonly string[];
        protectedFiles: readonly string[];
        manifestDigest: string;
      };
    };
    const protectedCheck = classifier.checkProtectedSurface({ root: options.root, base, candidate: candidateCommit, submitter: "human" });
    invariant(protectedCheck.ok, `protected-check:${protectedCheck.errors.join("|")}`);
    invariant(stableJson(sorted(protectedCheck.changedFiles)) === stableJson(sorted(manifest.entries.map((entry) => entry.path))), "protected-check:changed");
    invariant(stableJson(sorted(protectedCheck.protectedFiles)) === stableJson(sorted(manifest.entries.map((entry) => entry.path))), "protected-check:protected");
    invariant(protectedCheck.manifestDigest === manifest.protectedManifestDigest, "protected-check:manifest");

    const status = runGit(options.root, ["status", "--porcelain=v1", "-z", "--untracked-files=no"]);
    invariant(status.status === 0 && status.stdout.length === 0, "postcommit:tracked-dirty");
    const index = runGit(options.root, ["diff", "--cached", "--quiet", "--"]);
    invariant(index.status === 0, "postcommit:index");
    assertPostCommitState(options.root, manifest.taskState);
    invariant(manifest.held.protectedAndOrdinaryPaths.every((path) => !protectedCheck.changedFiles.includes(path)), "postcommit:held-path");
    invariant(!protectedCheck.changedFiles.includes(manifest.held.finalGovernanceTest), "postcommit:final-test");

    const receipt = {
      schema: "soverain/direct-human-governance-execution-receipt@1",
      status: "committed-verified-not-pushed",
      fixture: options.fixture,
      manifest: { path: relative(options.root, options.manifestPath).split(sep).join("/"), sha256: manifestDigest },
      definition: manifest.definition,
      recordCheckpoint: base,
      commit: candidateCommit,
      commitTree: gitText(options.root, ["rev-parse", `${candidateCommit}^{tree}`]),
      branch: manifest.branch,
      authorName: definition.commit.author.name,
      authorEmail: definition.commit.author.email,
      signerPrincipal: manifest.allowedSigner.principal,
      signerFingerprint: manifest.allowedSigner.fingerprint,
      signatureOutputSha256: signature.digest,
      signatureLog,
      commitLog,
      postCommitPredictionLog,
      protectedCheck,
      hookPath: manifest.hookPath,
      hookFiles: manifest.hookFiles,
      runtime: manifest.runtime,
      candidatePayloadDigest: manifest.candidatePayloadDigest,
      entries: manifest.entries.map((entry) => ({ path: entry.path, operation: entry.operation, mode: entry.candidate.mode, sha256: entry.candidate.sha256 })),
      held: manifest.held,
      pushed: false,
      activated: false,
      createdAt: new Date().toISOString(),
    };
    writeExclusive(options.receiptPath, stableJson(receipt), 0o444);
    return receipt;
  } catch (error) {
    if (!commitCreated && gitText(options.root, ["rev-parse", "HEAD"]) === base) restoreBeforeCommit(options.root, manifest.entries);
    if (commitCreated) {
      const failurePath = join(runRoot, "postcommit-verification-failure.json");
      if (!existsSync(failurePath)) writeExclusive(failurePath, stableJson({ status: "signed-commit-created-verification-failed", base, commit: candidateCommit, error: error instanceof Error ? error.message : String(error), commitLog }), 0o444);
    }
    throw error;
  }
}

function productionOptions(): TransactionOptions {
  return {
    root: PRODUCTION_ROOT,
    definitionPath: join(PRODUCTION_ROOT, DEFINITION_RELATIVE),
    manifestPath: join(PRODUCTION_ROOT, MANIFEST_RELATIVE),
    manifestDigestPath: join(PRODUCTION_ROOT, MANIFEST_DIGEST_RELATIVE),
    receiptPath: join(PRODUCTION_ROOT, RECEIPT_RELATIVE),
    fixture: false,
  };
}

async function main(): Promise<void> {
  const mode = process.argv[2];
  const options = productionOptions();
  if (mode === "prepare") {
    invariant(process.argv.length === 3, "cli:prepare-arguments");
    const prepared = await prepareGovernancePhaseOne(options);
    process.stdout.write(stableJson({ status: "prepared-unexecuted", manifestPath: MANIFEST_RELATIVE, manifestSha256: prepared.digest, recordCheckpoint: prepared.manifest.recordCheckpoint, expiresAt: prepared.manifest.expiresAt }));
    return;
  }
  if (mode === "execute") {
    invariant(process.argv.length === 3, "cli:execute-arguments");
    const receipt = await executeGovernancePhaseOne(options);
    process.stdout.write(stableJson({ status: receipt.status, commit: receipt.commit, receiptPath: RECEIPT_RELATIVE, receiptSha256: sha256File(options.receiptPath) }));
    return;
  }
  throw new Error("cli:mode:prepare-or-execute");
}

if (import.meta.main) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
