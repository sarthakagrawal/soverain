import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { deflateSync } from "node:zlib";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import type { ContentId, DeskId, RuleId } from "@soverain/version-core";
import type { AdoptReceipt, AdoptedFile } from "./git-bridge.js";
import { readRecords } from "./record.js";
import type { Shelf } from "./shelf.js";
import { history, type KeepReceipt, type TrackedDesk } from "./workspace.js";

type GitObjectFormat = "sha1" | "sha256";
type GitObjectType = "blob" | "tree" | "commit" | "tag";

export interface GitExportReceipt {
  readonly schema: "writ/git-export@1";
  readonly desk: RuleId;
  readonly gitHead: string | null;
  readonly objectCount: number;
  readonly target: string;
}

function safeRoot(target: string): { readonly root: string; readonly git: string } {
  const requested = resolve(target);
  mkdirSync(requested, { recursive: true });
  if (!lstatSync(requested).isDirectory() || lstatSync(requested).isSymbolicLink()) throw new Error(`git export target is not a real directory: ${requested}`);
  const root = realpathSync(requested);
  const git = join(root, ".git");
  if (existsSync(git)) throw new Error(`git export target already has a .git directory: ${root}`);
  mkdirSync(join(git, "objects"), { recursive: true, mode: 0o700 });
  mkdirSync(join(git, "refs", "heads"), { recursive: true, mode: 0o700 });
  mkdirSync(join(git, "refs", "tags"), { recursive: true, mode: 0o700 });
  return Object.freeze({ root, git });
}

function objectBytes(type: GitObjectType, content: Uint8Array): Uint8Array {
  const header = new TextEncoder().encode(`${type} ${String(content.byteLength)}\0`);
  const result = new Uint8Array(header.length + content.length);
  result.set(header, 0);
  result.set(content, header.length);
  return result;
}

function oid(format: GitObjectFormat, type: GitObjectType, content: Uint8Array): string {
  return createHash(format).update(objectBytes(type, content)).digest("hex");
}

function writeObject(git: string, format: GitObjectFormat, type: GitObjectType, content: Uint8Array, expected?: string): string {
  const id = oid(format, type, content);
  if (expected !== undefined && id !== expected) throw new Error(`git object round trip changed ${expected} to ${id}`);
  const path = join(git, "objects", id.slice(0, 2), id.slice(2));
  if (!existsSync(path)) {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(path, deflateSync(objectBytes(type, content)), { mode: 0o444 });
  }
  return id;
}

function safeRef(git: string, name: string): string {
  if (!name.startsWith("refs/") || name.includes("\0") || name.includes("\\") || name.split("/").some((part) => part === "" || part === "." || part === "..")) {
    throw new Error(`unsafe git ref ${JSON.stringify(name)}`);
  }
  const path = resolve(git, name);
  if (!path.startsWith(`${git}${sep}`)) throw new Error(`git ref escapes repository: ${name}`);
  return path;
}

function writeRef(git: string, name: string, id: string): void {
  const path = safeRef(git, name);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, `${id}\n`, { encoding: "utf8", mode: 0o644 });
}

function config(format: GitObjectFormat): string {
  const extension = format === "sha256" ? "\n[extensions]\n\tobjectFormat = sha256" : "";
  return `[core]\n\trepositoryFormatVersion = ${format === "sha256" ? "1" : "0"}\n\tfileMode = true\n\tbare = false\n\tlogAllRefUpdates = true${extension}\n`;
}

function initializeControlFiles(git: string, format: GitObjectFormat, headRef: string): void {
  writeFileSync(join(git, "config"), config(format), { encoding: "utf8", mode: 0o644 });
  writeFileSync(join(git, "HEAD"), `ref: ${headRef}\n`, { encoding: "utf8", mode: 0o644 });
  writeFileSync(join(git, "description"), "Soverain Writ library\n", { encoding: "utf8", mode: 0o644 });
}

function safeWorktreePath(root: string, path: string): string {
  if (isAbsolute(path) || path.includes("\0")) throw new Error(`unsafe git path ${JSON.stringify(path)}`);
  if (path.split("/").some((part) => part === "" || part === "." || part === ".." || part === ".git")) throw new Error(`unsafe git path ${JSON.stringify(path)}`);
  const target = resolve(root, path);
  if (!target.startsWith(`${root}${sep}`)) throw new Error(`git path escapes worktree: ${path}`);
  return target;
}

interface PreparedWorktreeFile {
  readonly path: string;
  readonly mode: "100644" | "100755";
  readonly oid: string;
  readonly bytes: Uint8Array;
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.length === right.length && left.every((byte, index) => byte === right[index]);
}

