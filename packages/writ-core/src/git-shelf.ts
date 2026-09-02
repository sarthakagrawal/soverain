import {
  contentIdOf,
  decodeVersionCanonical,
  encodeVersionCanonical,
  versionIdOf,
  was as versionWas,
  type ContentId,
  type DeskId,
  type RuleId,
  type Version,
  type VersionId,
} from "@soverain/version-core";
import { WritError, captured, invoke, invokeBytes, type Library } from "./git.js";
import type { Shelf } from "./shelf.js";

const OBJECT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const DIGEST = /^[0-9a-f]{64}$/;

function assertDigest(value: string, label: string): void {
  if (!DIGEST.test(value)) throw new TypeError(`${label} must be a 64-character lowercase hexadecimal digest`);
}

function reference(kind: "bytes" | "versions" | "heads", id: string): string {
  assertDigest(id, `${kind} id`);
  return `refs/writ/${kind}/${id.slice(0, 2)}/${id.slice(2)}`;
}

function utf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

export class GitShelf implements Shelf {
  readonly library: Library;
  #zeroObjectIdValue: string | undefined;

  constructor(library: Library) {
    this.library = library;
  }

  #resolve(ref: string): string | null {
    const result = invoke(this.library.runner, this.library.root, ["rev-parse", "--verify", "--quiet", ref]);
    if (result.exitCode !== 0 || result.stdout.trim() === "") return null;
    const objectId = result.stdout.trim();
    if (!OBJECT_ID.test(objectId)) throw new WritError("WR002", `git returned an invalid object id for ${ref}`);
    return objectId;
  }

  #readObject(objectId: string): Uint8Array {
    const result = invokeBytes(this.library.runner, this.library.root, ["cat-file", "blob", objectId]);
    if (result.exitCode !== 0) throw new WritError("WR002", `git cat-file failed: ${captured({ ...result, stdout: "" })}`);
    return result.stdout;
  }

  #writeObject(bytes: Uint8Array): string {
    const result = invokeBytes(this.library.runner, this.library.root, ["hash-object", "-w", "--stdin"], bytes);
    if (result.exitCode !== 0) throw new WritError("WR002", `git hash-object failed: ${captured({ ...result, stdout: "" })}`);
    const objectId = utf8(result.stdout).trim();
    if (!OBJECT_ID.test(objectId)) throw new WritError("WR002", "git hash-object returned an invalid object id");
    return objectId;
  }

  #zeroObjectId(): string {
    if (this.#zeroObjectIdValue !== undefined) return this.#zeroObjectIdValue;
    const format = invoke(this.library.runner, this.library.root, ["rev-parse", "--show-object-format"]);
    if (format.exitCode !== 0) throw new WritError("WR002", `git object format read failed: ${captured(format)}`);
    const value = "0".repeat(format.stdout.trim() === "sha256" ? 64 : 40);
    this.#zeroObjectIdValue = value;
    return value;
  }

  #putRef(ref: string, objectId: string): void {
    const present = this.#resolve(ref);
    if (present === objectId) return;
    if (present !== null) throw new Error(`content-address collision at ${ref}`);
    const result = invoke(this.library.runner, this.library.root, ["update-ref", ref, objectId, this.#zeroObjectId()]);
    if (result.exitCode === 0) return;
    const winner = this.#resolve(ref);
    if (winner === objectId) return;
    if (winner !== null) throw new Error(`content-address collision at ${ref}`);
    throw new WritError("WR002", `git update-ref failed: ${captured(result)}`);
  }

  putBytes(bytes: Uint8Array): ContentId {
    const id = contentIdOf(bytes);
    const ref = reference("bytes", id);
    const present = this.#resolve(ref);
    if (present !== null) {
      if (contentIdOf(this.#readObject(present)) !== id) throw new Error(`content-address collision at ${ref}`);
      return id;
    }
    this.#putRef(ref, this.#writeObject(bytes));
    return id;
  }

  getBytes(id: ContentId): Uint8Array | null {
    const objectId = this.#resolve(reference("bytes", id));
    if (objectId === null) return null;
    const bytes = this.#readObject(objectId);
    if (contentIdOf(bytes) !== id) throw new Error(`content object ${id} does not match its identity`);
    return bytes;
  }

  putVersion(version: Version): VersionId {
    if (version[0] !== null && this.getVersion(version[0]) === null) throw new Error(`unresolved antecedent ${version[0]}`);
    for (const member of version[2]) {
      if (this.getVersion(member) === null) throw new Error(`unresolved member ${member}`);
    }
    if (this.getBytes(version[1] as ContentId) === null) throw new Error(`unresolved version value ${version[1]}`);
    const id = versionIdOf(version);
    const bytes = encodeVersionCanonical(version);
    const ref = reference("versions", id);
    const present = this.#resolve(ref);
    if (present !== null) {
      if (versionIdOf(decodeVersionCanonical(this.#readObject(present))) !== id) throw new Error(`content-address collision at ${ref}`);
      return id;
    }
    this.#putRef(ref, this.#writeObject(bytes));
    return id;
  }

  getVersion(id: VersionId): Version | null {
    const objectId = this.#resolve(reference("versions", id));
    if (objectId === null) return null;
    const value = decodeVersionCanonical(this.#readObject(objectId));
    if (versionIdOf(value) !== id) throw new Error(`version object ${id} does not match its identity`);
    return value;
  }

  head(desk: RuleId): DeskId | null {
    const objectId = this.#resolve(reference("heads", desk));
    if (objectId === null) return null;
    const value = decodeVersionCanonical(this.#readObject(objectId));
    const id = versionIdOf(value) as DeskId;
    if (value[1] !== desk) throw new Error(`head ${id} does not belong to desk ${desk}`);
    return id;
  }

  advance(desk: RuleId, from: DeskId | null, to: DeskId): boolean {
    const target = this.getVersion(to);
    if (target === null) throw new Error(`unresolved desk version ${to}`);
    if (target[1] !== desk) throw new Error(`version ${to} does not belong to desk ${desk}`);
    if (target[0] !== from) throw new Error(`version ${to} does not continue the expected desk antecedent`);
    if (this.head(desk) !== from) return false;

    const targetObject = this.#resolve(reference("versions", to));
    if (targetObject === null) throw new Error(`unresolved desk version ${to}`);
    const expectedObject = from === null ? this.#zeroObjectId() : this.#resolve(reference("versions", from));
    if (expectedObject === null) return false;
    const updated = invoke(this.library.runner, this.library.root, [
      "update-ref",
      reference("heads", desk),
      targetObject,
      expectedObject,
    ]);
    if (updated.exitCode === 0) return true;
    if (this.head(desk) !== from) return false;
    throw new WritError("WR002", `git head CAS failed: ${captured(updated)}`);
  }

  was(id: VersionId, limit?: number): readonly VersionId[] {
    return versionWas(this, id, limit);
  }
}
