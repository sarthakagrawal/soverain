/** {<This is the host-neutral `.rnd` document and revision engine. It has no VS Code dependency. Legacy v2 projections retain visible `.rn` heads and reachable Git blobs; v3 projections use Writ versions through the staged additions below. ^contract ^surface ^migration>} */
import { spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import {
  RENOWN_1_1_DIRECTIVE,
  eraseRenownGrammarDirective,
  markdownProfile,
  parseDocument,
} from "@soverain/renown-core";

export const RND_DOCUMENT_SCHEMA = "reknown/document@2" as const;
export const RND_SEQUENCE_INDEX_SCHEMA = "reknown/sequences@1" as const;
export const RND_REVISION_REF = "refs/renown/revisions";
export const RND_LINEAGE_FILE = ".renown/sequence-lineage.jsonl";
export const RND_SEQUENCE_INDEX_FILE = ".renown/sequences.json";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const OID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const EMPTY_SHA256 = createHash("sha256").update("").digest("hex");

export type Outcome<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

export interface RndManifestMemberV2 {
  readonly sequenceId: string;
  readonly pinnedBlob: string;
}

export interface RndManifestV2 {
  readonly schema: typeof RND_DOCUMENT_SCHEMA;
  readonly corpusId: string;
  readonly documentId: string;
  readonly title: string;
  readonly members: readonly RndManifestMemberV2[];
}

export interface SequenceIndexEntry {
  readonly path: string | null;
  readonly currentBlob: string;
}

export interface SequenceIndexV1 {
  readonly schema: typeof RND_SEQUENCE_INDEX_SCHEMA;
  readonly corpusId: string;
  readonly sequences: Readonly<Record<string, SequenceIndexEntry>>;
}

export type LooseHeadState = "current" | "newer" | "unrecorded" | "missing" | "detached";

export interface RndMemberSnapshot {
  readonly sequenceId: string;
  readonly pinnedBlob: string;
  readonly pinnedSource: string;
  readonly currentBlob: string;
  readonly currentPath: string | null;
  readonly absolutePath: string | null;
  readonly looseBlob: string | null;
  readonly looseSource: string | null;
  readonly looseState: LooseHeadState;
}

export interface RndSnapshot {
  readonly kind: "v2";
  readonly manifestPath: string;
  readonly corpusRoot: string;
  readonly repositoryRoot: string;
  readonly manifest: RndManifestV2;
  readonly index: SequenceIndexV1;
  readonly members: readonly RndMemberSnapshot[];
  readonly manifestBytes: string;
  readonly indexBytes: string;
  readonly repositoryBaseline: string;
  readonly revisionBaseline: string | null;
  readonly token: string;
}

export interface LegacyMemberSnapshot {
  readonly sequenceId: string;
  readonly source: string;
}

export interface LegacyRndSnapshot {
  readonly kind: "legacy";
  readonly manifestPath: string;
  readonly title: string;
  readonly packageId: string;
  readonly generationId: string;
  readonly members: readonly LegacyMemberSnapshot[];
  readonly token: string;
}

export type OpenRndSnapshot = RndSnapshot | LegacyRndSnapshot;

export interface ProjectionMemberSpan {
  readonly projectionStartByte: number;
  readonly projectionEndByte: number;
  readonly sequenceId: string;
  /** {<This is the v0.4 LSP compatibility alias. ^compatibility>} */
  readonly memberId: string;
  readonly pinnedBlob: string;
  readonly currentPath: string | null;
  /** {<This is the v0.4 LSP compatibility alias. ^compatibility>} */
  readonly memberPath: string;
  readonly memberStartByte: number;
  readonly memberEndByte: number;
}

export interface Projection {
  readonly text: string;
  readonly spans: readonly ProjectionMemberSpan[];
  readonly readonlyReason: string | null;
}

export interface ParsedProjection {
  readonly title: string;
  readonly sequences: readonly string[];
}

export interface SequenceUpdate {
  readonly sequenceId: string;
  readonly pinnedBlob: string;
  readonly currentBlob: string | null;
  readonly currentPath: string | null;
  readonly state: LooseHeadState;
  readonly applicable: boolean;
  readonly message: string;
}

export interface IdentityResolution {
  readonly ambiguityId: string;
  /** {<For a split, this zero-based projected sequence retains the predecessor id. ^contract ^identity>} */
  readonly retainedNextIndex?: number;
  /** {<For a merge, this is the predecessor identity retained by the merged sequence. ^contract ^identity>} */
  readonly retainedSequenceId?: string;
}

export interface IdentityAmbiguity {
  readonly id: string;
  readonly kind: "split" | "merge" | "many-to-many";
  readonly oldSequenceIds: readonly string[];
  readonly nextIndexes: readonly number[];
  readonly message: string;
}

export interface Divergence {
  readonly sequenceId: string;
  readonly pinnedBlob: string;
  readonly looseBlob: string;
  readonly projectionSource: string;
  readonly looseSource: string;
  readonly recorded: boolean;
}

export type PublishPreference = "projection" | "loose";

export interface PlanPublishOptions {
  readonly identities?: readonly IdentityResolution[];
  readonly divergences?: Readonly<Record<string, PublishPreference>>;
  /** {<These are host-prepared corpus-relative writes, including definition cards. ^contract ^boundary>} */
  readonly supplementalWrites?: readonly { readonly path: string; readonly contents: string; readonly beforeSha256: string | null }[];
}

export interface PlannedMember {
  readonly sequenceId: string;
  readonly source: string;
  readonly priorPinnedBlob: string | null;
  readonly priorCurrentPath: string | null;
}

export interface LineageRecord {
  readonly kind: "split" | "merge";
  readonly predecessors: readonly string[];
  readonly successors: readonly string[];
}

export interface PublishPlan {
  readonly kind: "publish";
  readonly snapshotToken: string;
  readonly manifestPath: string;
  readonly title: string;
  readonly documentId: string;
  readonly members: readonly PlannedMember[];
  readonly lineage: readonly LineageRecord[];
  readonly supplementalWrites: readonly { readonly path: string; readonly contents: string; readonly beforeSha256: string | null }[];
}

export interface ReconcileRequired {
  readonly kind: "reconcile";
  readonly snapshotToken: string;
  readonly ambiguities: readonly IdentityAmbiguity[];
  readonly divergences: readonly Divergence[];
  readonly message: string;
}

export type PublishPlanning = PublishPlan | ReconcileRequired;

export interface PublishResult {
  readonly changed: boolean;
  readonly snapshot: RndSnapshot;
  readonly changedMembers: readonly RndMemberSnapshot[];
  readonly manifestPath: string;
  readonly indexPath: string;
  readonly lineagePath: string | null;
  readonly transactionId: string | null;
  readonly supplementalPaths: readonly string[];
  /** {<These compatibility aliases remain until v0.4 save-history consumers migrate. ^compatibility ^migration>} */
  readonly generationId: string;
  readonly parentGeneration: string | null;
  readonly generationMembers: readonly {
    readonly memberId: string;
    readonly sequenceId: string;
    readonly source: string;
    readonly absolutePath: string;
  }[];
  readonly generationManifestPath: string;
}

export interface MigrationPreview {
  readonly ok: true;
  readonly legacyPath: string;
  readonly title: string;
  readonly packageId: string;
  readonly generationId: string;
  readonly members: readonly LegacyMemberSnapshot[];
  readonly recoveryPath: string;
}

export interface RnProjectionSnapshot {
  readonly path: string;
  readonly projection: Projection;
  readonly sourceHash: string;
}

interface ParsedSequenceIndex {
  readonly source: string;
  readonly value: SequenceIndexV1;
}

interface GitResult {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

function hash(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, child]) => `${JSON.stringify(key)}:${canonicalJson(child)}`)
    .join(",")}}`;
}

function git(root: string, args: readonly string[], input?: string | Buffer): GitResult {
  const result = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", input });
  return {
    status: result.status,
    stdout: String(result.stdout ?? "").trim(),
    stderr: String(result.stderr ?? result.error?.message ?? "").trim(),
  };
}

function gitValue(root: string, args: readonly string[]): string | null {
  const result = git(root, args);
  return result.status === 0 && result.stdout.length > 0 ? result.stdout : null;
}

function repositoryRoot(path: string): Outcome<string> {
  const root = gitValue(dirname(path), ["rev-parse", "--show-toplevel"]);
  return root === null
    ? { ok: false, message: `Renown documents require Git; initialize a repository containing "${path}" and retry.` }
    : { ok: true, value: resolve(root) };
}

function repositoryBaseline(root: string): string {
  return gitValue(root, ["rev-parse", "HEAD"]) ?? "unborn";
}

function safeFile(path: string): string | null {
  try {
    const info = lstatSync(path);
    return info.isFile() && !info.isSymbolicLink() ? readFileSync(path, "utf8") : null;
  } catch {
    return null;
  }
}

function safeDirectory(path: string): boolean {
  try {
    const info = lstatSync(path);
    return info.isDirectory() && !info.isSymbolicLink();
  } catch {
    return false;
  }
}

function pathWithin(root: string, path: string): string | null {
  const rel = relative(root, path).split(sep).join("/");
  return rel.length > 0 && !rel.startsWith("../") && !isAbsolute(rel) ? rel : null;
}

function corpusRootFor(path: string, repoRoot: string): string {
  let cursor = dirname(resolve(path));
  while (cursor === repoRoot || cursor.startsWith(`${repoRoot}${sep}`)) {
    if (existsSync(join(cursor, RND_SEQUENCE_INDEX_FILE)) || existsSync(join(cursor, "renown-registry.json"))) return cursor;
    if (cursor === repoRoot) break;
    cursor = dirname(cursor);
  }
  return repoRoot;
}

function parseJsonObject(source: string, label: string): Outcome<Record<string, unknown>> {
  let value: unknown;
  try { value = JSON.parse(source); } catch { return { ok: false, message: `${label} is not valid JSON` }; }
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? { ok: true, value: value as Record<string, unknown> }
    : { ok: false, message: `${label} must be a JSON object` };
}

export function parseRndManifest(source: string): Outcome<RndManifestV2> {
  const parsed = parseJsonObject(source, ".rnd manifest");
  if (!parsed.ok) return parsed;
  const object = parsed.value;
  if (Object.keys(object).sort().join(",") !== "corpusId,documentId,members,schema,title") {
    return { ok: false, message: ".rnd manifest has missing or unknown fields" };
  }
  if (object.schema !== RND_DOCUMENT_SCHEMA || typeof object.corpusId !== "string" || !UUID.test(object.corpusId)
    || typeof object.documentId !== "string" || !UUID.test(object.documentId)
    || typeof object.title !== "string" || object.title.trim().length === 0 || /[\r\n]/.test(object.title) || !Array.isArray(object.members) || object.members.length === 0) {
    return { ok: false, message: ".rnd manifest fields do not satisfy reknown/document@2" };
  }
  const members: RndManifestMemberV2[] = [];
  const seen = new Set<string>();
  for (const raw of object.members) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ok: false, message: ".rnd member must be an object" };
    const member = raw as Record<string, unknown>;
    if (Object.keys(member).sort().join(",") !== "pinnedBlob,sequenceId"
      || typeof member.sequenceId !== "string" || !UUID.test(member.sequenceId) || seen.has(member.sequenceId)
      || typeof member.pinnedBlob !== "string" || !OID.test(member.pinnedBlob)) {
      return { ok: false, message: ".rnd member has an invalid/duplicate sequenceId or Git blob" };
    }
    seen.add(member.sequenceId);
    members.push({ sequenceId: member.sequenceId, pinnedBlob: member.pinnedBlob });
  }
  return { ok: true, value: { schema: RND_DOCUMENT_SCHEMA, corpusId: object.corpusId, documentId: object.documentId, title: object.title, members } };
}

export function parseSequenceIndex(source: string): Outcome<SequenceIndexV1> {
  const parsed = parseJsonObject(source, "sequence index");
  if (!parsed.ok) return parsed;
  const object = parsed.value;
  if (Object.keys(object).sort().join(",") !== "corpusId,schema,sequences" || object.schema !== RND_SEQUENCE_INDEX_SCHEMA
    || typeof object.corpusId !== "string" || !UUID.test(object.corpusId)
    || typeof object.sequences !== "object" || object.sequences === null || Array.isArray(object.sequences)) {
    return { ok: false, message: "sequence index fields do not satisfy reknown/sequences@1" };
  }
  const sequences: Record<string, SequenceIndexEntry> = {};
  const paths = new Set<string>();
  for (const [sequenceId, raw] of Object.entries(object.sequences as Record<string, unknown>)) {
    if (!UUID.test(sequenceId) || typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ok: false, message: "sequence index has an invalid sequence entry" };
    const entry = raw as Record<string, unknown>;
    if (Object.keys(entry).sort().join(",") !== "currentBlob,path" || (entry.path !== null && typeof entry.path !== "string")
      || typeof entry.currentBlob !== "string" || !OID.test(entry.currentBlob)) return { ok: false, message: `sequence index entry ${sequenceId} is invalid` };
    const path = entry.path as string | null;
    if (path !== null && (path.length === 0 || path.includes("\\") || isAbsolute(path) || !path.split("/").every((part) => part.length > 0 && part !== "." && part !== "..") || paths.has(path))) return { ok: false, message: `sequence index path for ${sequenceId} is unsafe or duplicated` };
    if (path !== null) paths.add(path);
    sequences[sequenceId] = { path, currentBlob: entry.currentBlob };
  }
  return { ok: true, value: { schema: RND_SEQUENCE_INDEX_SCHEMA, corpusId: object.corpusId, sequences } };
}

function readIndex(corpusRoot: string): Outcome<ParsedSequenceIndex> {
  const path = join(corpusRoot, RND_SEQUENCE_INDEX_FILE);
  const source = safeFile(path);
  if (source === null) return { ok: false, message: `sequence index is missing at "${path}"; restore it from Git or migrate the document again.` };
  const parsed = parseSequenceIndex(source);
  return parsed.ok ? { ok: true, value: { source, value: parsed.value } } : parsed;
}

function hashObject(root: string, source: string, write: boolean): Outcome<string> {
  const result = git(root, ["hash-object", ...(write ? ["-w"] : []), "--stdin"], source);
  return result.status === 0 && OID.test(result.stdout)
    ? { ok: true, value: result.stdout }
    : { ok: false, message: `Git could not ${write ? "record" : "hash"} a sequence (${result.stderr || "hash-object failed"}).` };
}

function readBlob(root: string, oid: string): Outcome<string> {
  const type = git(root, ["cat-file", "-t", oid]);
  if (type.status !== 0 || type.stdout !== "blob") {
    return { ok: false, message: `Git blob ${oid} is unavailable. Fetch full history (the clone may be shallow), restore ${RND_REVISION_REF}, or recover from the originating repository.` };
  }
  const result = spawnSync("git", ["-C", root, "cat-file", "blob", oid], { encoding: "buffer" });
  return result.status === 0
    ? { ok: true, value: Buffer.from(result.stdout ?? []).toString("utf8") }
    : { ok: false, message: `Git blob ${oid} could not be read.` };
}

function byteSlice(source: string, start: number, end: number): string {
  return Buffer.from(source, "utf8").subarray(start, end).toString("utf8");
}

interface SourceSequence {
  readonly source: string;
  readonly startByte: number;
  readonly endByte: number;
}

function topLevelSequences(source: string, documentId: string): Outcome<readonly SourceSequence[]> {
  const parsed = parseDocument(source, { documentId: documentId as never, profile: markdownProfile });
  if (!parsed.ok) return { ok: false, message: `Renown parse failed (${parsed.diagnostics.map((finding) => finding.code).join(", ")}).` };
  const records = [...parsed.graph.sequences.values()]
    .filter((record) => record.virtualKind === null && record.sequence[0] === parsed.documentRootId && record.span !== null)
    .sort((a, b) => a.span!.startByte - b.span!.startByte);
  return { ok: true, value: records.map((record) => ({
    source: byteSlice(source, record.span!.startByte, record.span!.endByte),
    startByte: record.span!.startByte,
    endByte: record.span!.endByte,
  })) };
}

function oneCanonicalSequence(source: string, id: string): boolean {
  const parsed = topLevelSequences(source, id);
  if (!parsed.ok || parsed.value.length !== 1) return false;
  const sequence = parsed.value[0]!;
  const bytes = Buffer.from(source, "utf8");
  const before = bytes.subarray(0, sequence.startByte).toString("utf8");
  const after = bytes.subarray(sequence.endByte).toString("utf8");
  return eraseRenownGrammarDirective(before).trim().length === 0 && after.trim().length === 0;
}

/** {<New visible `.rn` heads default to 1.1 and retain an existing declaration. ^contract ^default>} */
function declaredMemberSource(source: string): string {
  const normalized = source.endsWith("\n") ? source : `${source}\n`;
  return normalized.startsWith(`${RENOWN_1_1_DIRECTIVE}\n`) || normalized.startsWith(`${RENOWN_1_1_DIRECTIVE}\r\n`)
    ? normalized
    : `${RENOWN_1_1_DIRECTIVE}\n${normalized}`;
}

/** {<This returns the one sequence shown in the composite projection without document-control syntax. ^contract ^projection>} */
function visibleMemberSource(source: string, id: string): string | null {
  const parsed = topLevelSequences(source, id);
  if (!parsed.ok || parsed.value.length !== 1) return null;
  const sequence = parsed.value[0]!.source;
  return sequence.endsWith("\n") ? sequence : `${sequence}\n`;
}

export function parseProjection(text: string): Outcome<ParsedProjection> {
  const newline = text.indexOf("\n");
  const firstLine = newline === -1 ? text : text.slice(0, newline);
  const title = /^# ([^\r\n]+?)\s*$/.exec(firstLine);
  if (title === null || title[1]!.trim().length === 0) return { ok: false, message: "projection must begin with exactly one '# Title' line" };
  const body = newline === -1 ? "" : text.slice(newline + 1);
  const parsed = topLevelSequences(body, "reknown-projection.rn");
  if (!parsed.ok) return parsed;
  if (parsed.value.length === 0) return { ok: false, message: "projection must contain at least one top-level canonical sequence" };
  const bytes = Buffer.from(body, "utf8");
  let cursor = 0;
  const sequences: string[] = [];
  for (const sequence of parsed.value) {
    const gap = bytes.subarray(cursor, sequence.startByte).toString("utf8");
    if (gap.trim().length !== 0) return { ok: false, message: "projection contains authored prose or a heading outside a top-level sequence; no files were changed" };
    const normalized = sequence.source.endsWith("\n") ? sequence.source : `${sequence.source}\n`;
    if (!oneCanonicalSequence(normalized, `projection-${String(sequences.length)}.rn`)) return { ok: false, message: "projection member is not exactly one canonical top-level sequence" };
    sequences.push(normalized);
    cursor = sequence.endByte;
  }
  if (bytes.subarray(cursor).toString("utf8").trim().length !== 0) return { ok: false, message: "projection has unaccounted authored bytes after its last sequence; no files were changed" };
  return { ok: true, value: { title: title[1]!.trim(), sequences } };
}

function manifestText(manifest: RndManifestV2): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

function indexText(index: SequenceIndexV1): string {
  const sequences = Object.fromEntries(Object.entries(index.sequences).sort(([a], [b]) => a.localeCompare(b)));
  return `${JSON.stringify({ schema: index.schema, corpusId: index.corpusId, sequences }, null, 2)}\n`;
}

function snapshotToken(snapshot: Omit<RndSnapshot, "token">): string {
  return hash(canonicalJson({
    path: snapshot.manifestPath,
    manifest: hash(snapshot.manifestBytes),
    index: hash(snapshot.indexBytes),
    head: snapshot.repositoryBaseline,
    ref: snapshot.revisionBaseline,
    loose: snapshot.members.map((member) => [member.sequenceId, member.looseBlob, member.looseState]),
  }));
}

function readV2(path: string): Outcome<RndSnapshot> {
  const source = safeFile(path);
  if (source === null) return { ok: false, message: `"${path}" must be a regular, non-symbolic .rnd manifest.` };
  const manifest = parseRndManifest(source);
  if (!manifest.ok) return manifest;
  const repo = repositoryRoot(path);
  if (!repo.ok) return repo;
  const corpusRoot = corpusRootFor(path, repo.value);
  const indexed = readIndex(corpusRoot);
  if (!indexed.ok) return indexed;
  if (indexed.value.value.corpusId !== manifest.value.corpusId) return { ok: false, message: `repository/corpus mismatch: ${basename(path)} belongs to corpus ${manifest.value.corpusId}, but this sequence index is ${indexed.value.value.corpusId}. Restore the matching index or migrate explicitly.` };
  const members: RndMemberSnapshot[] = [];
  for (const pinned of manifest.value.members) {
    const entry = indexed.value.value.sequences[pinned.sequenceId];
    if (entry === undefined) return { ok: false, message: `sequence ${pinned.sequenceId} is absent from ${RND_SEQUENCE_INDEX_FILE}; restore the index from Git.` };
    const pinnedSource = readBlob(repo.value, pinned.pinnedBlob);
    if (!pinnedSource.ok) return pinnedSource;
    if (!oneCanonicalSequence(pinnedSource.value, `${pinned.sequenceId}.rn`)) return { ok: false, message: `pinned blob ${pinned.pinnedBlob} for ${pinned.sequenceId} is not one canonical top-level sequence.` };
    let absolutePath: string | null = null;
    let looseSource: string | null = null;
    let looseBlob: string | null = null;
    let looseState: LooseHeadState = "detached";
    if (entry.path !== null) {
      absolutePath = join(corpusRoot, entry.path);
      if (pathWithin(corpusRoot, absolutePath) === null) return { ok: false, message: `sequence ${pinned.sequenceId} points outside its corpus.` };
      looseSource = safeFile(absolutePath);
      if (looseSource === null) {
        looseState = "missing";
      } else {
        const observed = hashObject(repo.value, looseSource, false);
        if (!observed.ok) return observed;
        looseBlob = observed.value;
        looseState = looseBlob !== entry.currentBlob ? "unrecorded" : entry.currentBlob === pinned.pinnedBlob ? "current" : "newer";
      }
    }
    members.push({ sequenceId: pinned.sequenceId, pinnedBlob: pinned.pinnedBlob, pinnedSource: pinnedSource.value, currentBlob: entry.currentBlob, currentPath: entry.path, absolutePath, looseBlob, looseSource, looseState });
  }
  const withoutToken: Omit<RndSnapshot, "token"> = {
    kind: "v2",
    manifestPath: resolve(path),
    corpusRoot,
    repositoryRoot: repo.value,
    manifest: manifest.value,
    index: indexed.value.value,
    members,
    manifestBytes: source,
    indexBytes: indexed.value.source,
    repositoryBaseline: repositoryBaseline(repo.value),
    revisionBaseline: gitValue(repo.value, ["rev-parse", "--verify", RND_REVISION_REF]),
  };
  return { ok: true, value: { ...withoutToken, token: snapshotToken(withoutToken) } };
}

interface LegacyPackageManifest {
  readonly schema: "reknown/package@1";
  readonly packageId: string;
  readonly title: string;
  readonly currentGeneration: string;
}

interface LegacyGenerationManifest {
  readonly schema: "reknown/generation@1";
  readonly generationId: string;
  readonly parentGeneration: string | null;
  readonly members: readonly { readonly memberId: string; readonly path: string; readonly sha256: string }[];
}

export function parseLegacyPackageManifest(source: string): Outcome<LegacyPackageManifest> {
  const parsed = parseJsonObject(source, "legacy package manifest");
  if (!parsed.ok) return parsed;
  const o = parsed.value;
  if (Object.keys(o).sort().join(",") !== "currentGeneration,packageId,schema,title" || o.schema !== "reknown/package@1"
    || typeof o.packageId !== "string" || !UUID.test(o.packageId) || typeof o.currentGeneration !== "string" || !UUID.test(o.currentGeneration)
    || typeof o.title !== "string" || o.title.trim().length === 0) return { ok: false, message: "legacy package manifest is invalid" };
  return { ok: true, value: { schema: "reknown/package@1", packageId: o.packageId, title: o.title, currentGeneration: o.currentGeneration } };
}

export function parseLegacyGenerationManifest(source: string): Outcome<LegacyGenerationManifest> {
  const parsed = parseJsonObject(source, "legacy generation manifest");
  if (!parsed.ok) return parsed;
  const o = parsed.value;
  if (Object.keys(o).sort().join(",") !== "generationId,members,parentGeneration,schema" || o.schema !== "reknown/generation@1"
    || typeof o.generationId !== "string" || !UUID.test(o.generationId) || (o.parentGeneration !== null && (typeof o.parentGeneration !== "string" || !UUID.test(o.parentGeneration)))
    || !Array.isArray(o.members)) return { ok: false, message: "legacy generation manifest is invalid" };
  const members: { memberId: string; path: string; sha256: string }[] = [];
  const seen = new Set<string>();
  for (const raw of o.members) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ok: false, message: "legacy generation member is invalid" };
    const m = raw as Record<string, unknown>;
    if (Object.keys(m).sort().join(",") !== "memberId,path,sha256" || typeof m.memberId !== "string" || !UUID.test(m.memberId) || seen.has(m.memberId)
      || m.path !== `members/${m.memberId}.rn` || typeof m.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(m.sha256)) return { ok: false, message: "legacy generation member is invalid" };
    seen.add(m.memberId);
    members.push({ memberId: m.memberId, path: m.path, sha256: m.sha256 });
  }
  return { ok: true, value: { schema: "reknown/generation@1", generationId: o.generationId, parentGeneration: o.parentGeneration as string | null, members } };
}

function readLegacy(path: string): Outcome<LegacyRndSnapshot> {
  const packageSource = safeFile(join(path, "reknown-package.json"));
  if (packageSource === null) return { ok: false, message: "legacy .rnd package manifest is missing" };
  const pkg = parseLegacyPackageManifest(packageSource);
  if (!pkg.ok) return pkg;
  const generationRoot = join(path, ".generations", pkg.value.currentGeneration);
  const generationSource = safeFile(join(generationRoot, "generation.json"));
  if (generationSource === null) return { ok: false, message: "legacy current generation is missing" };
  const generation = parseLegacyGenerationManifest(generationSource);
  if (!generation.ok) return generation;
  if (generation.value.generationId !== pkg.value.currentGeneration) return { ok: false, message: "legacy package pointer and generation disagree" };
  const members: LegacyMemberSnapshot[] = [];
  for (const member of generation.value.members) {
    const source = safeFile(join(generationRoot, member.path));
    if (source === null || hash(source) !== member.sha256 || !oneCanonicalSequence(source, member.memberId)) return { ok: false, message: `legacy member ${member.memberId} is missing, invalid, or changed` };
    members.push({ sequenceId: member.memberId, source });
  }
  return { ok: true, value: { kind: "legacy", manifestPath: resolve(path), title: pkg.value.title, packageId: pkg.value.packageId, generationId: generation.value.generationId, members, token: hash(packageSource + generationSource + members.map((m) => m.source).join("\0")) } };
}

export function openRnd(path: string): Outcome<OpenRndSnapshot> {
  if (!path.endsWith(".rnd")) return { ok: false, message: `"${path}" is not a .rnd path` };
  if (safeDirectory(path)) return readLegacy(path);
  return readV2(path);
}

export function project(snapshot: OpenRndSnapshot): Projection {
  const title = snapshot.kind === "v2" ? snapshot.manifest.title : snapshot.title;
  const members = snapshot.kind === "v2"
    ? snapshot.members.map((member) => ({ sequenceId: member.sequenceId, source: member.pinnedSource, pinnedBlob: member.pinnedBlob, currentPath: member.currentPath }))
    : snapshot.members.map((member) => ({ sequenceId: member.sequenceId, source: member.source, pinnedBlob: hash(member.source), currentPath: null }));
  let text = `# ${title}\n\n`;
  const spans: ProjectionMemberSpan[] = [];
  for (let index = 0; index < members.length; index++) {
    const member = members[index]!;
    const parsed = topLevelSequences(member.source, member.sequenceId);
    const sequence = parsed.ok && parsed.value.length === 1
      ? parsed.value[0]!
      : { source: member.source, startByte: 0, endByte: Buffer.byteLength(member.source, "utf8") };
    const body = sequence.source.trimEnd();
    const start = Buffer.byteLength(text, "utf8");
    text += body;
    const end = Buffer.byteLength(text, "utf8");
    spans.push({
      projectionStartByte: start,
      projectionEndByte: end,
      sequenceId: member.sequenceId,
      memberId: member.sequenceId,
      pinnedBlob: member.pinnedBlob,
      currentPath: member.currentPath,
      memberPath: member.currentPath ?? "",
      memberStartByte: sequence.startByte,
      memberEndByte: sequence.startByte + Buffer.byteLength(body, "utf8"),
    });
    text += index === members.length - 1 ? "\n" : "\n\n";
  }
  return { text, spans, readonlyReason: snapshot.kind === "legacy" ? "Legacy .rnd packages are read-only until explicitly migrated." : null };
}

