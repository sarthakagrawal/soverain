/**
 * {<Save-history integration: a VS Code save of a `.renown` document is queued
 * (`SaveQueueItem`) and then committed to this repository's own Git history
 * through an isolated index, never the caller's working index, so the save
 * becomes exactly one commit without disturbing whatever else is staged.
 * ^save-history>}
 */
import { createHash, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, isAbsolute, join, relative, sep } from "node:path";
import type * as vscode from "vscode";

import { markdownProfile, metaTree, occurrenceLexeme, parseDocument, stripDocument, type RagId } from "../../../packages/renown-core/src/index.ts";
import { checkDeclarations, loadRegistryEnvironment } from "../../../packages/renown-index/src/registry.ts";
import { RND_SEQUENCE_INDEX_FILE, parseRndManifest, parseSequenceIndex, recordLooseHead, type ReknownSaveResult } from "./rnd-package.js";

export const SAVE_META_SCHEMA = "renown-save/1";
export const SAVE_SUMMARY_VERSION = "renown-structural-summary/1";
const BOT_NAME = "Renown Bot";
const BOT_EMAIL = "renown-bot@localhost";
// VS Code's public TextDocumentSaveReason.Manual enum value; keeping this
// host-neutral lets the deterministic queue be exercised without loading the
// extension-host-only `vscode` module.
const MANUAL_SAVE_REASON = 1;
const RESERVED_META = new Set(["schema", "generator", "batchId", "batchIndex", "batchSize", "saveReason", "path", "beforeSha256", "afterSha256", "registryDigest", "validators", "summaryAlgorithm"]);
const META_KEY = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;

function vscodeApi(): typeof import("vscode") {
  return require("vscode") as typeof import("vscode");
}

export interface SaveCommitSettings {
  readonly enabled: boolean;
  readonly includeAutoSaves: boolean;
  readonly metadata: Readonly<Record<string, string>>;
  readonly validators: readonly (readonly string[])[];
}

export interface SaveBatchRecord {
  readonly repositoryBaseline: string;
  readonly path: string;
  readonly beforeSha256: string;
  readonly savedSha256: string;
}

export interface SaveQueueItem {
  readonly schema: "renown-save-queue/1";
  readonly corpusRoot: string;
  readonly repositoryRoot: string;
  readonly repositoryBaseline: string;
  readonly path: string;
  readonly beforeSha256: string;
  readonly savedSha256: string;
  readonly snapshotBase64: string;
  readonly attachments?: readonly {
    readonly path: string;
    readonly beforeSha256: string;
    readonly savedSha256: string;
    readonly snapshotBase64: string;
  }[];
  readonly batchId: string;
  readonly batchIndex: number;
  readonly batchSize: number;
  readonly saveReason: "manual" | "auto" | "rnd-member" | "rnd-activation";
  readonly registryDigest: string;
  readonly metadata: Readonly<Record<string, string>>;
  readonly validators: readonly (readonly string[])[];
  readonly queuedAt: string;
}

export type SaveCommitResult =
  | { readonly ok: true; readonly commit: string; readonly item: SaveQueueItem }
  | { readonly ok: false; readonly message: string; readonly item: SaveQueueItem };

interface PendingSave {
  readonly corpusRoot: string;
  readonly repositoryRoot: string;
  readonly repositoryBaseline: string;
  readonly path: string;
  readonly beforeSha256: string;
  readonly savedSha256: string;
  readonly snapshot: Buffer;
  readonly attachments?: readonly {
    readonly path: string;
    readonly beforeSha256: string;
    readonly savedSha256: string;
    readonly snapshot: Buffer;
  }[];
  readonly saveReason: SaveQueueItem["saveReason"];
  readonly registryDigest: string;
}

