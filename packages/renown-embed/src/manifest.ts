/**
 * `@soverain/renown-embed` — `src/manifest.ts`: the `renown-embed/1` manifest
 * schema + ω (bag weights), and the pinned reference embedder.
 *
 * Contract: specs/contracts/r2-interfaces.md §4.1 (FROZEN manifest schema;
 * arktype with unknown-field rejection; `atom_text`/`meta_trees`/`fusion`
 * admit only their pinned v1 values — RE001; `validateManifestAgainstEnvironment`
 * requires every non-`default` weights key to be a declared dimension and
 * licenses `"value"` mode only on `probability`/`ratio` scales; ω pinned:
 * `presence` → weight 1 regardless of modifier with repeats counted (I12);
 * `value` → scalar numeric value with percent ÷ 100 declared, bare = 1,
 * interval/set per the declared `exclude`/`midpoint` policy; the reference
 * embedder pinned byte-exactly — STX/ETX-framed UTF-8, FNV-1a-32 signed
 * hashing trick, L2-normalized float64), §5 (RE001 error vocabulary), §7.1
 * (determinism). r1-interfaces §2.5 (`full_pairs` rows, the shape
 * `bagWeights` consumes), §1.1 (`adapters` declarations, registry grammar).
 *
 * Errors: hostile input (a malformed or unlicensed manifest) returns a
 * discriminated `ManifestOutcome` carrying `REIssue`s (m1 §0 style); this
 * module never throws for manifest content. `RenownEmbedError` is this
 * package's one error class, reserved for programmer misuse / internal
 * invariant violations raised by sibling modules (§4.2 cache, §4.3 similar).
 */
import { type } from "arktype";
import type { RagName } from "@soverain/renown-core";
import type { DimensionDeclaration, RegistryEnvironment } from "@soverain/renown-index";

// ─── §5 error vocabulary ──────────────────────────────────────────────────────

/** §5. The full code set for `@soverain/renown-embed` — no other code is ever raised. */
export type RECode = "RE001" | "RE002" | "RE003" | "RE004" | "RE005" | "RE006";

/** §5. A recorded (not thrown) problem: `path` locates it, `message` is free-form. */
export interface REIssue {
  readonly code: RECode;
  readonly path: string;
  readonly message: string;
}

/** The package's only error class (m1 §0 style): stable `code`, free-form `message`. */
export class RenownEmbedError extends Error {
  readonly code: RECode;

  constructor(code: RECode, message: string, options?: { readonly cause?: unknown }) {
    super(message, options === undefined ? undefined : { cause: options.cause });
    this.name = "RenownEmbedError";
    this.code = code;
  }
}

function issue(path: string, message: string): REIssue {
  return { code: "RE001", path, message };
}

// ─── §4.1 the `renown-embed/1` manifest shape ─────────────────────────────────

export type WeightMode = "presence" | "value";

export interface EmbedModel {
  readonly id: string;
  readonly version: string;
  readonly dim: number;
}

export interface EmbedManifest {
  readonly adapter: "renown-embed/1";
  readonly name: string;
  readonly model: EmbedModel;
  readonly atom_text: "verbatim";
  readonly weights: { readonly default: WeightMode } & Readonly<Record<string, WeightMode>>;
  readonly intervals: "exclude" | "midpoint";
  readonly sets: "exclude" | "midpoint";
  readonly meta_trees: "ignore";
  readonly fusion: "rrf";
}

export type ManifestOutcome =
  | { readonly ok: true; readonly manifest: EmbedManifest }
  | { readonly ok: false; readonly errors: readonly REIssue[] };

/**
 * r1-interfaces §2.5: one row of `full_pairs` — a sequence's full inherited
 * multiset (repeats preserved as distinct rows, distinct `provenance_occ`).
 * `bagWeights` consumes this shape verbatim.
 */
export interface InheritedPairRow {
  readonly seq_id: string;
  readonly name: string;
  readonly modifier_kind: "scalar" | "interval" | "set" | null;
  readonly lo: string | null;
  readonly hi: string | null;
  readonly lo_open: 0 | 1 | null;
  readonly hi_open: 0 | 1 | null;
  readonly set_json: string | null;
  readonly provenance_occ: string;
}

