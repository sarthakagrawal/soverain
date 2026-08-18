import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";

import { markdownProfile, parseDocument } from "../../../packages/renown-core/src/index.ts";

export const RND_PACKAGE_MANIFEST = "reknown-package.json";
export const RND_GENERATION_MANIFEST = "generation.json";
export const RND_PACKAGE_SCHEMA = "reknown/package@1" as const;
export const RND_GENERATION_SCHEMA = "reknown/generation@1" as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256 = /^[0-9a-f]{64}$/;

export interface ReknownPackageManifest {
  readonly schema: typeof RND_PACKAGE_SCHEMA;
  readonly packageId: string;
  readonly title: string;
  readonly currentGeneration: string;
}

export interface ReknownGenerationMember {
  readonly memberId: string;
  readonly path: string;
  readonly sha256: string;
}

export interface ReknownGenerationManifest {
  readonly schema: typeof RND_GENERATION_SCHEMA;
  readonly generationId: string;
  readonly parentGeneration: string | null;
  readonly members: readonly ReknownGenerationMember[];
}

export interface ReknownMemberSnapshot extends ReknownGenerationMember {
  readonly source: string;
  readonly absolutePath: string;
}

export interface ReknownPackageSnapshot {
  readonly root: string;
  readonly package: ReknownPackageManifest;
  readonly generation: ReknownGenerationManifest;
  readonly members: readonly ReknownMemberSnapshot[];
}

export interface ProjectionMemberSpan {
  readonly projectionStartByte: number;
  readonly projectionEndByte: number;
  readonly memberId: string;
  readonly memberPath: string;
  readonly memberStartByte: number;
  readonly memberEndByte: number;
}

export interface ReknownProjection {
  readonly text: string;
  readonly spans: readonly ProjectionMemberSpan[];
}

export type ReknownPackageOutcome<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

function digest(source: string | Buffer): string {
  return createHash("sha256").update(source).digest("hex");
}

function safeMemberPath(path: string, memberId: string): boolean {
  return !isAbsolute(path) && path === `members/${memberId}.rn`;
}

function safeRegularFile(path: string): string | null {
  try {
    const stat = lstatSync(path);
    return stat.isFile() && !stat.isSymbolicLink() ? readFileSync(path, "utf8") : null;
  } catch {
    return null;
  }
}

function safeDirectory(path: string): boolean {
  try {
    const stat = lstatSync(path);
    return stat.isDirectory() && !stat.isSymbolicLink();
  } catch {
    return false;
  }
}

export function parseReknownPackageManifest(source: string): ReknownPackageOutcome<ReknownPackageManifest> {
  let raw: unknown;
  try { raw = JSON.parse(source); } catch { return { ok: false, message: "package manifest is not JSON" }; }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ok: false, message: "package manifest must be an object" };
  const object = raw as Record<string, unknown>;
  const keys = Object.keys(object).sort().join(",");
  if (keys !== "currentGeneration,packageId,schema,title") return { ok: false, message: "package manifest has missing or unknown fields" };
  if (object.schema !== RND_PACKAGE_SCHEMA || typeof object.packageId !== "string" || !UUID.test(object.packageId) || typeof object.title !== "string" || object.title.trim().length === 0 || typeof object.currentGeneration !== "string" || !UUID.test(object.currentGeneration)) {
    return { ok: false, message: "package manifest fields do not satisfy reknown/package@1" };
  }
  return { ok: true, value: { schema: RND_PACKAGE_SCHEMA, packageId: object.packageId, title: object.title, currentGeneration: object.currentGeneration } };
}