function exactAssignments(oldMembers: readonly RndMemberSnapshot[], nextSources: readonly string[]): { assigned: (string | null)[]; used: Set<string> } {
  const assigned = new Array<string | null>(nextSources.length).fill(null);
  const used = new Set<string>();
  for (let next = 0; next < nextSources.length; next++) {
    const match = oldMembers.find(
      (member) =>
        !used.has(member.sequenceId) &&
        visibleMemberSource(member.pinnedSource, member.sequenceId) === nextSources[next],
    );
    if (match !== undefined) { assigned[next] = match.sequenceId; used.add(match.sequenceId); }
  }
  return { assigned, used };
}

interface IdentityAssignment {
  readonly ids: readonly string[];
  readonly ambiguities: readonly IdentityAmbiguity[];
  readonly lineage: readonly LineageRecord[];
}

function assignIdentities(snapshot: RndSnapshot, nextSources: readonly string[], resolutions: readonly IdentityResolution[], uuid: () => string): IdentityAssignment {
  const { assigned, used } = exactAssignments(snapshot.members, nextSources);
  const oldRemaining = snapshot.members.filter((member) => !used.has(member.sequenceId));
  const nextRemaining = nextSources.map((_, index) => index).filter((index) => assigned[index] === null);
  if (oldRemaining.length === nextRemaining.length) {
    for (let at = 0; at < oldRemaining.length; at++) assigned[nextRemaining[at]!] = oldRemaining[at]!.sequenceId;
    return { ids: assigned.map((id) => id ?? uuid()), ambiguities: [], lineage: [] };
  }
  if (oldRemaining.length === 0) return { ids: assigned.map((id) => id ?? uuid()), ambiguities: [], lineage: [] };
  if (nextRemaining.length === 0) return { ids: assigned.map((id) => id ?? uuid()), ambiguities: [], lineage: [] };
  const kind: IdentityAmbiguity["kind"] = oldRemaining.length === 1 ? "split" : nextRemaining.length === 1 ? "merge" : "many-to-many";
  const ambiguity: IdentityAmbiguity = {
    id: hash(`${snapshot.token}\0${oldRemaining.map((m) => m.sequenceId).join(",")}\0${nextRemaining.join(",")}`).slice(0, 16),
    kind,
    oldSequenceIds: oldRemaining.map((member) => member.sequenceId),
    nextIndexes: nextRemaining,
    message: kind === "split"
      ? "One prior sequence became several. Choose which result retains its identity; the others receive new identities."
      : kind === "merge"
        ? "Several prior sequences became one. Choose the retained identity; all predecessors remain in lineage."
        : "Several sequences changed shape at once. Resolve identities explicitly before saving.",
  };
  const resolution = resolutions.find((item) => item.ambiguityId === ambiguity.id);
  if (resolution === undefined
    || (resolution.retainedSequenceId !== undefined && !ambiguity.oldSequenceIds.includes(resolution.retainedSequenceId))
    || (resolution.retainedNextIndex !== undefined && !ambiguity.nextIndexes.includes(resolution.retainedNextIndex))) {
    return { ids: assigned.map((id) => id ?? ""), ambiguities: [ambiguity], lineage: [] };
  }
  if (kind === "split") {
    const retainedNext = resolution.retainedNextIndex ?? nextRemaining[0]!;
    assigned[retainedNext] = oldRemaining[0]!.sequenceId;
  } else if (kind === "merge") {
    assigned[nextRemaining[0]!] = resolution.retainedSequenceId ?? oldRemaining[0]!.sequenceId;
  } else {
    return { ids: assigned.map((id) => id ?? ""), ambiguities: [ambiguity], lineage: [] };
  }
  const ids = assigned.map((id) => id ?? uuid());
  const successors = nextRemaining.map((index) => ids[index]!);
  return {
    ids,
    ambiguities: [],
    lineage: [{ kind: kind as "split" | "merge", predecessors: oldRemaining.map((member) => member.sequenceId), successors }],
  };
}

