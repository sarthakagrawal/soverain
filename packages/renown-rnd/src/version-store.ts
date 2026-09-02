import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { eraseRenownGrammarDirective, markdownProfile, parseDocument } from "@soverain/renown-core";
import { blake3Hex, contentIdOf, versionIdOf, writing, type ContentId, type VersionId } from "@soverain/version-core";
import {
  readGitBlob,
  readRenownRevisionHistory,
  retireRenownRevisionRef,
  systemLegacyGitHistory,
  type Shelf,
} from "@soverain/writ-core";

export const RND_VERSIONED_DOCUMENT_SCHEMA = "reknown/document@3" as const;
export const RND_VERSIONED_SEQUENCE_INDEX_SCHEMA = "reknown/sequences@2" as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const GIT_OID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const VERSION_ID = /^[0-9a-f]{64}$/;

export type VersionStoreOutcome<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly message: string };

export interface VersionedRndManifestMember {
  readonly sequenceId: string;
  readonly pinnedVersion: VersionId;
}

export interface VersionedRndManifest {
  readonly schema: typeof RND_VERSIONED_DOCUMENT_SCHEMA;
  readonly corpusId: string;
  readonly documentId: string;
  readonly title: string;
  readonly members: readonly VersionedRndManifestMember[];
}

export interface VersionedSequenceIndexEntry {
  readonly path: string | null;
  readonly currentVersion: VersionId;
}

export interface VersionedSequenceIndex {
  readonly schema: typeof RND_VERSIONED_SEQUENCE_INDEX_SCHEMA;
  readonly corpusId: string;
  readonly sequences: Readonly<Record<string, VersionedSequenceIndexEntry>>;
}

export interface VersionedRndMember {
  readonly sequenceId: string;
  readonly pinnedVersion: VersionId;
  readonly pinnedSource: string;
  readonly currentVersion: VersionId;
  readonly currentPath: string | null;
  readonly looseVersion: VersionId | null;
  readonly looseSource: string | null;
  readonly state: "current" | "newer" | "unrecorded" | "missing";
}

export interface VersionedRndSnapshot {
  readonly manifestPath: string;
  readonly corpusRoot: string;
  readonly manifest: VersionedRndManifest;
  readonly index: VersionedSequenceIndex;
  readonly members: readonly VersionedRndMember[];
  readonly token: string;
}

export interface GitPinnedMigrationMember {
  readonly sequenceId: string;
  readonly pinnedBlob: string;
  readonly pinnedVersion: VersionId;
  readonly currentBlob: string;
  readonly currentVersion: VersionId;
  readonly currentPath: string | null;
}

export interface GitPinnedMigrationWriting {
  readonly sequenceId: string;
  readonly blob: string;
  readonly antecedent: VersionId | null;
  readonly versionId: VersionId;
}

export interface GitPinnedMigrationDocument {
  readonly manifestPath: string;
  readonly manifest: VersionedRndManifest;
  readonly members: readonly GitPinnedMigrationMember[];
}

export interface GitPinnedMigrationPreview {
  readonly schema: "reknown/git-pinned-migration@1";
  readonly manifestPath: string;
  readonly repositoryRoot: string;
  readonly corpusRoot: string;
  readonly manifest: VersionedRndManifest;
  readonly index: VersionedSequenceIndex;
  readonly members: readonly GitPinnedMigrationMember[];
  readonly documents: readonly GitPinnedMigrationDocument[];
  readonly writings: readonly GitPinnedMigrationWriting[];
  readonly recoveryPath: string;
}

interface LegacyManifest {
  readonly schema: "reknown/document@2";
  readonly corpusId: string;
  readonly documentId: string;
  readonly title: string;
  readonly members: readonly { readonly sequenceId: string; readonly pinnedBlob: string }[];
}

interface LegacyIndex {
  readonly schema: "reknown/sequences@1";
  readonly corpusId: string;
  readonly sequences: Readonly<Record<string, { readonly path: string | null; readonly currentBlob: string }>>;
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  return actual.length === wanted.length && actual.every((key, index) => key === wanted[index]);
}

