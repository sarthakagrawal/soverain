import {
  constants, closeSync, existsSync, fchmodSync, fsyncSync, fstatSync, lstatSync,
  mkdirSync, openSync, readFileSync, readdirSync, writeSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { join, posix } from "node:path";

const HEX_64 = /^[0-9a-f]{64}$/u;
const SAFE_ID = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u;
const MAX_RECEIPTS = 100_000;
const MAX_RECEIPT_BYTES = 16 * 1024 * 1024;

export interface AccessReceipt {
  readonly schemaVersion: "renown/certified-read@1";
  readonly repositoryDigest: string;
  readonly corpusDigest: string;
  readonly registryDigest: string;
  readonly scopeRevision: string;
  readonly policyRevision: string;
  readonly policyDigest: string;
  readonly groundingRevision: string;
  readonly writReceiptDigest: string;
  readonly head: string;
  readonly fragments: readonly {
    readonly path: string;
    readonly startByte: number;
    readonly endByte: number;
    readonly contentSha256: string;
  }[];
  readonly digest: string;
}

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function exact(value: Readonly<Record<string, unknown>>, keys: readonly string[]): boolean {
  const actual = Object.keys(value).sort(); const expected = [...keys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") return `{${Object.entries(value as Record<string, unknown>)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, child]) => `${JSON.stringify(key)}:${canonicalJson(child)}`).join(",")}}`;
  const encoded = JSON.stringify(value);
  if (encoded === undefined) throw new Error("ACCESS_RECEIPT_SCHEMA: undefined is not canonical");
  return encoded;
}

function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

function validPath(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 4096 && value.endsWith(".rn")
    && !/[\\\0\r\n]/u.test(value) && !posix.isAbsolute(value) && posix.normalize(value) === value
    && value.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

export function validateAccessReceipt(value: unknown): AccessReceipt {
  const receipt = object(value);
  const keys = [
    "schemaVersion", "repositoryDigest", "corpusDigest", "registryDigest", "scopeRevision", "policyRevision",
    "policyDigest", "groundingRevision", "writReceiptDigest", "head", "fragments", "digest",
  ] as const;
  if (receipt === null || !exact(receipt, keys) || receipt["schemaVersion"] !== "renown/certified-read@1"
    || typeof receipt["repositoryDigest"] !== "string" || !HEX_64.test(receipt["repositoryDigest"])
    || typeof receipt["corpusDigest"] !== "string" || !HEX_64.test(receipt["corpusDigest"])
    || typeof receipt["registryDigest"] !== "string" || !HEX_64.test(receipt["registryDigest"])
    || typeof receipt["scopeRevision"] !== "string" || !SAFE_ID.test(receipt["scopeRevision"])
    || typeof receipt["policyRevision"] !== "string" || !SAFE_ID.test(receipt["policyRevision"])
    || typeof receipt["policyDigest"] !== "string" || !HEX_64.test(receipt["policyDigest"])
    || typeof receipt["groundingRevision"] !== "string" || !SAFE_ID.test(receipt["groundingRevision"])
    || typeof receipt["writReceiptDigest"] !== "string" || !HEX_64.test(receipt["writReceiptDigest"])
    || typeof receipt["head"] !== "string" || !/^[0-9a-f]{40,64}$/u.test(receipt["head"])
    || !Array.isArray(receipt["fragments"]) || receipt["fragments"].length > 100_000
    || typeof receipt["digest"] !== "string" || !HEX_64.test(receipt["digest"])) {
    throw new Error("ACCESS_RECEIPT_SCHEMA: invalid receipt envelope");
  }
  for (const candidate of receipt["fragments"]) {
    const fragment = object(candidate);
    if (fragment === null || !exact(fragment, ["path", "startByte", "endByte", "contentSha256"])
      || !validPath(fragment["path"]) || !Number.isSafeInteger(fragment["startByte"])
      || !Number.isSafeInteger(fragment["endByte"]) || (fragment["startByte"] as number) < 0
      || (fragment["endByte"] as number) <= (fragment["startByte"] as number)
      || typeof fragment["contentSha256"] !== "string" || !HEX_64.test(fragment["contentSha256"])) {
      throw new Error("ACCESS_RECEIPT_SCHEMA: invalid fragment descriptor");
    }
  }
  const body = Object.fromEntries(keys.filter((key) => key !== "digest").map((key) => [key, receipt[key]]));
  if (sha256(canonicalJson(body)) !== receipt["digest"]) throw new Error("ACCESS_RECEIPT_DIGEST: receipt digest mismatch");
  return Object.freeze({ ...(value as AccessReceipt), fragments: Object.freeze([...(value as AccessReceipt).fragments]) });
}

export class AccessReceiptStore {
  readonly #root: string;

  constructor(root: string) {
    this.#root = root;
    mkdirSync(root, { recursive: true, mode: 0o700 });
    const info = lstatSync(root);
    if (!info.isDirectory() || info.isSymbolicLink() || (info.mode & 0o077) !== 0
      || (typeof process.getuid === "function" && info.uid !== process.getuid())) {
      throw new Error("ACCESS_RECEIPT_STORAGE: root must be owner-only, owned, and non-symlink");
    }
  }

  #path(digest: string): string {
    if (!HEX_64.test(digest)) throw new Error("ACCESS_RECEIPT_SCHEMA: invalid digest");
    return join(this.#root, `${digest}.json`);
  }

  put(value: unknown): AccessReceipt {
    const receipt = validateAccessReceipt(value);
    const bytes = Buffer.from(`${canonicalJson(receipt)}\n`, "utf8");
    if (bytes.length > MAX_RECEIPT_BYTES) throw new Error("ACCESS_RECEIPT_STORAGE: receipt exceeds byte bound");
    const path = this.#path(receipt.digest);
    if (existsSync(path)) {
      const current = this.get(receipt.digest);
      if (canonicalJson(current) !== canonicalJson(receipt)) throw new Error("ACCESS_RECEIPT_STORAGE: digest collision");
      return current;
    }
    const fd = openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    try {
      fchmodSync(fd, 0o600);
      const info = fstatSync(fd);
      if (!info.isFile() || (typeof process.getuid === "function" && info.uid !== process.getuid())) {
        throw new Error("ACCESS_RECEIPT_STORAGE: receipt path is not an owned regular file");
      }
      let offset = 0;
      while (offset < bytes.length) {
        const written = writeSync(fd, bytes, offset, bytes.length - offset);
        if (written <= 0) throw new Error("ACCESS_RECEIPT_STORAGE: write made no progress");
        offset += written;
      }
      fsyncSync(fd);
    } finally { closeSync(fd); }
    const directory = openSync(this.#root, constants.O_RDONLY | constants.O_DIRECTORY);
    try { fsyncSync(directory); } finally { closeSync(directory); }
    return receipt;
  }

  get(digest: string): AccessReceipt {
    const path = this.#path(digest);
    const info = lstatSync(path);
    if (!info.isFile() || info.isSymbolicLink() || (info.mode & 0o077) !== 0 || info.size > MAX_RECEIPT_BYTES
      || (typeof process.getuid === "function" && info.uid !== process.getuid())) {
      throw new Error("ACCESS_RECEIPT_STORAGE: receipt file is unsafe");
    }
    let parsed: unknown;
    try { parsed = JSON.parse(readFileSync(path, "utf8")) as unknown; }
    catch { throw new Error("ACCESS_RECEIPT_STORAGE: receipt file is malformed"); }
    const receipt = validateAccessReceipt(parsed);
    if (receipt.digest !== digest) throw new Error("ACCESS_RECEIPT_STORAGE: receipt filename does not match digest");
    return receipt;
  }

  list(): readonly AccessReceipt[] {
    const names = readdirSync(this.#root).sort();
    if (names.length > MAX_RECEIPTS || names.some((name) => !/^[0-9a-f]{64}\.json$/u.test(name))) {
      throw new Error("ACCESS_RECEIPT_STORAGE: receipt inventory is invalid or too large");
    }
    return Object.freeze(names.map((name) => this.get(name.slice(0, 64))));
  }

  assertPresent(digests: Iterable<string>): void {
    for (const digest of new Set(digests)) this.get(digest);
  }
}