function currentSnapshotMatches(snapshot: RndSnapshot): Outcome<true> {
  const current = readV2(snapshot.manifestPath);
  if (!current.ok) return current as Outcome<true>;
  if (current.value.token !== snapshot.token) return { ok: false, message: "The .rnd manifest, sequence index, loose head, revision ref, or repository baseline changed after this editor opened. Reload and compare before saving; Renown never uses last-writer-wins." };
  return { ok: true, value: true };
}

function planFromSnapshot(snapshot: RndSnapshot, text: string, options: PlanPublishOptions, uuid: () => string): Outcome<PublishPlanning> {
  const parsed = parseProjection(text);
  if (!parsed.ok) return parsed;
  const identity = assignIdentities(snapshot, parsed.value.sequences, options.identities ?? [], uuid);
  const divergences: Divergence[] = [];
  const oldById = new Map(snapshot.members.map((member) => [member.sequenceId, member]));
  for (let index = 0; index < identity.ids.length; index++) {
    const member = oldById.get(identity.ids[index]!);
    if (
      member === undefined ||
      visibleMemberSource(member.pinnedSource, member.sequenceId) === parsed.value.sequences[index] ||
      member.looseBlob === null ||
      member.looseBlob === member.pinnedBlob
    ) continue;
    if (options.divergences?.[member.sequenceId] === undefined) divergences.push({
      sequenceId: member.sequenceId,
      pinnedBlob: member.pinnedBlob,
      looseBlob: member.looseBlob,
      projectionSource: parsed.value.sequences[index]!,
      looseSource: member.looseSource!,
      recorded: member.looseState !== "unrecorded",
    });
  }
  if (identity.ambiguities.length > 0 || divergences.length > 0) return { ok: true, value: {
    kind: "reconcile",
    snapshotToken: snapshot.token,
    ambiguities: identity.ambiguities,
    divergences,
    message: identity.ambiguities.length > 0
      ? "Sequence identity is ambiguous. Resolve the split/merge before saving."
      : "The loose .rn head and this projection both diverged from the pinned revision. Compare them and choose a result before saving.",
  } };
  const members = identity.ids.map((sequenceId, index): PlannedMember => {
    const old = oldById.get(sequenceId);
    const preference = options.divergences?.[sequenceId];
    const projected = parsed.value.sequences[index]!;
    const source = preference === "loose" && old?.looseSource !== null && old?.looseSource !== undefined
      ? old.looseSource
      : old !== undefined && visibleMemberSource(old.pinnedSource, old.sequenceId) === projected
        ? old.pinnedSource
        : declaredMemberSource(projected);
    return { sequenceId, source, priorPinnedBlob: old?.pinnedBlob ?? null, priorCurrentPath: old?.currentPath ?? null };
  });
  return { ok: true, value: { kind: "publish", snapshotToken: snapshot.token, manifestPath: snapshot.manifestPath, title: parsed.value.title, documentId: snapshot.manifest.documentId, members, lineage: identity.lineage, supplementalWrites: options.supplementalWrites ?? [] } };
}

