import { mkdirSync } from "node:fs";
import { basename, resolve } from "node:path";
import {
  desk as versionDesk,
  ruleIdOf,
  writing,
  type ContentId,
  type DeskId,
  type RuleId,
  type VersionId,
} from "@soverain/version-core";
import { appendRecord, readRecords } from "./record.js";
import { WritError, captured, initLibrary, invoke, invokeBytes, type GitRunner, type Library } from "./git.js";
import type { Shelf } from "./shelf.js";

export interface AdoptedFile {
  readonly path: string;
  readonly mode: string;
  readonly blobOid: string;
  readonly versionId: VersionId;
}

export interface AdoptedCommit {
  readonly oid: string;
  readonly parents: readonly string[];
  readonly treeOid: string;
  readonly authoredAt: string;
  readonly committedAt: string;
  readonly author: string;
  readonly committer: string;
  readonly subject: string;
  readonly message: string;
  readonly messageBase64: string;
  readonly deskId: DeskId;
  readonly files: readonly AdoptedFile[];
}

export interface AdoptedObject {
  readonly oid: string;
  readonly type: "blob" | "tree" | "commit" | "tag";
  readonly contentId: ContentId;
}

export interface AdoptedRef {
  readonly name: string;
  readonly oid: string;
}

export interface AdoptReceipt {
  readonly schema: "writ/adopt@1";
  readonly sourceObjectFormat: "sha1" | "sha256";
  readonly deskName: string;
  readonly ruleId: RuleId;
  readonly head: DeskId | null;
  readonly headCommit: string | null;
  readonly headSymbolicRef: string | null;
  readonly commits: readonly AdoptedCommit[];
  readonly objects: readonly AdoptedObject[];
  readonly refs: readonly AdoptedRef[];
  readonly createdAt: string;
}

export interface InitReceipt {
  readonly schema: "writ/init@1";
  readonly desk: RuleId;
  readonly sourceHead: DeskId | null;
  readonly gitHead: string | null;
  readonly objectCount: number;
  readonly target: string;
}

export interface GitVersionProjection {
  readonly ruleId: RuleId;
  readonly head: DeskId | null;
  readonly headCommit: string | null;
  readonly headSymbolicRef: string | null;
  readonly headOrder: readonly string[];
  readonly commits: readonly AdoptedCommit[];
}

function text(library: Library, args: readonly string[], allowEmpty = false): string {
  const result = invoke(library.runner, library.root, args);
  if (result.exitCode !== 0) {
    if (allowEmpty) return "";
    throw new WritError("WR002", `git ${args.join(" ")} failed: ${captured(result)}`);
  }
  return result.stdout;
}

function binary(library: Library, args: readonly string[]): Uint8Array {
  const result = invokeBytes(library.runner, library.root, args);
  if (result.exitCode !== 0) throw new WritError("WR002", `git ${args.join(" ")} failed: ${captured({ ...result, stdout: "" })}`);
  return result.stdout;
}

function firstDoubleNewline(bytes: Uint8Array): number {
  for (let index = 0; index + 1 < bytes.length; index += 1) {
    if (bytes[index] === 0x0a && bytes[index + 1] === 0x0a) return index;
  }
  return bytes.length;
}

function commitMetadata(library: Library, oid: string): Omit<AdoptedCommit, "oid" | "parents" | "deskId" | "files"> {
  const raw = binary(library, ["cat-file", "commit", oid]);
  const boundary = firstDoubleNewline(raw);
  const headers = new TextDecoder("utf-8").decode(raw.subarray(0, boundary)).split("\n");
  const messageBytes = boundary === raw.length ? new Uint8Array() : raw.subarray(boundary + 2);
  const dates = text(library, ["show", "-s", "--format=%aI%x00%cI%x00%s", oid]).replace(/\r?\n$/, "").split("\0");
  const treeOid = headers.find((line) => line.startsWith("tree "))?.slice(5) ?? "";
  const author = headers.find((line) => line.startsWith("author "))?.slice(7) ?? "";
  const committer = headers.find((line) => line.startsWith("committer "))?.slice(10) ?? "";
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(treeOid)) throw new Error(`commit ${oid} has no valid tree`);
  return Object.freeze({
    treeOid,
    authoredAt: dates[0] ?? "",
    committedAt: dates[1] ?? "",
    author,
    committer,
    subject: dates[2] ?? "",
    message: new TextDecoder("utf-8").decode(messageBytes),
    messageBase64: Buffer.from(messageBytes).toString("base64"),
  });
}

