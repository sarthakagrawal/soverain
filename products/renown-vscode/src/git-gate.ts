/**
 * `src/git-gate.ts` — "No repository, no Renown."
 *
 * Scope, decided empirically rather than assumed (design_questions/
 * 20260818_rn-authoring-sugar-and-resolution-panel.md, "Decided"; step 5 of
 * the v2 build): the gate guards ONLY the new authoring WRITE path --
 * `coinRag`, `mintDefinitionVersion`, and the resolution panel's save --
 * never `activate()` and never the pre-existing read-only surfaces (card
 * view, audit, completion, hover). Two corpus-staging conventions coexist
 * in this repo's own suites and both were checked, not assumed:
 *
 *   - `conformance/renown-e2e/harness.ts`'s `stageCorpus()` DOES `git init`
 *     the staged `mkdtemp` corpus and commits it twice (stage-1, stage-2).
 *   - `conformance/renown-e2e/vscode-doc-claims.ts`'s own fixture corpora
 *     (`mkdtempSync(join(tmpdir(), "vsc-doc-claim-corpus-"))` etc.) do NOT
 *     `git init` -- and MANIFEST_CLAIMS/CARD_CLAIMS/AUDIT_CLAIMS/
 *     SETTINGS_CLAIMS all exercise a real `activate()` against them.
 *
 * A gate on `activate()` would pass the first suite and break the second.
 * A gate scoped to the write path passes both: the first suite never calls
 * a write path in a way this ADR changes, and if it did, the corpus is
 * already a repository so the gate is a pure pass-through -- "inert" in
 * the literal sense of changing no result. The second suite never reaches
 * the gate at all, because it never coins or mints.
 */
import { spawnSync } from "node:child_process";

export interface GitGateResult {
  readonly insideRepo: boolean;
  /** Present (and actionable) iff `insideRepo` is `false`. */
  readonly message: string | null;
}

/** One `git rev-parse --is-inside-work-tree`, scoped to `corpusRoot`. Never throws. */
export function checkGitGate(corpusRoot: string): GitGateResult {
  let result: { readonly status: number | null; readonly stdout: string };
  try {
    const spawned = spawnSync("git", ["-C", corpusRoot, "rev-parse", "--is-inside-work-tree"], { encoding: "utf8" });
    result = { status: spawned.status, stdout: spawned.stdout };
  } catch (error) {
    return {
      insideRepo: false,
      message: `Renown: could not run git (${error instanceof Error ? error.message : String(error)}). Definition edits are unrecorded until this is fixed.`,
    };
  }
  if (result.status === 0 && result.stdout.trim() === "true") {
    return { insideRepo: true, message: null };
  }
  return {
    insideRepo: false,
    message: `Renown: "${corpusRoot}" is not inside a git repository. A definition edit that cannot be committed is an unrecorded change of meaning, so Renown will not coin a rag or write a definition here until it is one.`,
  };
}

export type InitOutcome = { readonly ok: true } | { readonly ok: false; readonly message: string };

/** The shortest path back to working named in the design doc: one button, one `git init`. */
export function initGitRepo(corpusRoot: string): InitOutcome {
  const result = spawnSync("git", ["-C", corpusRoot, "init"], { encoding: "utf8" });
  if (result.status !== 0) {
    const detail = result.stderr?.trim() || result.error?.message || `exit ${String(result.status)}`;
    return { ok: false, message: `Renown: "git init" failed in "${corpusRoot}" (${detail}).` };
  }
  return { ok: true };
}