function safeRelativePath(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && value.length > 0 && !isAbsolute(value) && !value.includes("\\") && !value.includes("\0") && value.split("/").every((part) => part !== "" && part !== "." && part !== ".."));
}

function oneLineTitle(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && !/[\r\n]/.test(value);
}

function parseJson(path: string): VersionStoreOutcome<unknown> {
  try {
    return { ok: true, value: JSON.parse(readFileSync(path, "utf8")) as unknown };
  } catch (cause) {
    return { ok: false, message: `cannot read ${path}: ${cause instanceof Error ? cause.message : String(cause)}` };
  }
}

function guarded<T>(action: string, run: () => VersionStoreOutcome<T>): VersionStoreOutcome<T> {
  try {
    return run();
  } catch (cause) {
    return { ok: false, message: `${action}: ${cause instanceof Error ? cause.message : String(cause)}` };
  }
}

function legacyManifest(path: string): VersionStoreOutcome<LegacyManifest> {
  const parsed = parseJson(path);
  if (!parsed.ok) return parsed;
  const value = parsed.value;
  if (!object(value) || !exactKeys(value, ["schema", "corpusId", "documentId", "title", "members"]) || value["schema"] !== "reknown/document@2" || !UUID.test(String(value["corpusId"] ?? "")) || !UUID.test(String(value["documentId"] ?? "")) || !oneLineTitle(value["title"]) || !Array.isArray(value["members"])) {
    return { ok: false, message: `${path} is not a Git-pinned reknown/document@2 manifest` };
  }
  const members: { readonly sequenceId: string; readonly pinnedBlob: string }[] = [];
  const ids = new Set<string>();
  for (const member of value["members"]) {
    if (!object(member) || !exactKeys(member, ["sequenceId", "pinnedBlob"]) || !UUID.test(String(member["sequenceId"] ?? "")) || !GIT_OID.test(String(member["pinnedBlob"] ?? "")) || ids.has(String(member["sequenceId"]))) {
      return { ok: false, message: `${path} contains an invalid or duplicate Git-pinned member` };
    }
    ids.add(String(member["sequenceId"]));
    members.push(Object.freeze({ sequenceId: String(member["sequenceId"]), pinnedBlob: String(member["pinnedBlob"]) }));
  }
  if (members.length === 0) return { ok: false, message: `${path} contains no members` };
  return { ok: true, value: Object.freeze({
    schema: "reknown/document@2",
    corpusId: String(value["corpusId"]),
    documentId: String(value["documentId"]),
    title: value["title"],
    members: Object.freeze(members),
  }) };
}