export function parseReknownGenerationManifest(source: string): ReknownPackageOutcome<ReknownGenerationManifest> {
  let raw: unknown;
  try { raw = JSON.parse(source); } catch { return { ok: false, message: "generation manifest is not JSON" }; }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ok: false, message: "generation manifest must be an object" };
  const object = raw as Record<string, unknown>;
  if (Object.keys(object).sort().join(",") !== "generationId,members,parentGeneration,schema") return { ok: false, message: "generation manifest has missing or unknown fields" };
  if (object.schema !== RND_GENERATION_SCHEMA || typeof object.generationId !== "string" || !UUID.test(object.generationId) || (object.parentGeneration !== null && (typeof object.parentGeneration !== "string" || !UUID.test(object.parentGeneration))) || !Array.isArray(object.members)) {
    return { ok: false, message: "generation manifest fields do not satisfy reknown/generation@1" };
  }
  const seen = new Set<string>();
  const members: ReknownGenerationMember[] = [];
  for (const rawMember of object.members) {
    if (typeof rawMember !== "object" || rawMember === null || Array.isArray(rawMember)) return { ok: false, message: "generation member must be an object" };
    const member = rawMember as Record<string, unknown>;
    if (Object.keys(member).sort().join(",") !== "memberId,path,sha256" || typeof member.memberId !== "string" || !UUID.test(member.memberId) || seen.has(member.memberId) || typeof member.path !== "string" || !safeMemberPath(member.path, member.memberId) || typeof member.sha256 !== "string" || !SHA256.test(member.sha256)) {
      return { ok: false, message: "generation member is invalid, duplicated, or traverses outside its generation" };
    }
    seen.add(member.memberId);
    members.push({ memberId: member.memberId, path: member.path, sha256: member.sha256 });
  }
  return { ok: true, value: { schema: RND_GENERATION_SCHEMA, generationId: object.generationId, parentGeneration: object.parentGeneration as string | null, members } };
}

function validateMember(source: string, id: string): boolean {
  const parsed = parseDocument(source, { documentId: `${id}.rn` as never, profile: markdownProfile });
  if (!parsed.ok) return false;
  return [...parsed.graph.sequences.values()].filter((record) => record.virtualKind === null && record.sequence[0] === parsed.documentRootId).length === 1;
}

export function readReknownPackage(root: string): ReknownPackageOutcome<ReknownPackageSnapshot> {
  if (!root.endsWith(".rnd")) return { ok: false, message: `"${root}" is not a .rnd package directory` };
  if (!safeDirectory(root)) return { ok: false, message: `a literal or symbolic .rnd path is invalid; "${root}" must be a directory` };
  const packageSource = safeRegularFile(join(root, RND_PACKAGE_MANIFEST));
  if (packageSource === null) return { ok: false, message: "package manifest is missing, unreadable, or symbolic" };
  const packageOutcome = parseReknownPackageManifest(packageSource);
  if (!packageOutcome.ok) return packageOutcome;
  const generationsRoot = join(root, ".generations");
  if (!safeDirectory(generationsRoot)) return { ok: false, message: "package generations directory is missing or symbolic" };
  const generationRoot = join(root, ".generations", packageOutcome.value.currentGeneration);
  if (!safeDirectory(generationRoot) || !safeDirectory(join(generationRoot, "members"))) return { ok: false, message: "current generation or members directory is missing or symbolic" };
  const generationSource = safeRegularFile(join(generationRoot, RND_GENERATION_MANIFEST));
  if (generationSource === null) return { ok: false, message: "generation manifest is missing, unreadable, or symbolic" };
  const generationOutcome = parseReknownGenerationManifest(generationSource);
  if (!generationOutcome.ok) return generationOutcome;
  if (generationOutcome.value.generationId !== packageOutcome.value.currentGeneration) return { ok: false, message: "package pointer and generation id disagree" };
  const members: ReknownMemberSnapshot[] = [];
  for (const member of generationOutcome.value.members) {
    const absolutePath = join(generationRoot, member.path);
    const source = safeRegularFile(absolutePath);
    if (source === null) return { ok: false, message: `${member.path} is missing, unreadable, or symbolic` };
    if (digest(source) !== member.sha256) return { ok: false, message: `digest mismatch for ${member.path}` };
    if (!validateMember(source, member.memberId)) return { ok: false, message: `${member.path} is not exactly one canonical top-level sequence` };
    members.push({ ...member, source, absolutePath });
  }
  return { ok: true, value: { root, package: packageOutcome.value, generation: generationOutcome.value, members } };
}

export function projectionForPackage(snapshot: ReknownPackageSnapshot): ReknownProjection {
  let text = `# ${snapshot.package.title}\n\n`;
  const spans: ProjectionMemberSpan[] = [];
  for (let index = 0; index < snapshot.members.length; index++) {
    const member = snapshot.members[index]!;
    const body = member.source.trimEnd();
    const start = Buffer.byteLength(text, "utf8");
    text += body;
    const end = Buffer.byteLength(text, "utf8");
    spans.push({ projectionStartByte: start, projectionEndByte: end, memberId: member.memberId, memberPath: member.absolutePath, memberStartByte: 0, memberEndByte: Buffer.byteLength(body, "utf8") });
    text += index === snapshot.members.length - 1 ? "\n" : "\n\n";
  }
  return { text, spans };
}