interface TransactionWrite {
  readonly path: string;
  readonly source: string;
}

interface JournalFile {
  readonly path: string;
  readonly existed: boolean;
  readonly bytes: string;
}

interface Journal {
  readonly schema: "reknown/rnd-transaction@1";
  readonly id: string;
  readonly state: "prepared" | "published";
  readonly revisionBefore: string | null;
  readonly revisionAfter: string | null;
  readonly files: readonly JournalFile[];
}

function fsyncDirectory(path: string): void {
  let fd: number | null = null;
  try { fd = openSync(path, "r"); fsyncSync(fd); } catch { /* {<Directory synchronization is best-effort where the platform rejects it. ^why ^portability>} */ } finally { if (fd !== null) closeSync(fd); }
}

function atomicWrite(path: string, source: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = join(dirname(path), `.${basename(path)}.${randomBytes(8).toString("hex")}.tmp`);
  const fd = openSync(temporary, "wx", 0o600);
  try { writeFileSync(fd, source); fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(temporary, path);
  fsyncDirectory(dirname(path));
}

function gitPrivate(root: string): Outcome<string> {
  const path = gitValue(root, ["rev-parse", "--path-format=absolute", "--git-path", "renown/rnd-transactions"]);
  return path === null ? { ok: false, message: "Git private transaction storage is unavailable." } : { ok: true, value: path };
}

function journalPath(root: string, id: string): Outcome<string> {
  const privateRoot = gitPrivate(root);
  return privateRoot.ok ? { ok: true, value: join(privateRoot.value, `${id}.json`) } : privateRoot;
}

function restoreJournal(root: string, journal: Journal): void {
  for (const file of journal.files) {
    if (file.existed) atomicWrite(file.path, Buffer.from(file.bytes, "base64").toString("utf8"));
    else if (existsSync(file.path)) unlinkSync(file.path);
  }
  if (journal.revisionAfter !== null) {
    if (journal.revisionBefore === null) git(root, ["update-ref", "-d", RND_REVISION_REF, journal.revisionAfter]);
    else git(root, ["update-ref", RND_REVISION_REF, journal.revisionBefore, journal.revisionAfter]);
  }
}

export function recoverRndTransactions(path: string): Outcome<number> {
  const repo = repositoryRoot(path);
  if (!repo.ok) return repo;
  const privateRoot = gitPrivate(repo.value);
  if (!privateRoot.ok) return privateRoot;
  if (!existsSync(privateRoot.value)) return { ok: true, value: 0 };
  const result = git(repo.value, ["rev-parse", "--git-dir"]);
  if (result.status !== 0) return { ok: false, message: "Git transaction recovery is unavailable." };
  let recovered = 0;
  for (const name of readdirSync(privateRoot.value).filter((item) => item.endsWith(".json")).sort()) {
    const file = join(privateRoot.value, name);
    try {
      const journal = JSON.parse(readFileSync(file, "utf8")) as Journal;
      if (journal.state === "prepared") {
        const current = gitValue(repo.value, ["rev-parse", "--verify", RND_REVISION_REF]);
        const message = current === null ? "" : gitValue(repo.value, ["show", "-s", "--format=%B", current]) ?? "";
        const transactionRef = message.includes(`Renown-Transaction: ${journal.id}`) ? current : null;
        restoreJournal(repo.value, { ...journal, revisionAfter: transactionRef });
      }
      unlinkSync(file);
      recovered++;
    } catch (error) {
      return { ok: false, message: `Renown found an unreadable interrupted transaction at "${file}" (${error instanceof Error ? error.message : String(error)}). Preserve it and recover manually.` };
    }
  }
  return { ok: true, value: recovered };
}

function recordRevision(root: string, blobs: readonly { readonly sequenceId: string; readonly blob: string }[], expected: string | null, transactionId: string): Outcome<string> {
  if (blobs.length === 0) return { ok: true, value: expected ?? "" };
  const lines = blobs.map((item, index) => `100644 blob ${item.blob}\t${item.sequenceId}-${String(index)}.rn`).join("\n") + "\n";
  const tree = git(root, ["mktree"], lines);
  if (tree.status !== 0 || !OID.test(tree.stdout)) return { ok: false, message: `Git could not create the Renown revision tree (${tree.stderr || "mktree failed"}).` };
  const commitArgs = ["commit-tree", tree.stdout, ...(expected === null ? [] : ["-p", expected])];
  const commit = spawnSync("git", ["-C", root, ...commitArgs], {
    encoding: "utf8",
    input: `Renown sequence revisions\n\n${blobs.map((item) => `${item.sequenceId} ${item.blob}`).join("\n")}\n\nRenown-Transaction: ${transactionId}\n`,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Renown Bot",
      GIT_AUTHOR_EMAIL: "renown-bot@localhost",
      GIT_COMMITTER_NAME: "Renown Bot",
      GIT_COMMITTER_EMAIL: "renown-bot@localhost",
    },
  });
  const oid = String(commit.stdout ?? "").trim();
  if (commit.status !== 0 || !OID.test(oid)) return { ok: false, message: `Git could not create the Renown revision commit (${String(commit.stderr ?? "commit-tree failed").trim()}).` };
  const update = expected === null ? git(root, ["update-ref", RND_REVISION_REF, oid, "0".repeat(oid.length)]) : git(root, ["update-ref", RND_REVISION_REF, oid, expected]);
  return update.status === 0 ? { ok: true, value: oid } : { ok: false, message: `Renown revision history moved concurrently (${update.stderr || "update-ref rejected"}). Reload before saving.` };
}