function prepareAdoptedWorktree(shelf: Shelf, files: readonly AdoptedFile[]): readonly PreparedWorktreeFile[] {
  const result: PreparedWorktreeFile[] = [];
  for (const file of files) {
    const version = shelf.getVersion(file.versionId);
    if (version === null) throw new Error(`missing adopted writing ${file.versionId}`);
    const bytes = shelf.getBytes(version[1] as ContentId);
    if (bytes === null) throw new Error(`missing adopted content ${version[1]}`);
    result.push(Object.freeze({
      path: file.path,
      mode: file.mode === "100755" ? "100755" : "100644",
      oid: file.blobOid,
      bytes,
    }));
  }
  return Object.freeze(result);
}

function preflightWorktree(target: string, files: readonly PreparedWorktreeFile[]): void {
  const requested = resolve(target);
  mkdirSync(requested, { recursive: true });
  const root = realpathSync(requested);
  for (const file of files) {
    const path = safeWorktreePath(root, file.path);
    let cursor = root;
    for (const part of file.path.split("/").slice(0, -1)) {
      cursor = join(cursor, part);
      if (!existsSync(cursor)) break;
      const stats = lstatSync(cursor);
      if (!stats.isDirectory() || stats.isSymbolicLink()) throw new Error(`git export path crosses a non-directory or symbolic link: ${cursor}`);
    }
    if (!existsSync(path)) continue;
    const stats = lstatSync(path);
    if (!stats.isFile() || stats.isSymbolicLink()) throw new Error(`git export target is not a real file: ${path}`);
    if (!sameBytes(readFileSync(path), file.bytes)) throw new Error(`git export would overwrite unkept bytes at ${file.path}`);
  }
}

function restoreWorktree(root: string, files: readonly PreparedWorktreeFile[]): void {
  for (const file of files) {
    const path = safeWorktreePath(root, file.path);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, file.bytes);
    chmodSync(path, file.mode === "100755" ? 0o755 : 0o644);
  }
}

function indexEntry(root: string, file: PreparedWorktreeFile, hashLength: number): Buffer {
  const path = safeWorktreePath(root, file.path);
  const stats = statSync(path);
  const name = Buffer.from(file.path, "utf8");
  const fixedLength = 40 + hashLength + 2;
  const length = Math.ceil((fixedLength + name.length + 1) / 8) * 8;
  const entry = Buffer.alloc(length);
  const times = [stats.ctimeMs, stats.mtimeMs];
  let offset = 0;
  for (const milliseconds of times) {
    const seconds = Math.floor(milliseconds / 1_000);
    entry.writeUInt32BE(seconds >>> 0, offset);
    entry.writeUInt32BE(Math.floor((milliseconds - seconds * 1_000) * 1_000_000) >>> 0, offset + 4);
    offset += 8;
  }
  for (const value of [stats.dev, stats.ino, Number.parseInt(file.mode, 8), stats.uid, stats.gid, stats.size]) {
    entry.writeUInt32BE(Number(value) >>> 0, offset);
    offset += 4;
  }
  const objectName = Buffer.from(file.oid, "hex");
  if (objectName.length !== hashLength) throw new Error(`git index object id has the wrong width: ${file.oid}`);
  objectName.copy(entry, offset);
  offset += hashLength;
  entry.writeUInt16BE(Math.min(name.length, 0x0fff), offset);
  offset += 2;
  name.copy(entry, offset);
  return entry;
}

function writeIndex(git: string, root: string, format: GitObjectFormat, files: readonly PreparedWorktreeFile[]): void {
  const sorted = [...files].sort((left, right) => Buffer.compare(Buffer.from(left.path), Buffer.from(right.path)));
  const header = Buffer.alloc(12);
  header.write("DIRC", 0, "ascii");
  header.writeUInt32BE(2, 4);
  header.writeUInt32BE(sorted.length, 8);
  const content = Buffer.concat([header, ...sorted.map((file) => indexEntry(root, file, format === "sha1" ? 20 : 32))]);
  const checksum = createHash(format).update(content).digest();
  writeFileSync(join(git, "index"), Buffer.concat([content, checksum]), { mode: 0o644 });
}