function byteToChar(text: string, target: number): number {
  let byte = 0;
  let char = 0;
  while (char < text.length && byte < target) {
    const point = text.codePointAt(char)!;
    const value = String.fromCodePoint(point);
    byte += Buffer.byteLength(value, "utf8");
    char += value.length;
  }
  return char;
}

export function sequencesFromProjection(text: string): ReknownPackageOutcome<{ readonly title: string; readonly sequences: readonly string[] }> {
  const firstNewline = text.indexOf("\n");
  const firstLine = firstNewline === -1 ? text : text.slice(0, firstNewline);
  const match = /^#\s+(.+?)\s*$/.exec(firstLine);
  if (match === null) return { ok: false, message: "projection must begin with one manifest-backed '# Title' heading" };
  const parsed = parseDocument(text, { documentId: "reknown-projection.rn" as never, profile: markdownProfile });
  if (!parsed.ok) return { ok: false, message: `projection does not parse (${parsed.diagnostics.map((finding) => finding.code).join(", ")})` };
  const records = [...parsed.graph.sequences.values()]
    .filter((record) => record.virtualKind === null && record.sequence[0] === parsed.documentRootId && record.span !== null)
    .sort((a, b) => a.span!.startByte - b.span!.startByte);
  const sequences = records.map((record) => `${text.slice(byteToChar(text, record.span!.startByte), byteToChar(text, record.span!.endByte)).trimEnd()}\n`);
  if (sequences.length === 0 || sequences.some((source, index) => !validateMember(source, `projection-${String(index)}`))) return { ok: false, message: "every projection body must be exactly one top-level canonical sequence" };
  return { ok: true, value: { title: match[1]!, sequences } };
}

function tokens(source: string): readonly string[] {
  return source.match(/[\p{L}\p{N}_-]+|[^\s]/gu) ?? [];
}

export function lcsOverlap(left: string, right: string): number {
  const a = tokens(left);
  const b = tokens(right);
  const row = new Uint32Array(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = 0;
    for (let j = 1; j <= b.length; j++) {
      const above = row[j]!;
      row[j] = a[i - 1] === b[j - 1] ? diagonal + 1 : Math.max(row[j]!, row[j - 1]!);
      diagonal = above;
    }
  }
  return row[b.length]!;
}

/** Exact matching first, then deterministic split/merge-aware overlap matching. */
export function assignMemberIds(
  oldMembers: readonly Pick<ReknownMemberSnapshot, "memberId" | "source">[],
  nextSources: readonly string[],
  uuid: () => string = randomUUID,
): readonly string[] {
  const assigned = new Array<string | null>(nextSources.length).fill(null);
  const usedOld = new Set<number>();
  for (let next = 0; next < nextSources.length; next++) {
    const exact = oldMembers.findIndex((member, old) => !usedOld.has(old) && member.source === nextSources[next]);
    if (exact !== -1) {
      assigned[next] = oldMembers[exact]!.memberId;
      usedOld.add(exact);
    }
  }
  const preferences = new Map<number, { readonly next: number; readonly score: number }[]>();
  for (let old = 0; old < oldMembers.length; old++) {
    if (usedOld.has(old)) continue;
    const candidates = nextSources.flatMap((source, next) => {
      if (assigned[next] !== null) return [];
      const score = lcsOverlap(oldMembers[old]!.source, source);
      return score === 0 ? [] : [{ next, score }];
    }).sort((a, b) => b.score - a.score || a.next - b.next);
    preferences.set(old, candidates);
  }
  const accepted = new Map<number, number>();
  const cursor = new Map<number, number>();
  const queue = [...preferences.keys()].sort((a, b) => a - b);
  while (queue.length > 0) {
    const old = queue.shift()!;
    const list = preferences.get(old)!;
    const at = cursor.get(old) ?? 0;
    const proposal = list[at];
    if (proposal === undefined) continue;
    cursor.set(old, at + 1);
    const incumbent = accepted.get(proposal.next);
    if (incumbent === undefined || old < incumbent) {
      if (incumbent !== undefined) queue.push(incumbent);
      accepted.set(proposal.next, old);
    } else {
      queue.push(old);
    }
  }
  for (const [next, old] of accepted) assigned[next] = oldMembers[old]!.memberId;
  return assigned.map((id) => id ?? uuid());
}