function applyTransaction(root: string, writes: readonly TransactionWrite[], blobs: readonly { readonly sequenceId: string; readonly blob: string }[], expectedRef: string | null, id: string): Outcome<{ readonly revision: string | null }> {
  const pathResult = journalPath(root, id);
  if (!pathResult.ok) return pathResult;
  const files = writes.map((write): JournalFile => {
    const before = safeFile(write.path);
    return { path: write.path, existed: before !== null, bytes: Buffer.from(before ?? "", "utf8").toString("base64") };
  });
  let journal: Journal = { schema: "reknown/rnd-transaction@1", id, state: "prepared", revisionBefore: expectedRef, revisionAfter: null, files };
  mkdirSync(dirname(pathResult.value), { recursive: true });
  atomicWrite(pathResult.value, `${canonicalJson(journal)}\n`);
  let revision: string | null = expectedRef;
  try {
    for (const write of writes) atomicWrite(write.path, write.source);
    const recorded = recordRevision(root, blobs, expectedRef, id);
    if (!recorded.ok) throw new Error(recorded.message);
    revision = recorded.value || expectedRef;
    journal = { ...journal, state: "published", revisionAfter: revision };
    atomicWrite(pathResult.value, `${canonicalJson(journal)}\n`);
    unlinkSync(pathResult.value);
    return { ok: true, value: { revision } };
  } catch (error) {
    restoreJournal(root, { ...journal, revisionAfter: revision });
    if (existsSync(pathResult.value)) unlinkSync(pathResult.value);
    return { ok: false, message: `Renown transaction ${id} was rolled back (${error instanceof Error ? error.message : String(error)}).` };
  }
}

