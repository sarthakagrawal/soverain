/**
 * Named fixture index for the R1 stream of @soverain/conformance.
 *
 * Contract: specs/contracts/r1-interfaces.md §5.3 — created by the registry
 * task with the §5.1 registry fixture exports; extended once by the export
 * task with dataset-era exports it needs (§0.5 single-writer: streams B and C
 * use local `new URL(...)` constants instead of sharing this file).
 *
 * Every entry is a `new URL(..., import.meta.url)` like fixtures.ts and
 * fixtures-m2.ts, so a suite addresses a fixture by name instead of guessing a
 * relative path across worktrees. The files themselves are pre-committed
 * inputs (§5.1, `[ADR-0007]`).
 */

/** §5.1: an @2 corpus layer exercising all four new kinds plus `pool: "max"`/`"sum"`. */
export const REGISTRY_V2 = new URL("./fixtures/renown/registry-v2.json", import.meta.url);

/** §5.1: an @1 user layer for the @1×@2 layer-mix conjunctive-merge vectors. */
export const REGISTRY_V2_USER_LAYER = new URL(
  "./fixtures/renown/registry-v2-user-layer.json",
  import.meta.url,
);

/**
 * §5.1: an entity `card` mismatch plus a pool-policy/dimension `reduction`
 * mismatch against `REGISTRY_V2` — both are RX006 vectors.
 */
export const REGISTRY_V2_CONFLICT = new URL(
  "./fixtures/renown/registry-v2-conflict.json",
  import.meta.url,
);

/** §5.1: the root of the code-profile fixture corpus (ts/, py/, real-world/). */
export const PROFILES_CORPUS_DIR = new URL("./fixtures/renown-profiles/", import.meta.url);

/** §5.1: `{ seeds, ciCases, deepCases }` for the grammar-fuzz suite (§5.2.1). */
export const FUZZ_SEEDS = new URL("./fixtures/renown/fuzz-seeds.json", import.meta.url);