function fsyncDirectory(path: string): void {
  let fd: number | null = null;
  try { fd = openSync(path, "r"); fsyncSync(fd); } catch { /* platform-specific */ } finally { if (fd !== null) closeSync(fd); }
}

function durableWrite(path: string, source: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const fd = openSync(path, "wx", 0o600);
  try { writeFileSync(fd, source); fsyncSync(fd); } finally { closeSync(fd); }
}

function atomicPointer(path: string, source: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = join(dirname(path), `.${randomBytes(10).toString("hex")}.tmp`);
  durableWrite(temporary, source);
  renameSync(temporary, path);
  fsyncDirectory(dirname(path));
}

export interface ReknownSaveResult {
  readonly changed: boolean;
  readonly generationId: string;
  readonly parentGeneration: string | null;
  readonly changedMembers: readonly ReknownMemberSnapshot[];
  /** Every member file in the newly published generation, including exact-content matches. */
  readonly generationMembers: readonly ReknownMemberSnapshot[];
  readonly manifestPath: string;
  readonly generationManifestPath: string;
}

export function saveReknownProjection(root: string, text: string, uuid: () => string = randomUUID): ReknownPackageOutcome<ReknownSaveResult> {
  const snapshotOutcome = readReknownPackage(root);
  if (!snapshotOutcome.ok) return snapshotOutcome;
  const parsed = sequencesFromProjection(text);
  if (!parsed.ok) return parsed;
  const snapshot = snapshotOutcome.value;
  const currentSources = snapshot.members.map((member) => member.source);
  if (parsed.value.title === snapshot.package.title && parsed.value.sequences.length === currentSources.length && parsed.value.sequences.every((source, index) => source === currentSources[index])) {
    return { ok: true, value: { changed: false, generationId: snapshot.generation.generationId, parentGeneration: snapshot.generation.parentGeneration, changedMembers: [], generationMembers: snapshot.members, manifestPath: join(root, RND_PACKAGE_MANIFEST), generationManifestPath: join(root, ".generations", snapshot.generation.generationId, RND_GENERATION_MANIFEST) } };
  }
  const generationId = uuid();
  if (!UUID.test(generationId)) return { ok: false, message: "UUID source returned an invalid generation id" };
  const ids = assignMemberIds(snapshot.members, parsed.value.sequences, uuid);
  if (ids.some((id) => !UUID.test(id)) || new Set(ids).size !== ids.length) return { ok: false, message: "UUID source returned an invalid or duplicate member id" };
  const generationRoot = join(root, ".generations", generationId);
  if (existsSync(generationRoot)) return { ok: false, message: `generation ${generationId} already exists` };
  try {
    mkdirSync(join(generationRoot, "members"), { recursive: true });
    const members: ReknownMemberSnapshot[] = [];
    for (let index = 0; index < parsed.value.sequences.length; index++) {
      const memberId = ids[index]!;
      const source = parsed.value.sequences[index]!;
      const path = `members/${memberId}.rn`;
      const absolutePath = join(generationRoot, path);
      durableWrite(absolutePath, source);
      members.push({ memberId, path, sha256: digest(source), source, absolutePath });
    }
    const generation: ReknownGenerationManifest = { schema: RND_GENERATION_SCHEMA, generationId, parentGeneration: snapshot.generation.generationId, members: members.map(({ memberId, path, sha256 }) => ({ memberId, path, sha256 })) };
    const generationManifestPath = join(generationRoot, RND_GENERATION_MANIFEST);
    durableWrite(generationManifestPath, `${JSON.stringify(generation, null, 2)}\n`);
    fsyncDirectory(join(generationRoot, "members"));
    fsyncDirectory(generationRoot);
    const nextPackage: ReknownPackageManifest = { ...snapshot.package, title: parsed.value.title, currentGeneration: generationId };
    const manifestPath = join(root, RND_PACKAGE_MANIFEST);
    atomicPointer(manifestPath, `${JSON.stringify(nextPackage, null, 2)}\n`);
    const oldById = new Map(snapshot.members.map((member) => [member.memberId, member.source]));
    const changedMembers = members.filter((member) => oldById.get(member.memberId) !== member.source);
    return { ok: true, value: { changed: true, generationId, parentGeneration: snapshot.generation.generationId, changedMembers, generationMembers: members, manifestPath, generationManifestPath } };
  } catch (error) {
    return { ok: false, message: `new generation was not activated (${error instanceof Error ? error.message : String(error)})` };
  }
}