function legacyIndex(path: string): VersionStoreOutcome<LegacyIndex> {
  const parsed = parseJson(path);
  if (!parsed.ok) return parsed;
  const value = parsed.value;
  if (!object(value) || !exactKeys(value, ["schema", "corpusId", "sequences"]) || value["schema"] !== "reknown/sequences@1" || !UUID.test(String(value["corpusId"] ?? "")) || !object(value["sequences"])) {
    return { ok: false, message: `${path} is not a reknown/sequences@1 index` };
  }
  const sequences: Record<string, { readonly path: string | null; readonly currentBlob: string }> = {};
  const paths = new Set<string>();
  for (const [sequenceId, entry] of Object.entries(value["sequences"])) {
    if (!UUID.test(sequenceId) || !object(entry) || !exactKeys(entry, ["path", "currentBlob"]) || !safeRelativePath(entry["path"]) || !GIT_OID.test(String(entry["currentBlob"] ?? "")) || (entry["path"] !== null && paths.has(entry["path"]))) {
      return { ok: false, message: `${path} contains an invalid sequence index entry` };
    }
    if (entry["path"] !== null) paths.add(entry["path"]);
    sequences[sequenceId] = Object.freeze({ path: entry["path"], currentBlob: String(entry["currentBlob"]) });
  }
  return { ok: true, value: Object.freeze({ schema: "reknown/sequences@1", corpusId: String(value["corpusId"]), sequences: Object.freeze(sequences) }) };
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.entries(value as Record<string, unknown>).sort(([left], [right]) => left.localeCompare(right)).map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(",")}}`;
}

function text(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function safeHead(corpusRoot: string, path: string | null): string | null {
  if (path === null || isAbsolute(path) || path.includes("\0")) return null;
  const target = resolve(corpusRoot, path);
  return target.startsWith(`${corpusRoot}${sep}`) ? target : null;
}

function versionedCorpusRoot(path: string): string {
  let cursor = dirname(resolve(path));
  for (;;) {
    if (existsSync(join(cursor, ".renown", "sequences.json"))) return cursor;
    const parent = dirname(cursor);
    if (parent === cursor) return dirname(resolve(path));
    cursor = parent;
  }
}

function writingFromBytes(bytes: Uint8Array, antecedent: VersionId | null): { readonly contentId: ContentId; readonly versionId: VersionId } {
  const value = writing(antecedent, bytes);
  return Object.freeze({ contentId: value.contentId, versionId: value.id });
}

function storeWriting(shelf: Shelf, bytes: Uint8Array, antecedent: VersionId | null): VersionId {
  const value = writing(antecedent, bytes);
  shelf.putBytes(bytes);
  shelf.putVersion(value.version);
  return value.id;
}

function legacyCorpusRoot(path: string, repositoryRoot: string): string {
  let cursor = dirname(resolve(path));
  while (cursor === repositoryRoot || cursor.startsWith(`${repositoryRoot}${sep}`)) {
    if (existsSync(join(cursor, ".renown", "sequences.json")) || existsSync(join(cursor, "renown-registry.json"))) return cursor;
    if (cursor === repositoryRoot) break;
    cursor = dirname(cursor);
  }
  return repositoryRoot;
}

function discoverLegacyManifests(corpusRoot: string): VersionStoreOutcome<readonly { readonly path: string; readonly manifest: LegacyManifest }[]> {
  const documents: { readonly path: string; readonly manifest: LegacyManifest }[] = [];
  let failure: string | null = null;
  const visit = (directory: string): void => {
    if (failure !== null) return;
    if (directory !== corpusRoot && existsSync(join(directory, ".renown", "sequences.json"))) return;
    for (const entry of readdirSync(directory, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name))) {
      if (failure !== null || entry.isSymbolicLink()) continue;
      const target = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== ".git" && entry.name !== ".renown" && entry.name !== "node_modules") visit(target);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith(".rnd")) continue;
      const parsed = parseJson(target);
      if (!parsed.ok) {
        failure = parsed.message;
        continue;
      }
      if (object(parsed.value) && parsed.value["schema"] === RND_VERSIONED_DOCUMENT_SCHEMA) continue;
      const checked = legacyManifest(target);
      if (!checked.ok) {
        failure = checked.message;
        continue;
      }
      documents.push(Object.freeze({ path: resolve(target), manifest: checked.value }));
    }
  };
  visit(corpusRoot);
  return failure === null
    ? { ok: true, value: Object.freeze(documents.sort((left, right) => left.path.localeCompare(right.path))) }
    : { ok: false, message: failure };
}

function sequenceBlob(sequenceId: string, blob: string): string {
  return `${sequenceId}\0${blob}`;
}

export function previewGitPinnedMigration(path: string): VersionStoreOutcome<GitPinnedMigrationPreview> {
  return guarded("cannot preview Git-pinned migration", () => {
  const manifestPath = resolve(path);
  const targetManifest = legacyManifest(manifestPath);
  if (!targetManifest.ok) return targetManifest;
  const repositoryRoot = systemLegacyGitHistory().repoRoot(dirname(manifestPath));
  if (repositoryRoot === null) return { ok: false, message: `${manifestPath} is not inside a Git repository` };
  const corpusRoot = legacyCorpusRoot(manifestPath, repositoryRoot);
  const indexPath = join(corpusRoot, ".renown", "sequences.json");
  const index = legacyIndex(indexPath);
  if (!index.ok) return index;
  if (index.value.corpusId !== targetManifest.value.corpusId) return { ok: false, message: "manifest and sequence index corpus ids differ" };
  const discovered = discoverLegacyManifests(corpusRoot);
  if (!discovered.ok) return discovered;
  if (!discovered.value.some((document) => document.path === manifestPath)) return { ok: false, message: `legacy manifest ${manifestPath} is outside its discovered corpus` };
  if (discovered.value.some((document) => document.manifest.corpusId !== index.value.corpusId)) {
    return { ok: false, message: "a discovered manifest and the sequence index have different corpus ids" };
  }

  let revisions;
  try {
    revisions = readRenownRevisionHistory(repositoryRoot);
  } catch (cause) {
    return { ok: false, message: cause instanceof Error ? cause.message : String(cause) };
  }
  const writings: GitPinnedMigrationWriting[] = [];
  const latestBySequence = new Map<string, GitPinnedMigrationWriting>();
  const latestBySequenceBlob = new Map<string, GitPinnedMigrationWriting>();
  for (const revision of revisions) {
    const bytes = readGitBlob(repositoryRoot, revision.blobOid);
    if (bytes === null) return { ok: false, message: `Renown revision blob is unavailable: ${revision.blobOid}` };
    const antecedent = latestBySequence.get(revision.sequenceId)?.versionId ?? null;
    const made = writingFromBytes(bytes, antecedent);
    const entry: GitPinnedMigrationWriting = Object.freeze({
      sequenceId: revision.sequenceId,
      blob: revision.blobOid,
      antecedent,
      versionId: made.versionId,
    });
    writings.push(entry);
    latestBySequence.set(revision.sequenceId, entry);
    latestBySequenceBlob.set(sequenceBlob(revision.sequenceId, revision.blobOid), entry);
  }

  const nextIndex: Record<string, VersionedSequenceIndexEntry> = {};
  for (const [sequenceId, entry] of Object.entries(index.value.sequences).sort(([left], [right]) => left.localeCompare(right))) {
    const current = latestBySequence.get(sequenceId);
    if (current === undefined || current.blob !== entry.currentBlob) {
      return { ok: false, message: `revision history does not end at the indexed blob for sequence ${sequenceId}` };
    }
    nextIndex[sequenceId] = Object.freeze({ path: entry.path, currentVersion: current.versionId });
  }

  const documents: GitPinnedMigrationDocument[] = [];
  for (const document of discovered.value) {
    const members: GitPinnedMigrationMember[] = [];
    for (const member of document.manifest.members) {
      const indexed = index.value.sequences[member.sequenceId];
      if (indexed === undefined) return { ok: false, message: `sequence ${member.sequenceId} is absent from the sequence index` };
      const pinned = latestBySequenceBlob.get(sequenceBlob(member.sequenceId, member.pinnedBlob));
      const current = latestBySequence.get(member.sequenceId);
      if (pinned === undefined) return { ok: false, message: `pinned Git blob is absent from revision history: ${member.pinnedBlob}` };
      if (current === undefined) return { ok: false, message: `current Git blob is absent from revision history: ${indexed.currentBlob}` };
      members.push(Object.freeze({
        sequenceId: member.sequenceId,
        pinnedBlob: member.pinnedBlob,
        pinnedVersion: pinned.versionId,
        currentBlob: indexed.currentBlob,
        currentVersion: current.versionId,
        currentPath: indexed.path,
      }));
    }
    documents.push(Object.freeze({
      manifestPath: document.path,
      manifest: Object.freeze({
        schema: RND_VERSIONED_DOCUMENT_SCHEMA,
        corpusId: document.manifest.corpusId,
        documentId: document.manifest.documentId,
        title: document.manifest.title,
        members: Object.freeze(members.map((member) => Object.freeze({ sequenceId: member.sequenceId, pinnedVersion: member.pinnedVersion }))),
      }),
      members: Object.freeze(members),
    }));
  }
  const target = documents.find((document) => document.manifestPath === manifestPath);
  if (target === undefined) return { ok: false, message: `migration target disappeared: ${manifestPath}` };
  const nextSequenceIndex: VersionedSequenceIndex = Object.freeze({
    schema: RND_VERSIONED_SEQUENCE_INDEX_SCHEMA,
    corpusId: index.value.corpusId,
    sequences: Object.freeze(nextIndex),
  });
  return { ok: true, value: Object.freeze({
    schema: "reknown/git-pinned-migration@1",
    manifestPath,
    repositoryRoot,
    corpusRoot,
    manifest: target.manifest,
    index: nextSequenceIndex,
    members: target.members,
    documents: Object.freeze(documents),
    writings: Object.freeze(writings),
    recoveryPath: join(corpusRoot, ".renown", "migrations", `git-pinned-${index.value.corpusId}.json`),
  }) };
  });
}

function atomicWrite(path: string, source: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = join(dirname(path), `.${basename(path)}.${randomUUID()}.tmp`);
  writeFileSync(temporary, source, { encoding: "utf8", mode: 0o600 });
  renameSync(temporary, path);
}

export function applyGitPinnedMigration(shelf: Shelf, preview: GitPinnedMigrationPreview): VersionStoreOutcome<VersionedRndSnapshot> {
  return guarded("cannot apply Git-pinned migration", () => {
  if (existsSync(preview.recoveryPath)) return { ok: false, message: `migration recovery already exists: ${preview.recoveryPath}` };
  const current = previewGitPinnedMigration(preview.manifestPath);
  if (!current.ok) return current;
  const currentBaseline = canonicalJson({ documents: current.value.documents, index: current.value.index, writings: current.value.writings });
  const previewBaseline = canonicalJson({ documents: preview.documents, index: preview.index, writings: preview.writings });
  if (currentBaseline !== previewBaseline) {
    return { ok: false, message: "Git-pinned migration baseline changed after preview" };
  }
  for (const writing of preview.writings) {
    const bytes = readGitBlob(preview.repositoryRoot, writing.blob);
    if (bytes === null) return { ok: false, message: `migration blob disappeared for ${writing.sequenceId}: ${writing.blob}` };
    const versionId = storeWriting(shelf, bytes, writing.antecedent);
    if (versionId !== writing.versionId) return { ok: false, message: `migration identity changed for ${writing.sequenceId}` };
  }
  const indexPath = join(preview.corpusRoot, ".renown", "sequences.json");
  const originals = Object.freeze({
    index: readFileSync(indexPath, "utf8"),
    documents: Object.freeze(preview.documents.map((document) => Object.freeze({ path: document.manifestPath, source: readFileSync(document.manifestPath, "utf8") }))),
  });
  mkdirSync(dirname(preview.recoveryPath), { recursive: true });
  atomicWrite(preview.recoveryPath, text({
    schema: "reknown/git-pinned-recovery@1",
    index: originals.index,
    documents: originals.documents.map((document) => Object.freeze({ path: relative(preview.corpusRoot, document.path).split(sep).join("/"), source: document.source })),
  }));
  try {
    for (const document of preview.documents) atomicWrite(document.manifestPath, text(document.manifest));
    atomicWrite(indexPath, text(preview.index));
    let opened: VersionStoreOutcome<VersionedRndSnapshot> | null = null;
    for (const document of preview.documents) {
      const candidate = openVersionedRnd(document.manifestPath, shelf);
      if (!candidate.ok) throw new Error(candidate.message);
      if (document.manifestPath === preview.manifestPath) opened = candidate;
    }
    if (opened === null) throw new Error("migration target was not verified after publication");
    if (!retireRenownRevisionRef(preview.repositoryRoot)) throw new Error("Renown revision ref disappeared during migration");
    return opened;
  } catch (cause) {
    for (const document of originals.documents) atomicWrite(document.path, document.source);
    atomicWrite(indexPath, originals.index);
    return { ok: false, message: `Git-pinned migration rolled back: ${cause instanceof Error ? cause.message : String(cause)}` };
  }
  });
}

function parseVersionedManifest(path: string): VersionStoreOutcome<VersionedRndManifest> {
  const parsed = parseJson(path);
  if (!parsed.ok) return parsed;
  const value = parsed.value;
  if (!object(value) || !exactKeys(value, ["schema", "corpusId", "documentId", "title", "members"]) || value["schema"] !== RND_VERSIONED_DOCUMENT_SCHEMA || !UUID.test(String(value["corpusId"] ?? "")) || !UUID.test(String(value["documentId"] ?? "")) || !oneLineTitle(value["title"]) || !Array.isArray(value["members"])) {
    return { ok: false, message: `${path} is not a ${RND_VERSIONED_DOCUMENT_SCHEMA} manifest` };
  }
  const members: VersionedRndManifestMember[] = [];
  const ids = new Set<string>();
  for (const member of value["members"]) {
    if (!object(member) || !exactKeys(member, ["sequenceId", "pinnedVersion"]) || !UUID.test(String(member["sequenceId"] ?? "")) || !VERSION_ID.test(String(member["pinnedVersion"] ?? "")) || ids.has(String(member["sequenceId"]))) {
      return { ok: false, message: `${path} contains an invalid or duplicate version-pinned member` };
    }
    ids.add(String(member["sequenceId"]));
    members.push(Object.freeze({ sequenceId: String(member["sequenceId"]), pinnedVersion: String(member["pinnedVersion"]) as VersionId }));
  }
  if (members.length === 0) return { ok: false, message: `${path} contains no members` };
  return { ok: true, value: Object.freeze({
    schema: RND_VERSIONED_DOCUMENT_SCHEMA,
    corpusId: String(value["corpusId"]),
    documentId: String(value["documentId"]),
    title: value["title"],
    members: Object.freeze(members),
  }) };
}

function parseVersionedIndex(path: string): VersionStoreOutcome<VersionedSequenceIndex> {
  const parsed = parseJson(path);
  if (!parsed.ok) return parsed;
  const value = parsed.value;
  if (!object(value) || !exactKeys(value, ["schema", "corpusId", "sequences"]) || value["schema"] !== RND_VERSIONED_SEQUENCE_INDEX_SCHEMA || !UUID.test(String(value["corpusId"] ?? "")) || !object(value["sequences"])) {
    return { ok: false, message: `${path} is not a ${RND_VERSIONED_SEQUENCE_INDEX_SCHEMA} index` };
  }
  const sequences: Record<string, VersionedSequenceIndexEntry> = {};
  const paths = new Set<string>();
  for (const [sequenceId, entry] of Object.entries(value["sequences"])) {
    if (!UUID.test(sequenceId) || !object(entry) || !exactKeys(entry, ["path", "currentVersion"]) || !safeRelativePath(entry["path"]) || !VERSION_ID.test(String(entry["currentVersion"] ?? "")) || (entry["path"] !== null && paths.has(entry["path"]))) {
      return { ok: false, message: `${path} contains an invalid sequence index entry` };
    }
    if (entry["path"] !== null) paths.add(entry["path"]);
    sequences[sequenceId] = Object.freeze({ path: entry["path"], currentVersion: String(entry["currentVersion"]) as VersionId });
  }
  return { ok: true, value: Object.freeze({
    schema: RND_VERSIONED_SEQUENCE_INDEX_SCHEMA,
    corpusId: String(value["corpusId"]),
    sequences: Object.freeze(sequences),
  }) };
}

function sourceOf(shelf: Shelf, id: VersionId): string | null {
  const version = shelf.getVersion(id);
  const bytes = version === null || version[2].length !== 0 ? null : shelf.getBytes(version[1] as ContentId);
  return bytes === null ? null : new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

function oneVersionedSequence(source: string, documentId: string): boolean {
  const parsed = parseDocument(source, { documentId: documentId as never, profile: markdownProfile });
  if (!parsed.ok) return false;
  const records = [...parsed.graph.sequences.values()]
    .filter((record) => record.virtualKind === null && record.sequence[0] === parsed.documentRootId && record.span !== null)
    .sort((left, right) => left.span!.startByte - right.span!.startByte);
  if (records.length !== 1) return false;
  const span = records[0]!.span!;
  const bytes = Buffer.from(source, "utf8");
  const before = bytes.subarray(0, span.startByte).toString("utf8");
  const after = bytes.subarray(span.endByte).toString("utf8");
  return eraseRenownGrammarDirective(before).trim().length === 0 && after.trim().length === 0;
}

export function openVersionedRnd(path: string, shelf: Shelf): VersionStoreOutcome<VersionedRndSnapshot> {
  return guarded("cannot open version-pinned document", () => {
  const manifestPath = resolve(path);
  const manifestSource = readFileSync(manifestPath, "utf8");
  const manifest = parseVersionedManifest(manifestPath);
  if (!manifest.ok) return manifest;
  const corpusRoot = versionedCorpusRoot(manifestPath);
  const indexPath = join(corpusRoot, ".renown", "sequences.json");
  const indexSource = readFileSync(indexPath, "utf8");
  const index = parseVersionedIndex(indexPath);
  if (!index.ok) return index;
  if (manifest.value.corpusId !== index.value.corpusId) return { ok: false, message: "manifest and sequence index corpus ids differ" };
  const members: VersionedRndMember[] = [];
  for (const member of manifest.value.members) {
    const entry = index.value.sequences[member.sequenceId];
    if (entry === undefined) return { ok: false, message: `sequence ${member.sequenceId} is absent from the version index` };
    const pinnedSource = sourceOf(shelf, member.pinnedVersion);
    const currentSource = sourceOf(shelf, entry.currentVersion);
    if (pinnedSource === null || currentSource === null) return { ok: false, message: `sequence ${member.sequenceId} has an unresolved version` };
    const headPath = safeHead(corpusRoot, entry.path);
    const looseSource = headPath !== null && existsSync(headPath) && lstatSync(headPath).isFile() && !lstatSync(headPath).isSymbolicLink()
      ? readFileSync(headPath, "utf8")
      : null;
    const looseBytes = looseSource === null ? null : new TextEncoder().encode(looseSource);
    const currentBytesId = contentIdOf(new TextEncoder().encode(currentSource));
    const looseBytesId = looseBytes === null ? null : contentIdOf(looseBytes);
    const looseVersion = looseBytes === null ? null : looseBytesId === currentBytesId ? entry.currentVersion : writing(entry.currentVersion, looseBytes).id;
    const state = looseSource === null ? "missing" : looseBytesId === currentBytesId
      ? entry.currentVersion === member.pinnedVersion ? "current" : "newer"
      : "unrecorded";
    members.push(Object.freeze({
      sequenceId: member.sequenceId,
      pinnedVersion: member.pinnedVersion,
      pinnedSource,
      currentVersion: entry.currentVersion,
      currentPath: entry.path,
      looseVersion,
      looseSource,
      state,
    }));
  }
  if (readFileSync(manifestPath, "utf8") !== manifestSource || readFileSync(indexPath, "utf8") !== indexSource) {
    return { ok: false, message: "Version-pinned document changed while it was opening" };
  }
  const token = blake3Hex(new TextEncoder().encode(canonicalJson({
    manifestSource,
    indexSource,
    loose: members.map((member) => Object.freeze({ sequenceId: member.sequenceId, looseVersion: member.looseVersion, looseSource: member.looseSource })),
  })));
  return { ok: true, value: Object.freeze({
    manifestPath,
    corpusRoot,
    manifest: manifest.value,
    index: index.value,
    members: Object.freeze(members),
    token,
  }) };
  });
}

export function recordVersionedLooseHead(path: string, shelf: Shelf): VersionStoreOutcome<{ readonly changed: boolean; readonly sequenceId: string | null; readonly versionId: VersionId | null }> {
  return guarded<{ readonly changed: boolean; readonly sequenceId: string | null; readonly versionId: VersionId | null }>("cannot record visible sequence head", () => {
  const absolute = resolve(path);
  if (!existsSync(absolute)) return { ok: false, message: `visible sequence head is missing: ${absolute}` };
  const stats = lstatSync(absolute);
  if (!stats.isFile() || stats.isSymbolicLink()) return { ok: false, message: `visible sequence head is not a real file: ${absolute}` };
  const corpusRoot = versionedCorpusRoot(absolute);
  const indexPath = join(corpusRoot, ".renown", "sequences.json");
  const indexSource = readFileSync(indexPath, "utf8");
  const index = parseVersionedIndex(indexPath);
  if (!index.ok) return index;
  const relativePath = relative(corpusRoot, absolute).split(sep).join("/");
  const match = Object.entries(index.value.sequences).find(([, entry]) => entry.path === relativePath);
  if (match === undefined) return { ok: true, value: { changed: false, sequenceId: null, versionId: null } };
  const textSource = readFileSync(absolute, "utf8");
  if (!oneVersionedSequence(textSource, absolute)) return { ok: false, message: "tracked .rn heads must contain exactly one canonical top-level sequence" };
  const source = new TextEncoder().encode(textSource);
  const made = writing(match[1].currentVersion, source);
  const prior = shelf.getVersion(match[1].currentVersion);
  if (prior === null) return { ok: false, message: `current version is unresolved for sequence ${match[0]}` };
  if (prior !== null && prior[1] === made.contentId) return { ok: true, value: { changed: false, sequenceId: match[0], versionId: match[1].currentVersion } };
  shelf.putBytes(source);
  shelf.putVersion(made.version);
  const next: VersionedSequenceIndex = Object.freeze({
    ...index.value,
    sequences: Object.freeze({ ...index.value.sequences, [match[0]]: Object.freeze({ ...match[1], currentVersion: made.id }) }),
  });
  if (readFileSync(indexPath, "utf8") !== indexSource || readFileSync(absolute, "utf8") !== textSource) {
    return { ok: false, message: "visible sequence head or index changed while its version was being recorded" };
  }
  atomicWrite(indexPath, text(next));
  return { ok: true, value: { changed: true, sequenceId: match[0], versionId: made.id } };
  });
}

export function applyVersionedUpdates(
  path: string,
  shelf: Shelf,
  sequenceIds: readonly string[],
  expectedToken: string,
): VersionStoreOutcome<VersionedRndSnapshot> {
  return guarded("cannot apply version-pinned updates", () => {
  const opened = openVersionedRnd(path, shelf);
  if (!opened.ok) return opened;
  if (opened.value.token !== expectedToken) return { ok: false, message: "Version-pinned document changed after it was opened" };
  const selected = new Set(sequenceIds);
  const known = new Set(opened.value.members.map((member) => member.sequenceId));
  const unknown = [...selected].filter((sequenceId) => !known.has(sequenceId));
  if (unknown.length > 0) return { ok: false, message: `unknown sequence ids: ${unknown.sort().join(", ")}` };
  const members: VersionedRndManifestMember[] = [];
  for (const member of opened.value.members) {
    const pin = selected.has(member.sequenceId) ? member.currentVersion : member.pinnedVersion;
    members.push(Object.freeze({ sequenceId: member.sequenceId, pinnedVersion: pin }));
  }
  const next = Object.freeze({ ...opened.value.manifest, members: Object.freeze(members) });
  atomicWrite(opened.value.manifestPath, text(next));
  return openVersionedRnd(path, shelf);
  });
}