function hash(value: string | Buffer): string { return createHash("sha256").update(value).digest("hex"); }

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, child]) => `${JSON.stringify(key)}:${canonicalJson(child)}`).join(",")}}`;
}

export function computeSaveBatchId(records: readonly SaveBatchRecord[]): string {
  const sorted = [...records].sort((a, b) => a.repositoryBaseline.localeCompare(b.repositoryBaseline) || a.path.localeCompare(b.path));
  return hash(sorted.map((record) => canonicalJson(record)).join("\n"));
}

function git(root: string, args: readonly string[], environment: Readonly<Record<string, string>> = {}): ReturnType<typeof spawnSync> {
  return spawnSync("git", ["-C", root, ...args], { encoding: "utf8", env: { ...process.env, ...environment } });
}

function text(result: ReturnType<typeof spawnSync>, stream: "stdout" | "stderr" = "stdout"): string {
  return String(result[stream] ?? "").trim();
}

function gitValue(root: string, args: readonly string[]): string | null {
  const result = git(root, args);
  return result.status === 0 ? text(result) : null;
}

function repoRoot(corpusRoot: string): string | null { return gitValue(corpusRoot, ["rev-parse", "--show-toplevel"]); }

function gitPrivate(root: string): string | null { return gitValue(root, ["rev-parse", "--path-format=absolute", "--git-path", "renown/save-queue"]); }

function headBytes(root: string, path: string): Buffer {
  const result = spawnSync("git", ["-C", root, "show", `HEAD:${path}`], { encoding: "buffer" });
  return result.status === 0 ? Buffer.from(result.stdout ?? []) : Buffer.alloc(0);
}

function registryDigest(corpusRoot: string): string {
  const environment = loadRegistryEnvironment(corpusRoot, process.env);
  return environment.ok ? environment.environment.digest : "unavailable";
}

function isDefinitionCard(corpusRoot: string, absolutePath: string): boolean {
  const environment = loadRegistryEnvironment(corpusRoot, process.env);
  if (!environment.ok) return false;
  const rel = relative(corpusRoot, absolutePath).split(sep).join("/");
  return [...environment.environment.entities.values()].some((entity) => entity.card === rel)
    || [...environment.environment.propositions.values()].some((proposition) => proposition.card === rel);
}

function queuePath(item: SaveQueueItem): string {
  const privateRoot = gitPrivate(item.repositoryRoot);
  if (privateRoot === null) throw new Error("Git private save queue is unavailable");
  return join(privateRoot, item.batchId, `${String(item.batchIndex).padStart(4, "0")}-${hash(item.path).slice(0, 12)}.json`);
}

function persist(item: SaveQueueItem): void {
  const path = queuePath(item);
  mkdirSync(dirname(path), { recursive: true });
  const fd = openSync(path, "w", 0o600);
  try { writeFileSync(fd, `${canonicalJson(item)}\n`); fsyncSync(fd); } finally { closeSync(fd); }
}

function validateMetadata(metadata: Readonly<Record<string, string>>): string | null {
  for (const [key, value] of Object.entries(metadata)) {
    if (!META_KEY.test(key)) return `metadata key "${key}" is invalid`;
    if (RESERVED_META.has(key)) return `metadata key "${key}" is reserved`;
    if (typeof value !== "string") return `metadata value "${key}" must be a string`;
  }
  return null;
}

function expandMetadata(item: SaveQueueItem): Readonly<Record<string, string>> {
  const title = basename(item.path, extname(item.path));
  const values: Record<string, string> = { path: item.path, title, batch: item.batchId, registry: item.registryDigest };
  const expanded: Record<string, string> = {};
  for (const key of Object.keys(item.metadata).sort()) {
    expanded[key] = item.metadata[key]!.replace(/\{(path|title|batch|registry)\}/g, (_, name: string) => values[name] ?? "");
  }
  return expanded;
}

interface ParsedStructure {
  readonly sequences: readonly string[];
  readonly rags: number;
  readonly pins: number;
}

function parsedStructure(source: string, path: string): ParsedStructure | null {
  const parsed = parseDocument(source, { documentId: path as never, profile: markdownProfile });
  if (!parsed.ok) return null;
  const sequences = [...parsed.graph.sequences.values()]
    .filter((record) => record.virtualKind === null && record.sequence[0] === parsed.documentRootId && record.span !== null)
    .sort((a, b) => a.span!.startByte - b.span!.startByte)
    .map((record) => Buffer.from(source, "utf8").subarray(record.span!.startByte, record.span!.endByte).toString("utf8"));
  let pins = 0;
  for (const ragId of parsed.graph.ragIds) {
    const record = parsed.graph.sequences.get(ragId);
    if (record?.sequence[0] !== null && parsed.graph.ragIds.has(record!.sequence[0] as RagId)) continue;
    if (metaTree(parsed.graph, ragId).children.some((child) => child.name === "def-v" && child.modifier?.kind === "scalar")) pins++;
  }
  return { sequences, rags: [...parsed.graph.ragIds].filter((id) => {
    const target = parsed.graph.sequences.get(id)?.sequence[0];
    return target === null || !parsed.graph.ragIds.has(target as RagId);
  }).length, pins };
}

function lcsPairs(left: readonly string[], right: readonly string[]): readonly [number, number][] {
  const table = Array.from({ length: left.length + 1 }, () => new Uint32Array(right.length + 1));
  for (let i = left.length - 1; i >= 0; i--) for (let j = right.length - 1; j >= 0; j--) table[i]![j] = left[i] === right[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
  const pairs: [number, number][] = [];
  let i = 0; let j = 0;
  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) { pairs.push([i++, j++]); }
    else if (table[i + 1]![j]! >= table[i]![j + 1]!) i++;
    else j++;
  }
  return pairs;
}

function strippedExcerpt(source: string, path: string): string {
  const outcome = stripDocument(source, { documentId: path as never, profile: markdownProfile });
  const prose = (outcome.ok ? outcome.output : source).replace(/\s+/g, " ").trim();
  return prose.length <= 160 ? prose : `${prose.slice(0, 157)}…`;
}

export function structuralSaveSummary(before: string, after: string, path: string): readonly string[] {
  const old = parsedStructure(before, path);
  const next = parsedStructure(after, path);
  if (old === null || next === null) return ["Parser validation unavailable for one side of the saved diff."];
  const pairs = lcsPairs(old.sequences, next.sequences);
  const exactOld = new Set(pairs.map(([index]) => index));
  const exactNext = new Set(pairs.map(([, index]) => index));
  const removed = old.sequences.filter((_, index) => !exactOld.has(index));
  const added = next.sequences.filter((_, index) => !exactNext.has(index));
  const rewritten = Math.min(removed.length, added.length);
  const bullets: string[] = [];
  if (added.length > rewritten) bullets.push(`Added ${String(added.length - rewritten)} top-level sequence(s).`);
  if (removed.length > rewritten) bullets.push(`Removed ${String(removed.length - rewritten)} top-level sequence(s).`);
  if (rewritten > 0) bullets.push(`Rewrote ${String(rewritten)} top-level sequence(s).`);
  const oldPositions = new Map(old.sequences.map((source, index) => [source, index]));
  const reordered = next.sequences.filter((source, index) => oldPositions.has(source) && oldPositions.get(source) !== index).length;
  if (reordered > 0) bullets.push(`Reordered ${String(reordered)} exact sequence(s).`);
  if (old.rags !== next.rags) bullets.push(`Rag occurrences: ${String(old.rags)} → ${String(next.rags)}.`);
  if (old.pins !== next.pins) bullets.push(`Explicit definition pins: ${String(old.pins)} → ${String(next.pins)}.`);
  const excerptCapacity = Math.max(0, 11 - bullets.length);
  const excerptCount = Math.min(rewritten, excerptCapacity);
  for (let index = 0; index < excerptCount; index++) bullets.push(`Excerpt: ${strippedExcerpt(removed[index]!, path)} → ${strippedExcerpt(added[index]!, path)}`);
  if (rewritten > excerptCount) bullets.push(`${String(rewritten - excerptCount)} additional rewritten excerpt(s) omitted.`);
  if (bullets.length === 0) bullets.push("Saved bytes changed without a top-level structural count change.");
  return bullets.slice(0, 12);
}

function validateSnapshot(item: SaveQueueItem): { readonly ok: true; readonly validators: readonly string[] } | { readonly ok: false; readonly message: string } {
  const snapshot = Buffer.from(item.snapshotBase64, "base64").toString("utf8");
  const results: string[] = [];
  if (item.saveReason === "rnd-activation") {
    const packageManifest = parseRndManifest(snapshot);
    if (!packageManifest.ok) return { ok: false, message: packageManifest.message };
    const indexAttachment = item.attachments?.find((attachment) => attachment.path.endsWith("/.renown/sequences.json") || attachment.path === ".renown/sequences.json");
    if (indexAttachment === undefined) return { ok: false, message: "document publication is missing its sequence-index snapshot" };
    const index = parseSequenceIndex(Buffer.from(indexAttachment.snapshotBase64, "base64").toString("utf8"));
    if (!index.ok) return { ok: false, message: index.message };
    if (index.value.corpusId !== packageManifest.value.corpusId) return { ok: false, message: "document manifest and sequence index belong to different corpora" };
    for (const member of packageManifest.value.members) {
      if (index.value.sequences[member.sequenceId] === undefined) return { ok: false, message: `sequence ${member.sequenceId} is absent from the publication index` };
      const object = git(item.repositoryRoot, ["cat-file", "-e", `${member.pinnedBlob}^{blob}`]);
      if (object.status !== 0) return { ok: false, message: `pinned Git blob is unavailable: ${member.pinnedBlob}` };
    }
    results.push("reknown-document-v2:ok", "reknown-sequence-index:ok", `reknown-pins:${String(packageManifest.value.members.length)}:ok`);
  } else {
    const parsed = parseDocument(snapshot, { documentId: item.path as never, profile: markdownProfile });
    if (!parsed.ok) return { ok: false, message: `Renown parse failed: ${parsed.diagnostics.map((diagnostic) => diagnostic.code).join(", ")}` };
    const environment = loadRegistryEnvironment(item.corpusRoot, process.env);
    if (!environment.ok) return { ok: false, message: "Renown registry validation failed" };
    const declarationFindings = checkDeclarations(parsed.graph as never, environment.environment);
    if (declarationFindings.length > 0) return { ok: false, message: `Renown declaration validation failed: ${declarationFindings.map((finding) => finding.code).join(", ")}` };
    results.push("renown-parse:ok", "renown-declarations:ok");
  }
  const queue = queuePath(item);
  const snapshotPath = `${queue}.snapshot.rn`;
  writeFileSync(snapshotPath, Buffer.from(item.snapshotBase64, "base64"));
  try {
    for (const validator of item.validators) {
      if (validator.length === 0) return { ok: false, message: "custom validator argv must not be empty" };
      let usedPath = false;
      const argv = validator.map((argument) => argument.replace(/\{path\}/g, () => { usedPath = true; return snapshotPath; }).replace(/\{relativePath\}/g, item.path));
      if (!usedPath) argv.push(snapshotPath);
      const outcome = spawnSync(argv[0]!, argv.slice(1), { cwd: item.repositoryRoot, encoding: "utf8", shell: false });
      if (outcome.status !== 0) return { ok: false, message: `validator ${argv[0]} failed: ${text(outcome, "stderr") || `exit ${String(outcome.status)}`}` };
      results.push(`${basename(argv[0]!)}:ok`);
    }
  } finally {
    if (existsSync(snapshotPath)) unlinkSync(snapshotPath);
  }
  return { ok: true, validators: results };
}

function subjectFor(path: string): string {
  const title = basename(path, extname(path)).replace(/[-_]+/g, " ").trim() || "document";
  const prefix = "docs(renown-save): revise ";
  return `${prefix}${title}`.slice(0, 72).trimEnd();
}

function targetBaselineMatches(item: SaveQueueItem): boolean {
  return hash(headBytes(item.repositoryRoot, item.path)) === item.beforeSha256
    && (item.attachments ?? []).every((attachment) => hash(headBytes(item.repositoryRoot, attachment.path)) === attachment.beforeSha256);
}

export function commitSaveQueueItem(item: SaveQueueItem): SaveCommitResult {
  const metadataError = validateMetadata(item.metadata);
  if (metadataError !== null) return { ok: false, message: metadataError, item };
  const head = gitValue(item.repositoryRoot, ["rev-parse", "HEAD"]);
  if (head === null) return { ok: false, message: "repository HEAD is unavailable", item };
  if (!targetBaselineMatches(item)) return { ok: false, message: "target baseline moved; retry requires review", item };
  const targetPaths = [item.path, ...(item.attachments ?? []).map((attachment) => attachment.path)];
  if (text(git(item.repositoryRoot, ["ls-files", "-u", "--", ...targetPaths])).length > 0) return { ok: false, message: "target has merge conflicts", item };
  if (git(item.repositoryRoot, ["diff", "--cached", "--quiet", "--", ...targetPaths]).status !== 0) return { ok: false, message: "target is partially or fully staged outside Renown", item };
  const validation = validateSnapshot(item);
  if (!validation.ok) return { ok: false, message: validation.message, item };
  const name = gitValue(item.repositoryRoot, ["config", "--get", "user.name"]);
  const email = gitValue(item.repositoryRoot, ["config", "--get", "user.email"]);
  if (name === null || email === null) return { ok: false, message: "repository Git identity is missing", item };
  const privateRoot = gitPrivate(item.repositoryRoot)!;
  const index = join(privateRoot, `index-${randomBytes(10).toString("hex")}`);
  const environment = { GIT_INDEX_FILE: index, GIT_AUTHOR_NAME: BOT_NAME, GIT_AUTHOR_EMAIL: BOT_EMAIL };
  try {
    let outcome = git(item.repositoryRoot, ["read-tree", "HEAD"], environment);
    if (outcome.status !== 0) return { ok: false, message: text(outcome, "stderr") || "git read-tree failed", item };
    // Hash the captured snapshot directly; the working tree may already hold
    // newer editor bytes by the time a retry runs.
    const written = spawnSync("git", ["-C", item.repositoryRoot, "hash-object", "-w", "--stdin"], { input: Buffer.from(item.snapshotBase64, "base64"), encoding: "utf8", env: { ...process.env, ...environment } });
    if (written.status !== 0) return { ok: false, message: text(written, "stderr") || "git hash-object failed", item };
    const mode = gitValue(item.repositoryRoot, ["ls-tree", "HEAD", "--", item.path])?.split(/\s+/)[0] || "100644";
    outcome = git(item.repositoryRoot, ["update-index", "--add", "--cacheinfo", mode, text(written), item.path], environment);
    if (outcome.status !== 0) return { ok: false, message: text(outcome, "stderr") || "git update-index failed", item };
    for (const attachment of item.attachments ?? []) {
      const attachmentBlob = spawnSync("git", ["-C", item.repositoryRoot, "hash-object", "-w", "--stdin"], { input: Buffer.from(attachment.snapshotBase64, "base64"), encoding: "utf8", env: { ...process.env, ...environment } });
      if (attachmentBlob.status !== 0) return { ok: false, message: text(attachmentBlob, "stderr") || "git hash-object failed", item };
      const attachmentMode = gitValue(item.repositoryRoot, ["ls-tree", "HEAD", "--", attachment.path])?.split(/\s+/)[0] || "100644";
      outcome = git(item.repositoryRoot, ["update-index", "--add", "--cacheinfo", attachmentMode, text(attachmentBlob), attachment.path], environment);
      if (outcome.status !== 0) return { ok: false, message: text(outcome, "stderr") || "git update-index failed", item };
    }
    const before = headBytes(item.repositoryRoot, item.path).toString("utf8");
    const after = Buffer.from(item.snapshotBase64, "base64").toString("utf8");
    const summary = item.saveReason === "rnd-activation"
      ? [`Activated package generation with ${String(item.attachments?.length ?? 0)} generation attachment(s).`]
      : structuralSaveSummary(before, after, item.path);
    const bullets = summary.map((line) => `- ${line}`).join("\n");
    const meta = {
      schema: SAVE_META_SCHEMA,
      generator: "renown-vscode/0.5.0",
      batchId: item.batchId,
      batchIndex: item.batchIndex,
      batchSize: item.batchSize,
      saveReason: item.saveReason,
      path: item.path,
      beforeSha256: item.beforeSha256,
      afterSha256: item.savedSha256,
      registryDigest: item.registryDigest,
      validators: validation.validators,
      summaryAlgorithm: SAVE_SUMMARY_VERSION,
      ...expandMetadata(item),
    };
    const message = `${subjectFor(item.path)}\n\n${bullets}\n\nRenown-Meta: ${canonicalJson(meta)}\n\nCo-authored-by: ${name} <${email}>`;
    outcome = git(item.repositoryRoot, ["commit", "--quiet", "-m", message], environment);
    if (outcome.status !== 0) return { ok: false, message: text(outcome, "stderr") || "git commit failed", item };
    outcome = git(item.repositoryRoot, ["reset", "--quiet", "HEAD", "--", ...targetPaths]);
    if (outcome.status !== 0) return { ok: false, message: text(outcome, "stderr") || "commit landed but target index refresh failed", item };
    const commit = gitValue(item.repositoryRoot, ["rev-parse", "HEAD"]);
    if (commit === null) return { ok: false, message: "commit landed but HEAD is unavailable", item };
    const path = queuePath(item);
    if (existsSync(path)) unlinkSync(path);
    return { ok: true, commit, item };
  } finally {
    if (existsSync(index)) unlinkSync(index);
    if (existsSync(`${index}.lock`)) unlinkSync(`${index}.lock`);
  }
}

function pendingFromPath(
  corpusRoot: string,
  absolutePath: string,
  snapshot: Buffer,
  reason: PendingSave["saveReason"],
  attachmentPaths: readonly string[] = [],
): PendingSave | null {
  const repositoryRoot = repoRoot(corpusRoot);
  if (repositoryRoot === null) return null;
  let canonicalPath: string;
  try { canonicalPath = realpathSync(absolutePath); } catch { return null; }
  const path = relative(repositoryRoot, canonicalPath).split(sep).join("/");
  if (path.startsWith("../") || isAbsolute(path)) return null;
  const baseline = gitValue(repositoryRoot, ["rev-parse", "HEAD"]);
  if (baseline === null) return null;
  const before = headBytes(repositoryRoot, path);
  const beforeSha256 = hash(before);
  const savedSha256 = hash(snapshot);
  if (beforeSha256 === savedSha256) return null;
  const attachments: NonNullable<PendingSave["attachments"]>[number][] = [];
  for (const absolute of attachmentPaths) {
    let canonicalAttachment: string;
    try { canonicalAttachment = realpathSync(absolute); } catch { return null; }
    const attachmentPath = relative(repositoryRoot, canonicalAttachment).split(sep).join("/");
    if (attachmentPath.startsWith("../") || isAbsolute(attachmentPath)) return null;
    const attachmentSnapshot = readFileSync(canonicalAttachment);
    attachments.push({
      path: attachmentPath,
      beforeSha256: hash(headBytes(repositoryRoot, attachmentPath)),
      savedSha256: hash(attachmentSnapshot),
      snapshot: attachmentSnapshot,
    });
  }
  return { corpusRoot, repositoryRoot, repositoryBaseline: baseline, path, beforeSha256, savedSha256, snapshot, attachments, saveReason: reason, registryDigest: registryDigest(corpusRoot) };
}

export interface DirectSaveCommitRequest {
  readonly corpusRoot: string;
  readonly absolutePath: string;
  readonly snapshot: Buffer;
  readonly attachmentPaths?: readonly string[];
  readonly metadata: Readonly<Record<string, string>>;
  readonly validators: readonly (readonly string[])[];
  readonly queuedAt?: string;
}

/**
 * Commits a host-written `.rn` snapshot through the same isolated-index,
 * validator, queue, and metadata path used by VS Code save events. A null
 * result means the file is unchanged relative to HEAD or is outside Git.
 */
export function commitDirectDocumentSave(request: DirectSaveCommitRequest): SaveCommitResult | null {
  const pending = pendingFromPath(
    request.corpusRoot,
    request.absolutePath,
    request.snapshot,
    "manual",
    request.attachmentPaths ?? [],
  );
  if (pending === null) return null;
  const batchId = computeSaveBatchId([{
    repositoryBaseline: pending.repositoryBaseline,
    path: pending.path,
    beforeSha256: pending.beforeSha256,
    savedSha256: pending.savedSha256,
  }]);
  const attachments = pending.attachments?.map((attachment) => ({
    path: attachment.path,
    beforeSha256: attachment.beforeSha256,
    savedSha256: attachment.savedSha256,
    snapshotBase64: attachment.snapshot.toString("base64"),
  }));
  const item: SaveQueueItem = {
    schema: "renown-save-queue/1",
    corpusRoot: pending.corpusRoot,
    repositoryRoot: pending.repositoryRoot,
    repositoryBaseline: pending.repositoryBaseline,
    path: pending.path,
    beforeSha256: pending.beforeSha256,
    savedSha256: pending.savedSha256,
    snapshotBase64: pending.snapshot.toString("base64"),
    ...(attachments === undefined ? {} : { attachments }),
    batchId,
    batchIndex: 1,
    batchSize: 1,
    saveReason: "manual",
    registryDigest: pending.registryDigest,
    metadata: request.metadata,
    validators: request.validators,
    queuedAt: request.queuedAt ?? new Date().toISOString(),
  };
  persist(item);
  const semanticLock = gitValue(item.repositoryRoot, ["rev-parse", "--path-format=absolute", "--git-path", "renown/semantic.lock"]);
  if (semanticLock !== null && existsSync(semanticLock)) {
    return { ok: false, message: "semantic write has priority; save commit remains queued", item };
  }
  return commitSaveQueueItem(item);
}

export class SaveCommitManager implements vscode.Disposable {
  readonly #pending = new Map<string, PendingSave>();
  readonly #saveReasons = new Map<string, number>();
  readonly #packageReasons = new Map<string, number>();
  readonly #repositories = new Set<string>();
  #timer: ReturnType<typeof setTimeout> | null = null;
  readonly #disposables: vscode.Disposable[] = [];

  constructor(
    private readonly settings: SaveCommitSettings,
    private readonly corpusFor: (document: vscode.TextDocument) => string | null,
    private readonly repositoryChanged: (repositoryRoot: string) => void = () => undefined,
  ) {}

  /** Observable queue depth for status UI and hermetic batching tests. */
  get pendingCount(): number { return this.#pending.size; }

  install(context: vscode.ExtensionContext): void {
    const api = vscodeApi();
    const workspace = api.workspace as unknown as Record<string, unknown>;
    if (typeof workspace["onWillSaveTextDocument"] === "function") this.#disposables.push(api.workspace.onWillSaveTextDocument((event) => {
      this.#saveReasons.set(event.document.uri.toString(), event.reason);
      if (event.document.uri.scheme === "reknown-rnd") this.#packageReasons.set(event.document.uri.path, event.reason);
    }));
    if (typeof workspace["onDidSaveTextDocument"] === "function") this.#disposables.push(api.workspace.onDidSaveTextDocument((document) => this.captureDocument(document)));
    for (const folder of api.workspace.workspaceFolders ?? []) {
      const root = repoRoot(folder.uri.fsPath);
      if (root !== null) this.#repositories.add(root);
    }
    context.subscriptions.push(this, ...this.#disposables);
  }

  private captureDocument(document: vscode.TextDocument): void {
    if (!this.settings.enabled || document.uri.scheme !== "file" || document.languageId !== "renown") return;
    const reason = this.#saveReasons.get(document.uri.toString());
    this.#saveReasons.delete(document.uri.toString());
    const manual = reason === MANUAL_SAVE_REASON;
    if (!manual && !this.settings.includeAutoSaves) return;
    const corpusRoot = this.corpusFor(document);
    if (corpusRoot === null) return;
    if (isDefinitionCard(corpusRoot, document.uri.fsPath)) return;
    const recorded = recordLooseHead(document.uri.fsPath);
    if (!recorded.ok) { void vscodeApi().window.showErrorMessage(recorded.message); return; }
    if (recorded.value.changed) {
      const repositoryRoot = repoRoot(corpusRoot);
      if (repositoryRoot !== null) this.repositoryChanged(repositoryRoot);
    }
    const attachments = recorded.value.changed ? [join(corpusRoot, RND_SEQUENCE_INDEX_FILE)] : [];
    const pending = pendingFromPath(corpusRoot, document.uri.fsPath, Buffer.from(document.getText(), "utf8"), manual ? "manual" : "auto", attachments);
    if (pending !== null) this.enqueue(pending);
  }

  capturePackage(root: string, result: ReknownSaveResult): void {
    const reason = this.#packageReasons.get(root);
    this.#packageReasons.delete(root);
    const manual = reason === MANUAL_SAVE_REASON;
    if (!this.settings.enabled || (!manual && !this.settings.includeAutoSaves)) return;
    const corpusRoot = nearestCorpusForPath(root);
    if (corpusRoot === null) return;
    // A v2 publication is one save-history commit: manifest, index, changed
    // visible heads, and optional lineage are staged together. The separate
    // Renown revision ref already keeps every pinned blob reachable.
    const activationAttachments = [...new Set([
      result.indexPath,
      ...result.changedMembers.flatMap((member) => member.absolutePath === null ? [] : [member.absolutePath]),
      ...(result.lineagePath === null ? [] : [result.lineagePath]),
      ...result.supplementalPaths,
    ])];
    const manifest = pendingFromPath(corpusRoot, result.manifestPath, readFileSync(result.manifestPath), "rnd-activation", activationAttachments);
    if (manifest !== null) this.enqueue(manifest);
  }

  private enqueue(pending: PendingSave): void {
    this.#repositories.add(pending.repositoryRoot);
    this.#pending.set(`${pending.repositoryRoot}\0${pending.path}`, pending);
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = setTimeout(() => { this.#timer = null; this.flush(); }, 250);
  }

  flush(): readonly SaveCommitResult[] {
    const pending = [...this.#pending.values()];
    this.#pending.clear();
    if (pending.length === 0) return [];
    const batchId = computeSaveBatchId(pending.map((item) => ({ repositoryBaseline: item.repositoryBaseline, path: item.path, beforeSha256: item.beforeSha256, savedSha256: item.savedSha256 })));
    const sorted = pending.sort((a, b) => a.repositoryRoot.localeCompare(b.repositoryRoot) || a.path.localeCompare(b.path));
    const items = sorted.map((entry, index): SaveQueueItem => {
      const attachments = entry.attachments?.map((attachment) => ({
        path: attachment.path,
        beforeSha256: attachment.beforeSha256,
        savedSha256: attachment.savedSha256,
        snapshotBase64: attachment.snapshot.toString("base64"),
      }));
      return {
        schema: "renown-save-queue/1",
        corpusRoot: entry.corpusRoot,
        repositoryRoot: entry.repositoryRoot,
        repositoryBaseline: entry.repositoryBaseline,
        path: entry.path,
        beforeSha256: entry.beforeSha256,
        savedSha256: entry.savedSha256,
        snapshotBase64: entry.snapshot.toString("base64"),
        ...(attachments === undefined ? {} : { attachments }),
        batchId,
        batchIndex: index + 1,
        batchSize: sorted.length,
        saveReason: entry.saveReason,
        registryDigest: entry.registryDigest,
        metadata: this.settings.metadata,
        validators: this.settings.validators,
        queuedAt: new Date().toISOString(),
      };
    });
    for (const item of items) persist(item);
    const results: SaveCommitResult[] = [];
    for (const item of items) {
      const semanticLock = gitValue(item.repositoryRoot, ["rev-parse", "--path-format=absolute", "--git-path", "renown/semantic.lock"]);
      if (semanticLock !== null && existsSync(semanticLock)) {
        results.push({ ok: false, message: "semantic write has priority; save commit remains queued", item });
        continue;
      }
      const result = commitSaveQueueItem(item);
      results.push(result);
      if (result.ok) this.repositoryChanged(item.repositoryRoot);
      if (!result.ok) void vscodeApi().window.showWarningMessage(`Renown save commit queued for ${item.path}: ${result.message}`);
    }
    return results;
  }

  retry(repositoryRoot?: string): readonly SaveCommitResult[] {
    const roots = repositoryRoot === undefined ? [...this.#repositories] : [repositoryRoot];
    const results: SaveCommitResult[] = [];
    for (const root of roots) {
      const privateRoot = gitPrivate(root);
      if (privateRoot === null || !existsSync(privateRoot)) continue;
      for (const batch of readdirSync(privateRoot)) {
        const batchRoot = join(privateRoot, batch);
        for (const file of readdirSync(batchRoot).filter((name) => name.endsWith(".json")).sort()) {
          const item = JSON.parse(readFileSync(join(batchRoot, file), "utf8")) as SaveQueueItem;
          const result = commitSaveQueueItem(item);
          results.push(result);
          if (result.ok) this.repositoryChanged(item.repositoryRoot);
        }
      }
    }
    return results;
  }

  dispose(): void {
    if (this.#timer !== null) clearTimeout(this.#timer);
    for (const disposable of this.#disposables) disposable.dispose();
  }
}

function nearestCorpusForPath(path: string): string | null {
  let cursor = dirname(path);
  for (;;) {
    if (existsSync(join(cursor, "renown-registry.json"))) return cursor;
    const parent = dirname(cursor);
    if (parent === cursor) return null;
    cursor = parent;
  }
}

export function installSaveCommits(
  context: vscode.ExtensionContext,
  settings: SaveCommitSettings,
  corpusFor: (document: vscode.TextDocument) => string | null,
  repositoryChanged: (repositoryRoot: string) => void = () => undefined,
): SaveCommitManager {
  const api = vscodeApi();
  const manager = new SaveCommitManager(settings, corpusFor, repositoryChanged);
  manager.install(context);
  context.subscriptions.push(api.commands.registerCommand("renown.retrySaveCommits", () => {
    const results = manager.retry();
    const failures = results.filter((result) => !result.ok).length;
    void api.window.showInformationMessage(`Renown: retried ${String(results.length)} save commit(s); ${String(failures)} remain queued.`);
  }));
  return manager;
}