function historyTips(library: Library): readonly string[] {
  const refs = text(library, ["for-each-ref", "--format=%(refname)"], true)
    .split(/\r?\n/)
    .filter((ref) => ref !== "" && !ref.startsWith("refs/writ/"));
  const head = text(library, ["rev-parse", "--verify", "HEAD"], true).trim();
  return Object.freeze([...new Set([...refs, ...(head === "" ? [] : [head])])].sort());
}

function commitRows(library: Library): readonly { readonly oid: string; readonly parents: readonly string[]; readonly metadata: Omit<AdoptedCommit, "oid" | "parents" | "deskId" | "files"> }[] {
  const tips = historyTips(library);
  if (tips.length === 0) return Object.freeze([]);
  const output = text(library, ["rev-list", "--reverse", "--topo-order", "--parents", ...tips]).trim();
  if (output === "") return Object.freeze([]);
  return Object.freeze(output.split(/\r?\n/).map((line) => {
    const [oid = "", ...parents] = line.trim().split(/ +/);
    return Object.freeze({ oid, parents: Object.freeze(parents), metadata: commitMetadata(library, oid) });
  }));
}

function treeFiles(library: Library, commit: string): readonly { readonly path: string; readonly mode: string; readonly blobOid: string }[] {
  const output = binary(library, ["ls-tree", "-r", "-z", commit]);
  const source = new TextDecoder("utf-8", { fatal: true }).decode(output);
  const files: { readonly path: string; readonly mode: string; readonly blobOid: string }[] = [];
  for (const row of source.split("\0")) {
    if (row === "") continue;
    const tab = row.indexOf("\t");
    if (tab === -1) continue;
    const fields = row.slice(0, tab).split(/ +/);
    if (fields[1] !== "blob" || fields[2] === undefined) continue;
    files.push(Object.freeze({ path: row.slice(tab + 1), mode: fields[0] ?? "100644", blobOid: fields[2] }));
  }
  files.sort((left, right) => left.path.localeCompare(right.path));
  return Object.freeze(files);
}

function importObjects(library: Library, shelf: Shelf): readonly AdoptedObject[] {
  const tips = historyTips(library);
  if (tips.length === 0) return Object.freeze([]);
  const listed = text(library, ["rev-list", "--objects", ...tips]);
  const ids = [...new Set(listed.split(/\r?\n/).map((line) => line.split(" ", 1)[0] ?? "").filter(Boolean))].sort();
  const objects: AdoptedObject[] = [];
  for (const oid of ids) {
    const kind = text(library, ["cat-file", "-t", oid]).trim();
    if (kind !== "blob" && kind !== "tree" && kind !== "commit" && kind !== "tag") continue;
    const bytes = binary(library, ["cat-file", kind, oid]);
    objects.push(Object.freeze({ oid, type: kind, contentId: shelf.putBytes(bytes) }));
  }
  return Object.freeze(objects);
}

function importRefs(library: Library): readonly AdoptedRef[] {
  const output = text(library, ["for-each-ref", "--format=%(refname)%00%(objectname)"], true);
  return Object.freeze(output.split(/\r?\n/).flatMap((line): AdoptedRef[] => {
    const [name, oid] = line.split("\0");
    if (name === undefined || oid === undefined || name.startsWith("refs/writ/")) return [];
    return [Object.freeze({ name, oid })];
  }).sort((left, right) => left.name.localeCompare(right.name)));
}

function headInformation(library: Library): { readonly symbolic: string | null; readonly oid: string | null } {
  const symbolic = text(library, ["symbolic-ref", "-q", "HEAD"], true).trim() || null;
  const oid = text(library, ["rev-parse", "--verify", "HEAD"], true).trim() || null;
  return Object.freeze({ symbolic, oid });
}