export function exportAdoptedGit(shelf: Shelf, receipt: AdoptReceipt, target: string): GitExportReceipt {
  const headFiles = receipt.headCommit === null ? [] : receipt.commits.find((commit) => commit.oid === receipt.headCommit)?.files ?? [];
  const worktree = prepareAdoptedWorktree(shelf, headFiles);
  preflightWorktree(target, worktree);
  const output = safeRoot(target);
  initializeControlFiles(output.git, receipt.sourceObjectFormat, receipt.headSymbolicRef ?? "refs/heads/main");
  for (const object of receipt.objects) {
    const bytes = shelf.getBytes(object.contentId);
    if (bytes === null) throw new Error(`missing adopted object content ${object.contentId}`);
    writeObject(output.git, receipt.sourceObjectFormat, object.type, bytes, object.oid);
  }
  for (const ref of receipt.refs) writeRef(output.git, ref.name, ref.oid);
  if (receipt.headCommit !== null && receipt.headSymbolicRef === null) {
    writeRef(output.git, "refs/heads/main", receipt.headCommit);
  }
  restoreWorktree(output.root, worktree);
  writeIndex(output.git, output.root, receipt.sourceObjectFormat, worktree);
  return Object.freeze({
    schema: "writ/git-export@1",
    desk: receipt.ruleId,
    gitHead: receipt.headCommit,
    objectCount: receipt.objects.length,
    target: output.root,
  });
}

interface TreeFile {
  readonly path: string;
  readonly mode: "100644" | "100755";
  readonly oid: string;
}

interface TreeNode {
  readonly files: Map<string, TreeFile>;
  readonly directories: Map<string, TreeNode>;
}

function treeNode(): TreeNode {
  return { files: new Map(), directories: new Map() };
}

function insertTree(root: TreeNode, file: TreeFile): void {
  const parts = file.path.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) throw new Error(`unsafe kept path ${file.path}`);
  let node = root;
  for (const directory of parts.slice(0, -1)) {
    let child = node.directories.get(directory);
    if (child === undefined) {
      child = treeNode();
      node.directories.set(directory, child);
    }
    node = child;
  }
  const name = parts.at(-1);
  if (name === undefined) throw new Error(`invalid kept path ${file.path}`);
  node.files.set(name, file);
}

function hexadecimalBytes(value: string): Uint8Array {
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  return bytes;
}

