/**
 * Named fixture index for the M3 stream of @soverain/conformance.
 *
 * Contract: specs/contracts/m3-interfaces.md §5.3 — the M3 stream owns this
 * file; `conformance/fixtures.ts` is not edited in Wave B (architecture.md §4
 * addendum 6). Created by the landlock-subset task, extended only by later
 * M3-stream tasks.
 *
 * Every entry is a `new URL(..., import.meta.url)` like fixtures.ts, so a suite
 * addresses a fixture by name instead of guessing a relative path across
 * worktrees. The files themselves are pre-committed inputs (§5.1, [ADR-0006]).
 */

/** §5.1 `harkness/workspace-skeleton@1`: directories, files, one symlink. */
export const HARKNESS_WORKSPACE_SKELETON = new URL(
  "./fixtures/harkness/workspace-skeleton.json",
  import.meta.url,
);

/** §5.1: named template descriptors plus their representability `expect` blocks. */
export const HARKNESS_TEMPLATES = new URL("./fixtures/harkness/templates.json", import.meta.url);

/** §5.1: the §1.3.3 order and the fail-closed decision rows. */
export const HARKNESS_DECISION_TABLE = new URL(
  "./fixtures/harkness/decision-table.json",
  import.meta.url,
);