export interface WeightedAtom {
  readonly atom: string;
  readonly weight: number;
}

function errorPath(segments: readonly PropertyKey[]): string {
  return segments.map((segment) => (typeof segment === "symbol" ? segment.toString() : segment)).join(".");
}

const modelSchema = type({
  "+": "reject",
  id: "string",
  version: "string",
  dim: "number",
});

const weightsSchema = type({
  default: "'presence'|'value'",
  "[string]": "'presence'|'value'",
});

const manifestSchema = type({
  "+": "reject",
  adapter: "'renown-embed/1'",
  name: "string",
  model: modelSchema,
  atom_text: "'verbatim'",
  weights: weightsSchema,
  intervals: "'exclude'|'midpoint'",
  sets: "'exclude'|'midpoint'",
  meta_trees: "'ignore'",
  fusion: "'rrf'",
});

/** §4.1: arktype-validated; unknown fields reject; v1-only pinned string values. */
export function parseManifest(text: string): ManifestOutcome {
  let json: unknown;
  try {
    json = JSON.parse(text) as unknown;
  } catch (thrown) {
    return { ok: false, errors: [issue("", `manifest is not JSON: ${(thrown as Error).message}`)] };
  }

  const validated = manifestSchema(json);
  if (validated instanceof type.errors) {
    return {
      ok: false,
      errors: validated.map((error) =>
        issue(errorPath(error.path), `invalid renown-embed/1 manifest: ${error.message}`),
      ),
    };
  }

  return {
    ok: true,
    manifest: {
      adapter: validated.adapter,
      name: validated.name,
      model: validated.model,
      atom_text: validated.atom_text,
      weights: validated.weights as EmbedManifest["weights"],
      intervals: validated.intervals,
      sets: validated.sets,
      meta_trees: validated.meta_trees,
      fusion: validated.fusion,
    },
  };
}

/**
 * §4.1: every non-`default` weights key must be a declared dimension, and
 * `"value"` mode is licensed only on `probability`/`ratio` scales (§5.2's
 * licensing table — "a year is not an attention weight").
 */