export function createReknownPackage(root: string, title: string, sources: readonly string[], uuid: () => string = randomUUID): ReknownPackageOutcome<ReknownPackageSnapshot> {
  if (!root.endsWith(".rnd")) return { ok: false, message: "Reknown package path must end in .rnd" };
  if (existsSync(root)) return { ok: false, message: `"${root}" already exists` };
  if (title.trim().length === 0) return { ok: false, message: "Reknown package title must not be blank" };
  if (sources.length === 0 || sources.some((source, index) => !validateMember(source, `new-${String(index)}`))) return { ok: false, message: "a package needs one or more valid single-sequence .rn members" };
  const packageId = uuid();
  const generationId = uuid();
  if (!UUID.test(packageId) || !UUID.test(generationId)) return { ok: false, message: "UUID source returned an invalid id" };
  const memberIds = sources.map(() => uuid());
  if (memberIds.some((id) => !UUID.test(id)) || new Set(memberIds).size !== memberIds.length) return { ok: false, message: "UUID source returned an invalid or duplicate member id" };
  try {
    const generationRoot = join(root, ".generations", generationId);
    mkdirSync(join(generationRoot, "members"), { recursive: true });
    const members = sources.map((source, index): ReknownMemberSnapshot => {
      const memberId = memberIds[index]!;
      const path = `members/${memberId}.rn`;
      const absolutePath = join(generationRoot, path);
      durableWrite(absolutePath, source.endsWith("\n") ? source : `${source}\n`);
      const normalized = source.endsWith("\n") ? source : `${source}\n`;
      return { memberId, path, sha256: digest(normalized), source: normalized, absolutePath };
    });
    const generation: ReknownGenerationManifest = { schema: RND_GENERATION_SCHEMA, generationId, parentGeneration: null, members: members.map(({ memberId, path, sha256 }) => ({ memberId, path, sha256 })) };
    durableWrite(join(generationRoot, RND_GENERATION_MANIFEST), `${JSON.stringify(generation, null, 2)}\n`);
    const packageManifest: ReknownPackageManifest = { schema: RND_PACKAGE_SCHEMA, packageId, title, currentGeneration: generationId };
    durableWrite(join(root, RND_PACKAGE_MANIFEST), `${JSON.stringify(packageManifest, null, 2)}\n`);
    fsyncDirectory(generationRoot);
    fsyncDirectory(root);
    return { ok: true, value: { root, package: packageManifest, generation, members } };
  } catch (error) {
    return { ok: false, message: `Reknown package was not published (${error instanceof Error ? error.message : String(error)})` };
  }
}

export function adoptReknownPackage(root: string, title: string, looseFiles: readonly string[], uuid: () => string = randomUUID): ReknownPackageOutcome<ReknownPackageSnapshot> {
  const sources: string[] = [];
  const basenames = looseFiles.map((path) => basename(path));
  if (new Set(basenames).size !== basenames.length) return { ok: false, message: "loose files with duplicate basenames cannot share a recoverable backup" };
  for (const path of looseFiles) {
    const source = safeRegularFile(path);
    if (source === null) return { ok: false, message: `"${path}" is missing, unreadable, or symbolic` };
    if (!validateMember(source, path)) return { ok: false, message: `"${path}" is not exactly one top-level canonical sequence` };
    sources.push(source);
  }
  const packageIds = Array.from({ length: sources.length + 2 }, uuid);
  const backupId = uuid();
  if (packageIds.some((id) => !UUID.test(id)) || !UUID.test(backupId)) return { ok: false, message: "UUID source returned an invalid package or adoption-backup id" };
  let idAt = 0;
  const created = createReknownPackage(root, title, sources, () => packageIds[idAt++]!);
  if (!created.ok) return created;
  const backup = join(root, ".adopted-backup", backupId);
  try {
    mkdirSync(backup, { recursive: true });
    for (const path of looseFiles) renameSync(path, join(backup, basename(path)));
    fsyncDirectory(backup);
    return created;
  } catch (error) {
    return { ok: false, message: `package was created, but adoption backup is incomplete at "${backup}" (${error instanceof Error ? error.message : String(error)})` };
  }
}