function slug(source: string): string {
  const words = source.replace(/\^?[a-z][a-z0-9_-]*/gi, (word) => word.replace(/^\^/, "")).match(/[A-Za-z0-9]+/g)?.slice(0, 5).join("-").toLowerCase() ?? "sequence";
  return words.replace(/^-+|-+$/g, "").slice(0, 48) || "sequence";
}

function defaultHeadPath(manifestPath: string, sequenceId: string, source: string, corpusRoot: string): string {
  const relativeManifest = pathWithin(corpusRoot, manifestPath) ?? basename(manifestPath);
  return `${relativeManifest}.parts/${slug(source)}--${sequenceId.slice(0, 8)}.rn`;
}

function uniqueHeadPath(candidate: string, sequenceId: string, index: SequenceIndexV1): string {
  const owner = Object.entries(index.sequences).find(([, entry]) => entry.path === candidate)?.[0];
  if (owner === undefined || owner === sequenceId) return candidate;
  const dot = candidate.lastIndexOf(".rn");
  return `${candidate.slice(0, dot)}-${sequenceId.slice(8, 12)}.rn`;
}

function publishPlan(snapshot: RndSnapshot, plan: PublishPlan): Outcome<PublishResult> {
  const cas = currentSnapshotMatches(snapshot);
  if (!cas.ok) return cas as Outcome<PublishResult>;
  const nextIndexEntries: Record<string, SequenceIndexEntry> = { ...snapshot.index.sequences };
  const oldById = new Map(snapshot.members.map((member) => [member.sequenceId, member]));
  const manifestMembers: RndManifestMemberV2[] = [];
  const writes: TransactionWrite[] = [];
  const blobsToRecord: { sequenceId: string; blob: string }[] = [];
  const changedIds = new Set<string>();
  for (const member of plan.members) {
    if (!UUID.test(member.sequenceId) || !oneCanonicalSequence(member.source, member.sequenceId)) return { ok: false, message: `planned sequence ${member.sequenceId} is invalid` };
    const blob = hashObject(snapshot.repositoryRoot, member.source, true);
    if (!blob.ok) return blob;
    const old = oldById.get(member.sequenceId);
    const changed = old === undefined || old.pinnedBlob !== blob.value;
    const projectionChanged = old === undefined || old.pinnedSource !== member.source;
    let path = old?.currentPath ?? null;
    if (path === null) path = uniqueHeadPath(defaultHeadPath(snapshot.manifestPath, member.sequenceId, member.source, snapshot.corpusRoot), member.sequenceId, snapshot.index);
    if (projectionChanged) {
      // {<A projection choice never erases an unrecorded competing loose revision. Its blob enters the append-only ref before the visible head is replaced. ^invariant ^preservation>}
      if (old?.looseState === "unrecorded" && old.looseSource !== null && old.looseSource !== member.source) {
        const competing = hashObject(snapshot.repositoryRoot, old.looseSource, true);
        if (!competing.ok) return competing;
        blobsToRecord.push({ sequenceId: member.sequenceId, blob: competing.value });
      }
      writes.push({ path: join(snapshot.corpusRoot, path), source: member.source });
      nextIndexEntries[member.sequenceId] = { path, currentBlob: blob.value };
      if (changed) { blobsToRecord.push({ sequenceId: member.sequenceId, blob: blob.value }); changedIds.add(member.sequenceId); }
      manifestMembers.push({ sequenceId: member.sequenceId, pinnedBlob: blob.value });
    } else {
      // {<Saving title, order, or other members neither mutates a newer or unrecorded loose head nor silently advances this pin. ^invariant ^preservation>}
      manifestMembers.push({ sequenceId: member.sequenceId, pinnedBlob: old.pinnedBlob });
    }
  }
  const manifest: RndManifestV2 = { schema: RND_DOCUMENT_SCHEMA, corpusId: snapshot.manifest.corpusId, documentId: plan.documentId, title: plan.title, members: manifestMembers };
  const index: SequenceIndexV1 = { schema: RND_SEQUENCE_INDEX_SCHEMA, corpusId: snapshot.index.corpusId, sequences: nextIndexEntries };
  const manifestSource = manifestText(manifest);
  const nextIndexSource = indexText(index);
  if (manifestSource !== snapshot.manifestBytes) writes.push({ path: snapshot.manifestPath, source: manifestSource });
  if (nextIndexSource !== snapshot.indexBytes) writes.push({ path: join(snapshot.corpusRoot, RND_SEQUENCE_INDEX_FILE), source: nextIndexSource });
  let lineagePath: string | null = null;
  if (plan.lineage.length > 0) {
    lineagePath = join(snapshot.corpusRoot, RND_LINEAGE_FILE);
    const before = safeFile(lineagePath) ?? "";
    const now = new Date().toISOString();
    const appended = plan.lineage.map((record) => canonicalJson({ schema: "reknown/sequence-lineage@1", at: now, documentId: plan.documentId, ...record })).join("\n");
    writes.push({ path: lineagePath, source: `${before}${before.length > 0 && !before.endsWith("\n") ? "\n" : ""}${appended}\n` });
  }
  const reserved = new Set(writes.map((write) => resolve(write.path)));
  const supplementalPaths: string[] = [];
  for (const supplemental of plan.supplementalWrites) {
    const absolute = resolve(snapshot.corpusRoot, supplemental.path);
    if (pathWithin(snapshot.corpusRoot, absolute) === null || reserved.has(absolute)) return { ok: false, message: `supplemental publication path "${supplemental.path}" is unsafe or duplicated` };
    const current = safeFile(absolute);
    const currentHash = current === null ? null : hash(current);
    if (currentHash !== supplemental.beforeSha256) return { ok: false, message: `supplemental target "${supplemental.path}" changed after definition preflight; reload before saving` };
    reserved.add(absolute);
    supplementalPaths.push(absolute);
    writes.push({ path: absolute, source: supplemental.contents });
  }
  if (writes.length === 0 && blobsToRecord.length === 0) {
    return { ok: true, value: resultForSnapshot(snapshot, [], null, null, []) };
  }
  const transactionId = randomUUID();
  const applied = applyTransaction(snapshot.repositoryRoot, writes, blobsToRecord, snapshot.revisionBaseline, transactionId);
  if (!applied.ok) return applied;
  const reopened = readV2(snapshot.manifestPath);
  if (!reopened.ok) return reopened;
  const changedMembers = reopened.value.members.filter((member) => changedIds.has(member.sequenceId));
  return { ok: true, value: resultForSnapshot(reopened.value, changedMembers, lineagePath, transactionId, supplementalPaths) };
}