export function projectGitHistory(library: Library, shelf: Shelf, deskName = basename(library.root)): GitVersionProjection {
  const ruleBytes = new TextEncoder().encode(JSON.stringify({ kind: "folder", name: deskName, pattern: "**" }));
  const ruleId = ruleIdOf(ruleBytes);
  shelf.putBytes(ruleBytes);

  const rows = commitRows(library);
  const commits = new Map<string, AdoptedCommit>();
  const blobBytes = new Map<string, Uint8Array>();

  for (const row of rows) {
    const parentStates = row.parents.map((parent) => commits.get(parent)).filter((entry): entry is AdoptedCommit => entry !== undefined);
    const representedSecondaryParents = new Set<number>();
    const files: AdoptedFile[] = [];
    for (const file of treeFiles(library, row.oid)) {
      let bytes = blobBytes.get(file.blobOid);
      if (bytes === undefined) {
        bytes = binary(library, ["cat-file", "blob", file.blobOid]);
        blobBytes.set(file.blobOid, bytes);
      }
      shelf.putBytes(bytes);
      const parentFiles = parentStates.map((parent) => parent.files.find((candidate) => candidate.path === file.path));
      const firstParentLine = new Set(parentFiles[0] === undefined ? [] : shelf.was(parentFiles[0].versionId));
      const secondaryIndex = parentFiles.findIndex((candidate, index) => index > 0
        && !representedSecondaryParents.has(index)
        && candidate !== undefined
        && !firstParentLine.has(candidate.versionId));
      if (secondaryIndex > 0) {
        const secondary = parentFiles[secondaryIndex];
        if (secondary === undefined) throw new Error("selected Git merge parent has no member version");
        representedSecondaryParents.add(secondaryIndex);
        if (secondary.blobOid === file.blobOid) {
          files.push(Object.freeze({ ...file, versionId: secondary.versionId }));
        } else {
          const made = writing(secondary.versionId, bytes);
          shelf.putVersion(made.version);
          files.push(Object.freeze({ ...file, versionId: made.id }));
        }
        continue;
      }
      const matchingParent = parentFiles.find((candidate) => candidate?.blobOid === file.blobOid);
      if (matchingParent !== undefined) {
        files.push(Object.freeze({ ...file, versionId: matchingParent.versionId }));
        continue;
      }
      const prior = parentFiles.find((candidate) => candidate !== undefined);
      const made = writing(prior?.versionId ?? null, bytes);
      shelf.putVersion(made.version);
      files.push(Object.freeze({ ...file, versionId: made.id }));
    }
    const antecedent = parentStates[0]?.deskId ?? null;
    const snapshot = versionDesk(antecedent, ruleId, files.map((file) => file.versionId));
    shelf.putVersion(snapshot.version);
    commits.set(row.oid, Object.freeze({
      oid: row.oid,
      parents: row.parents,
      ...row.metadata,
      deskId: snapshot.id,
      files: Object.freeze(files),
    }));
  }

  const head = headInformation(library);
  const headCommit = head.oid;
  const headDesk = headCommit === null ? null : commits.get(headCommit)?.deskId ?? null;
  const headOrder = headCommit === null
    ? Object.freeze([])
    : Object.freeze(text(library, ["rev-list", "HEAD"]).split(/\r?\n/).filter(Boolean));
  if (headDesk !== null) {
    const chain: DeskId[] = [];
    let current: DeskId | null = headDesk;
    while (current !== null) {
      chain.push(current);
      current = shelf.getVersion(current)?.[0] as DeskId | null;
    }
    chain.reverse();
    let expected = shelf.head(ruleId);
    if (expected !== null && !chain.includes(expected)) throw new Error(`existing desk ${ruleId} is not on the adopted line`);
    const start = expected === null ? 0 : chain.indexOf(expected) + 1;
    for (const id of chain.slice(start)) {
      if (!shelf.advance(ruleId, expected, id)) throw new Error(`cannot advance adopted desk to ${id}`);
      expected = id;
    }
  }

  return Object.freeze({
    ruleId,
    head: headDesk,
    headCommit,
    headSymbolicRef: head.symbolic,
    headOrder,
    commits: Object.freeze([...commits.values()]),
  });
}