export function validateManifestAgainstEnvironment(
  m: EmbedManifest,
  env: RegistryEnvironment,
): ManifestOutcome {
  const errors: REIssue[] = [];
  for (const [key, mode] of Object.entries(m.weights)) {
    if (key === "default") continue;
    const dimension = env.dimensions.get(key);
    if (dimension === undefined) {
      errors.push(issue(`weights.${key}`, `\`${key}\` is not a declared dimension`));
      continue;
    }
    if (mode === "value" && dimension.scale !== "probability" && dimension.scale !== "ratio") {
      errors.push(
        issue(`weights.${key}`, `"value" mode is not licensed on scale \`${dimension.scale}\``),
      );
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, manifest: m };
}

// ─── ω — bag weights (§4.1, §8.2–§8.3 verbatim) ───────────────────────────────

function weightModeFor(
  name: string,
  m: EmbedManifest,
  env: RegistryEnvironment,
): { readonly mode: WeightMode; readonly dimension: DimensionDeclaration | null } {
  const tag = env.tags.get(name as RagName);
  if (tag === undefined) return { mode: m.weights.default, dimension: null };
  const dimension = env.dimensions.get(tag.dimension) ?? null;
  const mode = m.weights[tag.dimension] ?? m.weights.default;
  return { mode, dimension };
}

function encodedValue(raw: number, dimension: DimensionDeclaration | null): number {
  return dimension?.encoding === "percent" ? raw / 100 : raw;
}

/**
 * ω, pinned: for each `full_pairs` row of a sequence's full inherited
 * multiset — repeats count (I12): mode `presence` → weight 1 regardless of
 * modifier; mode `value` → scalar = its numeric value (percent-encoded
 * probability ÷ 100), bare = 1, interval/set = per the `intervals`/`sets`
 * policy (`exclude` → skipped; `midpoint` → interval midpoint / arithmetic
 * mean of set members).
 */
export function bagWeights(
  pairs: readonly InheritedPairRow[],
  m: EmbedManifest,
  env: RegistryEnvironment,
): readonly WeightedAtom[] {
  const out: WeightedAtom[] = [];
  for (const row of pairs) {
    const { mode, dimension } = weightModeFor(row.name, m, env);

    if (mode === "presence") {
      out.push({ atom: row.name, weight: 1 });
      continue;
    }

    if (row.modifier_kind === null) {
      out.push({ atom: row.name, weight: 1 });
      continue;
    }

    if (row.modifier_kind === "scalar") {
      out.push({ atom: row.name, weight: encodedValue(Number(row.lo), dimension) });
      continue;
    }

    if (row.modifier_kind === "interval") {
      if (m.intervals === "exclude") continue;
      const midpoint = (Number(row.lo) + Number(row.hi)) / 2;
      out.push({ atom: row.name, weight: encodedValue(midpoint, dimension) });
      continue;
    }

    // set
    if (m.sets === "exclude") continue;
    const members = JSON.parse(row.set_json ?? "[]") as readonly string[];
    const mean = members.reduce((sum, member) => sum + Number(member), 0) / members.length;
    out.push({ atom: row.name, weight: encodedValue(mean, dimension) });
  }
  return out;
}

// ─── the reference embedder (§4.1, pinned byte-exactly — the C4 pin) ─────────

/** §4.1: the R2 reference adapter's model id — the only v1 provider. */
export const CHAR_NGRAM_MODEL_ID: "soverain-char-ngram" = "soverain-char-ngram";

const FNV_OFFSET_32 = 2166136261;
const FNV_PRIME_32 = 16777619;
const STX = "";
const ETX = "";

/**
 * §4.1: `fnv1a32` over one 3-byte window — offset `2166136261`, prime
 * `16777619`, unsigned 32-bit, the standard byte loop (`Math.imul` + `>>> 0`).
 */
function fnv1a32Window(bytes: Uint8Array, start: number): number {
  let hash = FNV_OFFSET_32;
  for (let i = 0; i < 3; i += 1) {
    hash ^= bytes[start + i]!;
    hash = Math.imul(hash, FNV_PRIME_32);
  }
  return hash >>> 0;
}

/**
 * §4.1: THE pin. `bytes` = UTF-8 of STX + `text` + ETX; every contiguous
 * 3-byte window hashes to a bucket (`h % dim`) and a sign (`+1` when the top
 * bit of `h` is clear, else `-1`, the signed hashing trick); L2-normalize in
 * float64. A non-empty `text` always yields ≥ 1 trigram, so the norm is
 * nonzero. No network, no randomness; byte-identical on every platform.
 */
export function charNgramVector(text: string, dim: number): Float64Array {
  const bytes = new TextEncoder().encode(`${STX}${text}${ETX}`);
  const vec = new Float64Array(dim);
  for (let i = 0; i + 3 <= bytes.length; i += 1) {
    const hash = fnv1a32Window(bytes, i);
    const bucket = hash % dim;
    const sign = (hash & 0x80000000) === 0 ? 1 : -1;
    vec[bucket] = vec[bucket]! + sign;
  }
  let sumSquares = 0;
  for (let i = 0; i < dim; i += 1) sumSquares += vec[i]! * vec[i]!;
  const norm = Math.sqrt(sumSquares);
  if (norm !== 0) for (let i = 0; i < dim; i += 1) vec[i] = (vec[i] as number) / norm;
  return vec;
}

/** §4.1: cosine similarity of two vectors; `0` when either has zero magnitude. */
export function cosine(a: Float64Array, b: Float64Array): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i]! * b[i]!;
    normA += a[i]! * a[i]!;
    normB += b[i]! * b[i]!;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

/** §4.1: the provider seam for future real models — R2 ships only char-n-gram. */
export interface EmbeddingProvider {
  readonly modelId: string;
  embed(texts: readonly string[]): Promise<readonly Float64Array[]>;
}

/** §4.1: the built-in char-n-gram provider for `"soverain-char-ngram"`; `null` otherwise (RE003 at the call site). */
export function providerFor(manifest: EmbedManifest): EmbeddingProvider | null {
  if (manifest.model.id !== CHAR_NGRAM_MODEL_ID) return null;
  const dim = manifest.model.dim;
  return {
    modelId: CHAR_NGRAM_MODEL_ID,
    embed: (texts: readonly string[]) => Promise.resolve(texts.map((text) => charNgramVector(text, dim))),
  };
}