function resultForSnapshot(snapshot: RndSnapshot, changedMembers: readonly RndMemberSnapshot[], lineagePath: string | null, transactionId: string | null, supplementalPaths: readonly string[]): PublishResult {
  return {
    changed: changedMembers.length > 0 || transactionId !== null,
    snapshot,
    changedMembers,
    manifestPath: snapshot.manifestPath,
    indexPath: join(snapshot.corpusRoot, RND_SEQUENCE_INDEX_FILE),
    lineagePath,
    transactionId,
    supplementalPaths,
    generationId: snapshot.token,
    parentGeneration: null,
    generationMembers: snapshot.members.flatMap((member) => member.absolutePath === null ? [] : [{ memberId: member.sequenceId, sequenceId: member.sequenceId, source: member.looseSource ?? member.pinnedSource, absolutePath: member.absolutePath }]),
    generationManifestPath: join(snapshot.corpusRoot, RND_SEQUENCE_INDEX_FILE),
  };
}

export class RndEngine {
  readonly #snapshots = new Map<string, RndSnapshot>();

  openRnd(path: string): Outcome<OpenRndSnapshot> {
    const recovered = safeDirectory(path) ? { ok: true as const, value: 0 } : recoverRndTransactions(path);
    if (!recovered.ok && !recovered.message.includes("require Git")) return recovered as Outcome<OpenRndSnapshot>;
    const opened = openRnd(path);
    if (opened.ok && opened.value.kind === "v2") this.#snapshots.set(opened.value.token, opened.value);
    return opened;
  }

  project(snapshot: OpenRndSnapshot): Projection { return project(snapshot); }

  planPublish(snapshotTokenValue: string, editedText: string, options: PlanPublishOptions = {}, uuid: () => string = randomUUID): Outcome<PublishPlanning> {
    const snapshot = this.#snapshots.get(snapshotTokenValue);
    if (snapshot === undefined) return { ok: false, message: "The opening snapshot expired. Reload the document before saving." };
    return planFromSnapshot(snapshot, editedText, options, uuid);
  }

  publish(plan: PublishPlan): Outcome<PublishResult> {
    const snapshot = this.#snapshots.get(plan.snapshotToken);
    if (snapshot === undefined) return { ok: false, message: "The opening snapshot expired. Reload before publishing." };
    const result = publishPlan(snapshot, plan);
    if (result.ok) this.#snapshots.set(result.value.snapshot.token, result.value.snapshot);
    return result;
  }

  inspectUpdates(snapshot: RndSnapshot): readonly SequenceUpdate[] {
    return snapshot.members.filter((member) => member.looseState !== "current").map((member) => ({
      sequenceId: member.sequenceId,
      pinnedBlob: member.pinnedBlob,
      currentBlob: member.looseBlob,
      currentPath: member.currentPath,
      state: member.looseState,
      applicable: member.looseState === "newer",
      message: member.looseState === "newer"
        ? "A newer recorded loose-head revision is available."
        : member.looseState === "unrecorded"
          ? "The loose head has unrecorded bytes. Record them before applying."
          : member.looseState === "missing"
            ? "The indexed loose-head file is missing. Restore it or detach this sequence explicitly."
            : "This sequence is detached; its pinned revision remains readable.",
    }));
  }

  applyUpdates(snapshotTokenValue: string, selections: readonly string[]): Outcome<PublishResult> {
    const snapshot = this.#snapshots.get(snapshotTokenValue);
    if (snapshot === undefined) return { ok: false, message: "The opening snapshot expired. Reload before applying updates." };
    const selected = new Set(selections);
    const members: PlannedMember[] = snapshot.members.map((member) => {
      if (!selected.has(member.sequenceId)) return { sequenceId: member.sequenceId, source: member.pinnedSource, priorPinnedBlob: member.pinnedBlob, priorCurrentPath: member.currentPath };
      if (member.looseState !== "newer" || member.looseSource === null) throw new Error(`sequence ${member.sequenceId} has no applicable recorded update`);
      return { sequenceId: member.sequenceId, source: member.looseSource, priorPinnedBlob: member.pinnedBlob, priorCurrentPath: member.currentPath };
    });
    try { return this.publish({ kind: "publish", snapshotToken: snapshot.token, manifestPath: snapshot.manifestPath, title: snapshot.manifest.title, documentId: snapshot.manifest.documentId, members, lineage: [], supplementalWrites: [] }); }
    catch (error) { return { ok: false, message: error instanceof Error ? error.message : String(error) }; }
  }

  openRnProjection(path: string): Outcome<RnProjectionSnapshot> { return openRnProjection(path); }

  migrateLegacy(path: string): Outcome<MigrationPreview> { return migrateLegacy(path); }
}

export function inspectUpdates(snapshot: RndSnapshot): readonly SequenceUpdate[] {
  return new RndEngine().inspectUpdates(snapshot);
}

export function openRnProjection(path: string): Outcome<RnProjectionSnapshot> {
  const source = safeFile(path);
  if (source === null) return { ok: false, message: `"${path}" must be a regular, non-symbolic .rn file` };
  const parsed = topLevelSequences(source, path);
  if (!parsed.ok) return parsed;
  const spans: ProjectionMemberSpan[] = parsed.value.map((sequence, index) => ({
    projectionStartByte: sequence.startByte,
    projectionEndByte: sequence.endByte,
    sequenceId: `untracked-${hash(`${path}\0${String(index)}\0${sequence.source}`).slice(0, 20)}`,
    memberId: `untracked-${hash(`${path}\0${String(index)}\0${sequence.source}`).slice(0, 20)}`,
    pinnedBlob: hash(sequence.source),
    currentPath: path,
    memberPath: path,
    memberStartByte: sequence.startByte,
    memberEndByte: sequence.endByte,
  }));
  return { ok: true, value: { path: resolve(path), sourceHash: hash(source), projection: { text: source, spans, readonlyReason: null } } };
}

