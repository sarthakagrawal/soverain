import { spawnSync } from "node:child_process";

export interface GitGateResult {
  readonly insideRepo: boolean;
  // {<Present (and actionable) iff `insideRepo` is `false`. ^contract>}
  readonly message: string | null;
}

// {<One `git rev-parse --is-inside-work-tree`, scoped to `corpusRoot`. Never throws. ^contract>}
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

// {<The shortest path back to working named in the design doc: one button, one `git init`. ^contract>}
export function initGitRepo(corpusRoot: string): InitOutcome {
  const result = spawnSync("git", ["-C", corpusRoot, "init"], { encoding: "utf8" });
  if (result.status !== 0) {
    const detail = result.stderr?.trim() || result.error?.message || `exit ${String(result.status)}`;
    return { ok: false, message: `Renown: "git init" failed in "${corpusRoot}" (${detail}).` };
  }
  return { ok: true };
}
