/**
 * The GitRunner seam and library state for `@soverain/writ-core`.
 *
 * Contract: specs/contracts/m4-interfaces.rn §1 — a synchronous runner
 * interface every other module's git effects flow through; `systemGitRunner`
 * as the package's only `node:child_process` caller, invoked with a minimal
 * env (pin 2); `openLibrary` refusing anything that is not a work tree with
 * WR001; `initLibrary` idempotent over an existing repository; `libraryState`
 * reading head/clean/trackedCount — plus §7 (WR001, WR002).
 *
 * Pin 3 is the shape of everything below: a non-zero git exit where success was
 * required becomes an outcome carrying the captured stderr, and a runner that
 * throws is caught at the seam. Nothing here throws through the library
 * surface; only programmer misuse (`WritError`) ever does.
 *
 * Nothing here is authority. A library is a root and a runner — writ knows how
 * to read and commit files, and says nothing about who may do what (§0).
 */
import { spawnSync } from "node:child_process";

// ─── §7 errors ───────────────────────────────────────────────────────────────

export type WrCode = "WR001" | "WR002" | "WR003" | "WR004" | "WR005" | "WR006" | "WR007" | "WR008";

export interface WrIssue {
  readonly code: WrCode;
  readonly path: readonly (string | number)[];
  readonly message: string;
}

/** Programmer misuse throws; hostile-input boundaries return outcomes (§0). */
export class WritError extends Error {
  readonly code: WrCode;

  constructor(code: WrCode, message: string) {
    super(message);
    this.name = "WritError";
    this.code = code;
  }
}

/** The one constructor for a `WrIssue`, shared across the package. */
export function issue(code: WrCode, path: readonly (string | number)[], message: string): WrIssue {
  return Object.freeze({ code, path: Object.freeze([...path]), message });
}

// ─── §1 the runner seam ──────────────────────────────────────────────────────

export interface GitInvocation {
  readonly args: readonly string[];
  readonly cwd: string;
  readonly input?: Uint8Array;
}

export interface GitResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** Synchronous by contract: writ's verbs are ordered, and ordering is the point. */
export interface GitRunner {
  run(invocation: GitInvocation): GitResult;
  runBytes?(invocation: GitInvocation): GitBinaryResult;
}

export interface GitBinaryResult {
  readonly exitCode: number;
  readonly stdout: Uint8Array;
  readonly stderr: string;
}

/**
 * §1 pin 2: a minimal environment — `PATH` and `HOME` only.
 *
 * No `GIT_*` variable is inherited, so an ambient `GIT_AUTHOR_NAME`,
 * `GIT_DIR` or `GIT_INDEX_FILE` cannot reach into a writ commit; everything
 * identity-relevant rides `-c` flags on the invocation instead (pin 1). `HOME`
 * survives because git resolves its own installation paths through it, and a
 * `PATH`-less spawn cannot find `git` at all.
 */
function minimalEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  const path = process.env["PATH"];
  const home = process.env["HOME"];
  if (path !== undefined) env["PATH"] = path;
  if (home !== undefined) env["HOME"] = home;
  return env;
}

/**
 * The package's only `child_process` caller (§0 purity).
 *
 * A spawn that never reached git at all — a missing binary, a `cwd` that does
 * not exist — is reported the way a failed git is: exit 128 with the reason on
 * stderr. Callers then have exactly one failure shape to read.
 */
export const systemGitRunner: GitRunner = Object.freeze({
  run(invocation: GitInvocation): GitResult {
    const result = spawnSync("git", [...invocation.args], {
      cwd: invocation.cwd,
      encoding: "utf8",
      env: minimalEnv(),
    });
    if (result.error !== undefined && result.error !== null) {
      return { exitCode: 128, stdout: "", stderr: result.error.message };
    }
    return {
      exitCode: result.status === null ? 128 : result.status,
      stdout: result.stdout ?? "",
      stderr: result.stderr ?? "",
    };
  },
  runBytes(invocation: GitInvocation): GitBinaryResult {
    const result = spawnSync("git", [...invocation.args], {
      cwd: invocation.cwd,
      input: invocation.input,
      env: minimalEnv(),
    });
    if (result.error !== undefined && result.error !== null) {
      return { exitCode: 128, stdout: new Uint8Array(), stderr: result.error.message };
    }
    return {
      exitCode: result.status === null ? 128 : result.status,
      stdout: new Uint8Array(result.stdout ?? []),
      stderr: (result.stderr ?? Buffer.alloc(0)).toString("utf8"),
    };
  },
});

