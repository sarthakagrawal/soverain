/**
 * The IR golden-vector loader and its reproduction check.
 *
 * Contract: specs/contracts/m1-interfaces.rn §5.1 (`golden-definitions.json`
 * schema and the five pinned inputs), §5.3 (the `IR_GOLDEN_DEFINITIONS` /
 * `IR_DECIMALS` fixture exports this task adds).
 * Normative: specs/normative/definition-protocol-1.0.md §4 — the canonical
 * encoding and its digest are the cross-language contract, so `canonical` and
 * `sha256` were computed once (self-checked through encode∘decode) and the
 * fixture is now frozen; the M12 Rust broker must reproduce it byte-for-byte.
 *
 * IO: reading the fixture with `node:fs` is sanctioned here — conformance is a
 * test workspace, not a pure library. The workspace declares no dependencies,
 * so `@soverain/soverain-ir` is reached through its package index by relative
 * path (never past it, §0) and renown-core through `src/types.ts`, whose index
 * does not exist yet.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { decodeDefinition, encodeCanonical } from "../../packages/soverain-ir/src/index.ts";
import { IR_GOLDEN_DEFINITIONS } from "../fixtures.ts";

/** The one golden-file schema this suite speaks (§5.1). */
export const GOLDEN_SCHEMA_VERSION = "soverain/ir-golden@1";

/** The five pinned vector inputs, in the order the frozen file carries them. */
export const PINNED_VECTOR_NAMES: readonly string[] = [
  "scope-min",
  "desk-rule",
  "spectacle-guided",
  "process-min",
  "effects-imports",
];

/** Every pinned definition carries this provenance (§5.1). */
const PINNED_PROVENANCE = {
  author: "conformance",
  tool: "golden-vectors",
  source: null,
  createdAt: "2026-07-27T00:00:00Z",
} as const;

const PINNED_NAMESPACE = "soverain.dev";
const PINNED_COMPILER_VERSION = "m1";
const SHA256_PATTERN = /^[0-9a-f]{64}$/;

export interface GoldenVector {
  readonly name: string;
  /**
   * Present only while a vector is unresolved; the frozen file carries none.
   * Kept on the loaded shape so the dedicated test reports it as a failed
   * assertion rather than as a loader throw.
   */
  readonly _note?: string;
  /** The definition record as a JSON value (`in.values` as an array, §3.3 r6). */
  readonly definition: Readonly<Record<string, unknown>>;
  /** Exact `encodeCanonical` output. */
  readonly canonical: string;
  /** `sha256(utf8(canonical))`, 64 lowercase hex chars. */
  readonly sha256: string;
}

export interface GoldenFile {
  readonly schemaVersion: string;
  readonly vectors: readonly GoldenVector[];
}

/** The fixture is committed data, so a shape violation is a broken repo, not hostile input. */
export class GoldenFixtureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GoldenFixtureError";
  }
}

function fail(message: string): never {
  throw new GoldenFixtureError(message);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Structural equality over JSON values; array order is significant (§3.3 r5). */
function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, i) => jsonEqual(item, b[i]));
  }
  if (!isPlainObject(a) || !isPlainObject(b)) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every(
    (key) => Object.prototype.hasOwnProperty.call(b, key) && jsonEqual(a[key], b[key]),
  );
}

function readVector(raw: unknown, index: number): GoldenVector {
  const at = `vectors[${index}]`;
  if (!isPlainObject(raw)) fail(`${at} is not an object`);

  for (const key of Object.keys(raw)) {
    if (!["name", "_note", "definition", "canonical", "sha256"].includes(key)) {
      fail(`${at} carries unknown field ${JSON.stringify(key)}`);
    }
  }

  const { name, definition, canonical, sha256 } = raw;
  if (typeof name !== "string") fail(`${at}.name is not a string`);
  if (!isPlainObject(definition)) fail(`${name}.definition is not an object`);
  if (typeof canonical !== "string" || canonical.length === 0) {
    fail(`${name}.canonical is not a filled string`);
  }
  if (typeof sha256 !== "string" || !SHA256_PATTERN.test(sha256)) {
    fail(`${name}.sha256 is not 64 lowercase hex chars`);
  }

  if (definition.namespace !== PINNED_NAMESPACE) {
    fail(`${name}.definition.namespace is not ${JSON.stringify(PINNED_NAMESPACE)}`);
  }
  if (definition.compilerVersion !== PINNED_COMPILER_VERSION) {
    fail(`${name}.definition.compilerVersion is not ${JSON.stringify(PINNED_COMPILER_VERSION)}`);
  }
  if (!jsonEqual(definition.provenance, PINNED_PROVENANCE)) {
    fail(`${name}.definition.provenance is not the pinned §5.1 record`);
  }

  const vector: GoldenVector = { name, definition, canonical, sha256 };
  return typeof raw._note === "string" ? { ...vector, _note: raw._note } : vector;
}

/**
 * Parses and shape-checks `conformance/fixtures/ir/golden-definitions.json`.
 * Throws `GoldenFixtureError` when the frozen file no longer matches §5.1.
 */
export function loadGoldenFile(): GoldenFile {
  const path = fileURLToPath(IR_GOLDEN_DEFINITIONS);
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isPlainObject(parsed)) fail("golden-definitions.json is not an object");
  if (parsed.schemaVersion !== GOLDEN_SCHEMA_VERSION) {
    fail(`unsupported golden schemaVersion ${JSON.stringify(parsed.schemaVersion)}`);
  }
  if (!Array.isArray(parsed.vectors)) fail("golden-definitions.json has no vectors array");

  const vectors = parsed.vectors.map(readVector);
  const names = vectors.map((vector) => vector.name);
  if (names.length !== PINNED_VECTOR_NAMES.length ||
      names.some((name, i) => name !== PINNED_VECTOR_NAMES[i])) {
    fail(`vector names ${JSON.stringify(names)} are not the five pinned inputs, in order`);
  }

  return { schemaVersion: parsed.schemaVersion, vectors };
}

/**
 * Names of the vectors that no longer reproduce under `@soverain/soverain-ir`:
 * whose `canonical` fails the validating decode, is not its own re-encoding,
 * disagrees with the recorded `definition`, or whose `sha256` is not the digest
 * of `canonical`. `[]` means the frozen file is green.
 */
export function verifyGoldenFile(file: GoldenFile): readonly string[] {
  return file.vectors.filter((vector) => !reproduces(vector)).map((vector) => vector.name);
}

function reproduces(vector: GoldenVector): boolean {
  const digest = createHash("sha256").update(vector.canonical, "utf8").digest("hex");
  if (digest !== vector.sha256) return false;

  const outcome = decodeDefinition(vector.canonical);
  if (!outcome.ok) return false;
  if (encodeCanonical(outcome.definition) !== vector.canonical) return false;

  return jsonEqual(JSON.parse(vector.canonical), vector.definition);
}