function createInitial(path: string, title: string, sources: readonly string[], requestedIds?: readonly string[], uuid: () => string = randomUUID): Outcome<RndSnapshot> {
  const memberSources = sources.map(declaredMemberSource);
  if (!path.endsWith(".rnd")) return { ok: false, message: "Reknown document path must end in .rnd" };
  if (existsSync(path)) return { ok: false, message: `"${path}" already exists` };
  if (title.trim().length === 0 || /[\r\n]/.test(title) || memberSources.length === 0 || memberSources.some((source, index) => !oneCanonicalSequence(source, `new-${String(index)}`))) return { ok: false, message: "a Reknown document needs a one-line title and one or more valid top-level sequences" };
  const repo = repositoryRoot(path);
  if (!repo.ok) return repo;
  const corpusRoot = corpusRootFor(path, repo.value);
  const existingIndexSource = safeFile(join(corpusRoot, RND_SEQUENCE_INDEX_FILE));
  let index: SequenceIndexV1;
  if (existingIndexSource === null) index = { schema: RND_SEQUENCE_INDEX_SCHEMA, corpusId: uuid(), sequences: {} };
  else {
    const parsed = parseSequenceIndex(existingIndexSource);
    if (!parsed.ok) return parsed;
    index = parsed.value;
  }
  if (!UUID.test(index.corpusId)) return { ok: false, message: "UUID source returned an invalid corpus id" };
  const documentId = uuid();
  const ids = memberSources.map((_, at) => requestedIds?.[at] ?? uuid());
  if (!UUID.test(documentId) || ids.some((id) => !UUID.test(id)) || new Set(ids).size !== ids.length || ids.some((id) => index.sequences[id] !== undefined)) return { ok: false, message: "UUID source returned an invalid or duplicate document/sequence id" };
  const entries: Record<string, SequenceIndexEntry> = { ...index.sequences };
  const members: RndManifestMemberV2[] = [];
  const writes: TransactionWrite[] = [];
  const blobs: { sequenceId: string; blob: string }[] = [];
  for (let at = 0; at < memberSources.length; at++) {
    const source = memberSources[at]!;
    const sequenceId = ids[at]!;
    const blob = hashObject(repo.value, source, true);
    if (!blob.ok) return blob;
    const candidate = defaultHeadPath(path, sequenceId, source, corpusRoot);
    const headPath = uniqueHeadPath(candidate, sequenceId, { ...index, sequences: entries });
    entries[sequenceId] = { path: headPath, currentBlob: blob.value };
    members.push({ sequenceId, pinnedBlob: blob.value });
    writes.push({ path: join(corpusRoot, headPath), source });
    blobs.push({ sequenceId, blob: blob.value });
  }
  const manifest: RndManifestV2 = { schema: RND_DOCUMENT_SCHEMA, corpusId: index.corpusId, documentId, title: title.trim(), members };
  const nextIndex: SequenceIndexV1 = { ...index, sequences: entries };
  writes.push({ path, source: manifestText(manifest) }, { path: join(corpusRoot, RND_SEQUENCE_INDEX_FILE), source: indexText(nextIndex) });
  const transaction = applyTransaction(repo.value, writes, blobs, gitValue(repo.value, ["rev-parse", "--verify", RND_REVISION_REF]), randomUUID());
  if (!transaction.ok) return transaction as Outcome<RndSnapshot>;
  return readV2(path);
}

export function createRnd(path: string, title: string, sources: readonly string[], uuid: () => string = randomUUID): Outcome<RndSnapshot> {
  return createInitial(path, title, sources, undefined, uuid);
}

export function convertRnToRnd(sourcePath: string, targetPath: string, title: string, uuid: () => string = randomUUID): Outcome<RndSnapshot> {
  const opened = openRnProjection(sourcePath);
  if (!opened.ok) return opened as Outcome<RndSnapshot>;
  const parsed = topLevelSequences(opened.value.projection.text, sourcePath);
  if (!parsed.ok) return parsed as Outcome<RndSnapshot>;
  if (parsed.value.length === 0) return { ok: false, message: "the source .rn has no top-level sequences to convert" };
  return createInitial(targetPath, title, parsed.value.map((item) => item.source), undefined, uuid);
}

export function recordLooseHead(path: string): Outcome<{ readonly changed: boolean; readonly sequenceId: string | null; readonly blob: string | null }> {
  const repo = repositoryRoot(path);
  if (!repo.ok) return repo as Outcome<{ changed: boolean; sequenceId: string | null; blob: string | null }>;
  const corpusRoot = corpusRootFor(path, repo.value);
  const indexed = readIndex(corpusRoot);
  if (!indexed.ok) return { ok: true, value: { changed: false, sequenceId: null, blob: null } };
  const rel = pathWithin(corpusRoot, resolve(path));
  const match = Object.entries(indexed.value.value.sequences).find(([, entry]) => entry.path === rel);
  if (match === undefined) return { ok: true, value: { changed: false, sequenceId: null, blob: null } };
  const source = safeFile(path);
  if (source === null || !oneCanonicalSequence(source, path)) return { ok: false, message: "tracked .rn heads must contain exactly one canonical top-level sequence" };
  const blob = hashObject(repo.value, source, true);
  if (!blob.ok) return blob as Outcome<{ changed: boolean; sequenceId: string | null; blob: string | null }>;
  if (blob.value === match[1].currentBlob) return { ok: true, value: { changed: false, sequenceId: match[0], blob: blob.value } };
  if (safeFile(join(corpusRoot, RND_SEQUENCE_INDEX_FILE)) !== indexed.value.source) return { ok: false, message: "The sequence index changed while this .rn save was being recorded. Reload before retrying." };
  const entries = { ...indexed.value.value.sequences, [match[0]]: { ...match[1], currentBlob: blob.value } };
  const result = applyTransaction(repo.value, [{ path: join(corpusRoot, RND_SEQUENCE_INDEX_FILE), source: indexText({ ...indexed.value.value, sequences: entries }) }], [{ sequenceId: match[0], blob: blob.value }], gitValue(repo.value, ["rev-parse", "--verify", RND_REVISION_REF]), randomUUID());
  return result.ok ? { ok: true, value: { changed: true, sequenceId: match[0], blob: blob.value } } : result;
}

export function migrateLegacy(path: string): Outcome<MigrationPreview> {
  const legacy = readLegacy(path);
  if (!legacy.ok) return legacy as Outcome<MigrationPreview>;
  const repo = repositoryRoot(path);
  if (!repo.ok) return repo as Outcome<MigrationPreview>;
  const corpusRoot = corpusRootFor(path, repo.value);
  return { ok: true, value: {
    ok: true,
    legacyPath: resolve(path),
    title: legacy.value.title,
    packageId: legacy.value.packageId,
    generationId: legacy.value.generationId,
    members: legacy.value.members,
    recoveryPath: join(corpusRoot, ".renown", "migrations", `${basename(path)}-${legacy.value.generationId}`),
  } };
}

export function publishLegacyMigration(preview: MigrationPreview, uuid: () => string = randomUUID): Outcome<RndSnapshot> {
  if (!safeDirectory(preview.legacyPath) || existsSync(preview.recoveryPath)) return { ok: false, message: "legacy migration baseline moved or recovery target already exists" };
  mkdirSync(dirname(preview.recoveryPath), { recursive: true });
  renameSync(preview.legacyPath, preview.recoveryPath);
  const created = createInitial(preview.legacyPath, preview.title, preview.members.map((member) => member.source), preview.members.map((member) => member.sequenceId), uuid);
  if (!created.ok) {
    if (!existsSync(preview.legacyPath)) renameSync(preview.recoveryPath, preview.legacyPath);
    return created;
  }
  return created;
}

export function fileMtime(path: string): number {
  try { return statSync(path).mtimeMs; } catch { return 0; }
}

export function emptyDigest(): string { return EMPTY_SHA256; }

export type {
  GitPinnedMigrationDocument,
  GitPinnedMigrationMember,
  GitPinnedMigrationPreview,
  GitPinnedMigrationWriting,
  VersionedRndManifest,
  VersionedRndManifestMember,
  VersionedRndMember,
  VersionedRndSnapshot,
  VersionedSequenceIndex,
  VersionedSequenceIndexEntry,
  VersionStoreOutcome,
} from "./version-store.js";
export {
  RND_VERSIONED_DOCUMENT_SCHEMA,
  RND_VERSIONED_SEQUENCE_INDEX_SCHEMA,
  applyGitPinnedMigration,
  applyVersionedUpdates,
  openVersionedRnd,
  previewGitPinnedMigration,
  recordVersionedLooseHead,
} from "./version-store.js";