export function invokeBytes(runner: GitRunner, cwd: string, args: readonly string[], input?: Uint8Array): GitBinaryResult {
  if (runner.runBytes === undefined) {
    const result = invoke(runner, cwd, args);
    return { exitCode: result.exitCode, stdout: new TextEncoder().encode(result.stdout), stderr: result.stderr };
  }
  try {
    const result = runner.runBytes({ args: Object.freeze([...args]), cwd, ...(input === undefined ? {} : { input }) });
    return {
      exitCode: typeof result?.exitCode === "number" ? result.exitCode : 128,
      stdout: result?.stdout instanceof Uint8Array ? result.stdout : new Uint8Array(),
      stderr: typeof result?.stderr === "string" ? result.stderr : "",
    };
  } catch (thrown) {
    return { exitCode: 128, stdout: new Uint8Array(), stderr: thrown instanceof Error ? thrown.message : String(thrown) };
  }
}

/**
 * §1 pin 3: a runner that throws never throws through the library surface, and
 * a runner that returns a malformed result is read as a failure rather than
 * trusted. Every git call in the package goes through here.
 */
export function invoke(runner: GitRunner, cwd: string, args: readonly string[]): GitResult {
  let result: GitResult;
  try {
    result = runner.run({ args: Object.freeze([...args]), cwd });
  } catch (thrown) {
    return { exitCode: 128, stdout: "", stderr: thrown instanceof Error ? thrown.message : String(thrown) };
  }
  return {
    exitCode: typeof result?.exitCode === "number" ? result.exitCode : 128,
    stdout: typeof result?.stdout === "string" ? result.stdout : "",
    stderr: typeof result?.stderr === "string" ? result.stderr : "",
  };
}

/** The captured stderr that rides a WR002 issue (§1 pin 3). */
export function captured(result: GitResult): string {
  const stderr = result.stderr.trim();
  return stderr === "" ? `exit ${result.exitCode}` : `exit ${result.exitCode}: ${stderr}`;
}

// ─── §1 libraries ────────────────────────────────────────────────────────────

export interface Library {
  readonly root: string;
  readonly runner: GitRunner;
}

export type LibraryOutcome =
  | { readonly ok: true; readonly library: Library }
  | { readonly ok: false; readonly errors: readonly WrIssue[] };

function library(root: string, runner: GitRunner): Library {
  return Object.freeze({ root, runner });
}

/**
 * A writ library is a git work tree, nothing more: a missing root, a bare
 * repository and an ordinary directory are all the same WR001 (§1, §7).
 */
export function openLibrary(root: string, runner: GitRunner): LibraryOutcome {
  const inside = invoke(runner, root, ["rev-parse", "--is-inside-work-tree"]);
  if (inside.exitCode !== 0 || inside.stdout.trim() !== "true") {
    return {
      ok: false,
      errors: [issue("WR001", ["root"], `not a writ library: ${root} is not a git work tree (${captured(inside)})`)],
    };
  }
  return { ok: true, library: library(root, runner) };
}

/**
 * `git init -b main`, idempotent over an existing repository (§1).
 *
 * The open comes first precisely so re-initialising is a read: an existing
 * repository already has a branch, and `--initial-branch` must not be given the
 * chance to argue with it.
 */
export function initLibrary(root: string, runner: GitRunner): LibraryOutcome {
  const existing = openLibrary(root, runner);
  if (existing.ok) return existing;

  const created = invoke(runner, root, ["init", "-b", "main"]);
  if (created.exitCode !== 0) {
    return { ok: false, errors: [issue("WR002", ["root"], `git init failed at ${root}: ${captured(created)}`)] };
  }
  return { ok: true, library: library(root, runner) };
}

export interface LibraryState {
  /** `null` when the repository is unborn — no commit has been made yet. */
  readonly head: string | null;
  readonly clean: boolean;
  readonly trackedCount: number;
}

/**
 * Three reads and no writes. An unborn head is a state, not an error: a library
 * that has never been committed to is legitimately `{ head: null, clean: true,
 * trackedCount: 0 }`, which is exactly what `initLibrary` leaves behind.
 */
export function libraryState(library: Library): LibraryState {
  const { root, runner } = library;

  const head = invoke(runner, root, ["rev-parse", "--verify", "HEAD"]);
  const resolved = head.exitCode === 0 ? head.stdout.trim() : "";

  const status = invoke(runner, root, ["status", "--porcelain"]);
  const listed = invoke(runner, root, ["ls-files", "-z"]);

  return Object.freeze({
    head: resolved === "" ? null : resolved,
    clean: status.exitCode === 0 && status.stdout.trim() === "",
    trackedCount:
      listed.exitCode === 0 ? listed.stdout.split("\0").filter((entry) => entry.length > 0).length : 0,
  });
}