function encodeTree(git: string, node: TreeNode): string {
  const entries: { readonly name: string; readonly directory: boolean; readonly mode: string; readonly oid: string }[] = [];
  for (const [name, child] of node.directories) entries.push({ name, directory: true, mode: "40000", oid: encodeTree(git, child) });
  for (const [name, file] of node.files) entries.push({ name, directory: false, mode: file.mode, oid: file.oid });
  entries.sort((left, right) => Buffer.compare(Buffer.from(`${left.name}${left.directory ? "/" : ""}`), Buffer.from(`${right.name}${right.directory ? "/" : ""}`)));
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (const entry of entries) {
    const prefix = new TextEncoder().encode(`${entry.mode} ${entry.name}\0`);
    const id = hexadecimalBytes(entry.oid);
    chunks.push(prefix, id);
    length += prefix.length + id.length;
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return writeObject(git, "sha1", "tree", bytes);
}

function nativeCommit(git: string, shelf: Shelf, receipt: KeepReceipt, parents: readonly string[]): string {
  const root = treeNode();
  for (const file of receipt.files) {
    const version = shelf.getVersion(file.versionId);
    if (version === null) throw new Error(`missing kept writing ${file.versionId}`);
    const bytes = shelf.getBytes(version[1] as ContentId);
    if (bytes === null) throw new Error(`missing kept content ${version[1]}`);
    insertTree(root, {
      path: file.path,
      mode: file.executable ? "100755" : "100644",
      oid: writeObject(git, "sha1", "blob", bytes),
    });
  }
  const tree = encodeTree(git, root);
  const seconds = Math.floor(Date.parse(receipt.keptAt) / 1000);
  const parentLines = parents.map((parent) => `parent ${parent}\n`).join("");
  const message = receipt.message ?? `keep ${receipt.name}`;
  const body = `tree ${tree}\n${parentLines}author Soverain Writ <writ@soverain.local> ${String(seconds)} +0000\ncommitter Soverain Writ <writ@soverain.local> ${String(seconds)} +0000\n\n${message}\n`;
  return writeObject(git, "sha1", "commit", new TextEncoder().encode(body));
}

function nativeReceipts(shelf: Shelf, rule: RuleId): readonly KeepReceipt[] {
  return Object.freeze(readRecords<unknown>(shelf).flatMap((entry): KeepReceipt[] => {
    const candidate = entry.value as Partial<KeepReceipt>;
    return candidate.schema === "writ/keep@1" && candidate.ruleId === rule ? [candidate as KeepReceipt] : [];
  }));
}

function secondaryNativeParents(
  shelf: Shelf,
  receipt: KeepReceipt,
  receipts: readonly KeepReceipt[],
  byId: ReadonlyMap<DeskId, KeepReceipt>,
  positions: ReadonlyMap<DeskId, number>,
): readonly KeepReceipt[] {
  const firstParent = receipt.antecedent === null ? undefined : byId.get(receipt.antecedent);
  const firstDeskLine = new Set(receipt.antecedent === null ? [] : shelf.was(receipt.antecedent));
  const currentPosition = positions.get(receipt.deskId) ?? receipts.length;
  const candidates = new Map<DeskId, KeepReceipt>();
  for (const file of receipt.files) {
    const firstMember = firstParent?.files.find((candidate) => candidate.path === file.path);
    const firstMemberLine = new Set(firstMember === undefined ? [] : shelf.was(firstMember.versionId));
    const branchMemberLine = new Set(shelf.was(file.versionId).filter((id) => !firstMemberLine.has(id)));
    if (branchMemberLine.size === 0) continue;
    for (let index = 0; index < currentPosition; index += 1) {
      const candidate = receipts[index];
      if (candidate === undefined || candidate.deskId === receipt.deskId || firstDeskLine.has(candidate.deskId)) continue;
      const candidateMember = candidate.files.find((entry) => entry.path === file.path);
      if (candidateMember !== undefined && branchMemberLine.has(candidateMember.versionId)) candidates.set(candidate.deskId, candidate);
    }
  }
  return Object.freeze([...candidates.values()]
    .filter((candidate) => ![...candidates.values()].some((other) => other.deskId !== candidate.deskId && shelf.was(other.deskId).includes(candidate.deskId)))
    .sort((left, right) => left.deskId.localeCompare(right.deskId)));
}

function prepareKeptWorktree(shelf: Shelf, receipt: KeepReceipt | undefined): readonly PreparedWorktreeFile[] {
  if (receipt === undefined) return Object.freeze([]);
  return Object.freeze(receipt.files.map((file): PreparedWorktreeFile => {
    const version = shelf.getVersion(file.versionId);
    if (version === null) throw new Error(`missing kept writing ${file.versionId}`);
    const bytes = shelf.getBytes(version[1] as ContentId);
    if (bytes === null) throw new Error(`missing kept content ${version[1]}`);
    return Object.freeze({
      path: file.path,
      mode: file.executable ? "100755" : "100644",
      oid: oid("sha1", "blob", bytes),
      bytes,
    });
  }));
}

export function exportNativeGit(shelf: Shelf, desk: TrackedDesk, target: string): GitExportReceipt {
  const line = [...history(shelf, desk)].reverse();
  const worktree = prepareKeptWorktree(shelf, line.at(-1));
  preflightWorktree(target, worktree);
  const output = safeRoot(target);
  initializeControlFiles(output.git, "sha1", "refs/heads/main");
  const receipts = nativeReceipts(shelf, desk.ruleId);
  const byId = new Map(receipts.map((receipt) => [receipt.deskId, receipt]));
  const positions = new Map(receipts.map((receipt, index) => [receipt.deskId, index]));
  const commits = new Map<DeskId, string>();
  const active = new Set<DeskId>();
  const emitted: KeepReceipt[] = [];
  const emit = (receipt: KeepReceipt): string => {
    const present = commits.get(receipt.deskId);
    if (present !== undefined) return present;
    if (active.has(receipt.deskId)) throw new Error(`cyclic native Git parent derivation at ${receipt.deskId}`);
    active.add(receipt.deskId);
    const first = receipt.antecedent === null ? [] : [byId.get(receipt.antecedent)].filter((entry): entry is KeepReceipt => entry !== undefined);
    const parents = [...first, ...secondaryNativeParents(shelf, receipt, receipts, byId, positions)]
      .filter((entry, index, values) => values.findIndex((candidate) => candidate.deskId === entry.deskId) === index)
      .map(emit);
    const commit = nativeCommit(output.git, shelf, receipt, parents);
    active.delete(receipt.deskId);
    commits.set(receipt.deskId, commit);
    emitted.push(receipt);
    return commit;
  };
  const head = line.at(-1) === undefined ? null : emit(line.at(-1)!);
  if (head !== null) writeRef(output.git, "refs/heads/main", head);
  restoreWorktree(output.root, worktree);
  writeIndex(output.git, output.root, "sha1", worktree);
  return Object.freeze({
    schema: "writ/git-export@1",
    desk: desk.ruleId,
    gitHead: head,
    objectCount: emitted.reduce((count, receipt) => count + receipt.files.length + 2, 0),
    target: output.root,
  });
}