export function adopt(library: Library, shelf: Shelf, deskName = basename(library.root)): AdoptReceipt {
  const projection = projectGitHistory(library, shelf, deskName);

  const format = text(library, ["rev-parse", "--show-object-format"]).trim();
  if (format !== "sha1" && format !== "sha256") throw new Error(`unsupported git object format ${format}`);
  const receipt: AdoptReceipt = Object.freeze({
    schema: "writ/adopt@1",
    sourceObjectFormat: format,
    deskName,
    ruleId: projection.ruleId,
    head: projection.head,
    headCommit: projection.headCommit,
    headSymbolicRef: projection.headSymbolicRef,
    commits: projection.commits,
    objects: importObjects(library, shelf),
    refs: importRefs(library),
    createdAt: new Date().toISOString(),
  });
  appendRecord(shelf, receipt);
  return receipt;
}

export function adoptedDesk(shelf: Shelf, nameOrRule: string): AdoptReceipt | null {
  const matches = readRecords<unknown>(shelf).flatMap((entry): AdoptReceipt[] => {
    const value = entry.value as Partial<AdoptReceipt>;
    if (value.schema !== "writ/adopt@1") return [];
    return value.ruleId === nameOrRule || value.deskName === nameOrRule ? [value as AdoptReceipt] : [];
  });
  matches.sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  return matches.at(-1) ?? null;
}

function writeGitObject(library: Library, shelf: Shelf, object: AdoptedObject): void {
  const bytes = shelf.getBytes(object.contentId);
  if (bytes === null) throw new Error(`missing adopted git object bytes ${object.contentId}`);
  const result = invokeBytes(library.runner, library.root, ["hash-object", "-w", "-t", object.type, "--stdin"], bytes);
  if (result.exitCode !== 0) throw new WritError("WR002", `git hash-object failed: ${captured({ ...result, stdout: "" })}`);
  const actual = new TextDecoder().decode(result.stdout).trim();
  if (actual !== object.oid) throw new Error(`git object round trip changed ${object.oid} to ${actual}`);
}

export function initFromDesk(shelf: Shelf, receipt: AdoptReceipt, target: string, runner: GitRunner): InitReceipt {
  const root = resolve(target);
  mkdirSync(root, { recursive: true });
  const initialized = invoke(runner, root, ["init", `--object-format=${receipt.sourceObjectFormat}`, "-b", "main"]);
  if (initialized.exitCode !== 0) throw new WritError("WR002", `git init failed: ${captured(initialized)}`);
  const opened = initLibrary(root, runner);
  if (!opened.ok) throw new WritError("WR002", opened.errors.map((error) => error.message).join("; "));
  const order = new Map(["blob", "tree", "commit", "tag"].map((kind, index) => [kind, index]));
  for (const object of [...receipt.objects].sort((left, right) => (order.get(left.type) ?? 9) - (order.get(right.type) ?? 9))) {
    writeGitObject(opened.library, shelf, object);
  }
  for (const ref of receipt.refs) {
    const updated = invoke(runner, root, ["update-ref", ref.name, ref.oid]);
    if (updated.exitCode !== 0) throw new WritError("WR002", `git update-ref failed: ${captured(updated)}`);
  }
  if (receipt.headSymbolicRef !== null) {
    const symbolic = invoke(runner, root, ["symbolic-ref", "HEAD", receipt.headSymbolicRef]);
    if (symbolic.exitCode !== 0) throw new WritError("WR002", `git symbolic-ref failed: ${captured(symbolic)}`);
  }
  if (receipt.headCommit !== null) {
    const restored = invoke(runner, root, ["reset", "--hard", receipt.headCommit]);
    if (restored.exitCode !== 0) throw new WritError("WR002", `git checkout failed: ${captured(restored)}`);
  }
  const result: InitReceipt = Object.freeze({
    schema: "writ/init@1",
    desk: receipt.ruleId,
    sourceHead: receipt.head,
    gitHead: receipt.headCommit,
    objectCount: receipt.objects.length,
    target: root,
  });
  appendRecord(shelf, result);
  return result;
}
