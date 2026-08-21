/**
 * Named fixture index for the M2 stream of @soverain/conformance.
 *
 * Contract: specs/contracts/m2-interfaces.rn §5.3 — the M2 stream owns this
 * file; `conformance/fixtures.ts` is not edited in Wave B (architecture.rn §4
 * addendum 6). Created by the registry task, extended only by later M2-stream
 * tasks (`QUERY_EXPECTED` lands with the selectors suite, once frozen).
 *
 * Every entry is a `new URL(..., import.meta.url)` like fixtures.ts, so a suite
 * addresses a fixture by name instead of guessing a relative path across
 * worktrees. The files themselves are pre-committed inputs (§5.1, [ADR-0006]).
 */

/** §5.1: the query corpus root — the directory the indexer walks. */
export const QUERY_CORPUS_DIR = new URL("./fixtures/renown/query-corpus/", import.meta.url);

/** renown-spec-1.0 §6.7's worked example verbatim (S1–S4). */
export const QUERY_WORKED_EXAMPLE = new URL(
  "./fixtures/renown/query-corpus/worked-example.rn",
  import.meta.url,
);

/** §6.5 exact/overlap vectors: `wink5`, `wink[4,6]`, `wink{4,5}`, `wink(0,1)`, … */
export const QUERY_MODIFIERS = new URL(
  "./fixtures/renown/query-corpus/modifiers.rn",
  import.meta.url,
);

/** `^judgment[2]` against a `[0,1]` declaration → RN006, document `failed`. */
export const QUERY_VIOLATIONS = new URL(
  "./fixtures/renown/query-corpus/violations.rn",
  import.meta.url,
);

/** The corpus registry layer read from `<corpusRoot>/renown-registry.json`. */
export const QUERY_CORPUS_REGISTRY = new URL(
  "./fixtures/renown/query-corpus/renown-registry.json",
  import.meta.url,
);

/** The user layer narrowing `salience` to `[0,50]` — the conjunctive-merge vector. */
export const REGISTRY_USER_LAYER = new URL(
  "./fixtures/renown/registry-user-layer.json",
  import.meta.url,
);

/** Re-declares `confidence` with scale `ordinal` → invalid environment (RX006). */
export const REGISTRY_CONFLICT = new URL(
  "./fixtures/renown/registry-conflict.json",
  import.meta.url,
);

/**
 * §5.2's frozen golden vectors: the full §6.4–§6.7 result records — ids
 * included — computed once by `renown-index/selectors.ts`, self-checked against
 * the worked example, the overlap vectors and G4, and frozen `[ADR-0006]`.
 * Unlike every entry above this is an *output* the suite reproduces, not an
 * input it reads.
 */
export const QUERY_EXPECTED = new URL("./fixtures/renown/query-expected.json", import.meta.url);
