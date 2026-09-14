/**
 * `fleet galley` — the noun `.worktrees/` never had.
 *
 * {<Typeset's vocabulary (six-primitives-analysis.rn lines 605-620: "an
 * EDITION is a version, an IMPRESSION is a head, a GALLEY is a worktree — the
 * proof pulled before the edition is fixed") applied to `git worktree`:
 * `list` reads every galley git already knows about, `pull` proofs a new one
 * from a ref, `strike` retires a clean one, `prune` reports what git's own
 * bookkeeping would drop. Nothing here invents worktree semantics; every verb
 * is a thin, honest reading of `git worktree` through
 * `@soverain/writ-core`'s hermetic runner. ^decision ^vocabulary>}
 *
 * {<Every git call goes through writ-core's `systemGitRunner`/`invoke` seam
 * rather than a bespoke `spawnSync` wrapper: it already passes a minimal
 * `PATH`/`HOME`-only environment (m4-interfaces §1 pin 2), which is exactly
 * what makes a scratch-repo test hermetic without relying on
 * `test-preload.ts`'s ambient-env sanitization to save it. Reuse, not
 * reinvention. ^decision ^hermetic>}
 *
 * {<`strike` REFUSES rather than forces: dirty is read from `git status
 * --porcelain` in the worktree itself and a lock from the porcelain `locked`
 * annotation, and either refuses the strike outright. `git worktree remove`
 * is never called with `--force`. Losing uncommitted work to an undo tool is
 * the one failure mode this verb may never cause. ^invariant ^no-force>}
 *
 * {<The porcelain parser groups lines by the `worktree ` line that opens each
 * record rather than by blank-line separation: git's own docs reserve the
 * blank line as a separator but do not pin whether a trailing one follows the
 * last entry, and grouping on the one line every entry is guaranteed to open
 * sidesteps that entirely. `-v`/`--verbose` is NEVER combined with
 * `--porcelain` — git 2.50 refuses that pairing outright ("options '--verbose'
 * and '--porcelain' cannot be used together"), so `locked`/`prunable` reasons
 * are read from plain `--porcelain` alone, which already carries them.
 * ^decision ^parser>}
 *
 * {<`list`'s age, clean/dirty and prunable columns read the live filesystem
 * and clock. Per the plan's provenance rule this is the one sanctioned
 * exception to byte-identical replay — `galleys.rn` says so in its own
 * header rather than claiming a determinism it cannot deliver. ^contract
 * ^snapshot>}
 *
 * {<`pull <name>` always branches AND directories as `<name>` — one word
 * answers "which worktree" and "which branch" at once, matching the
 * repository's own `.worktrees/<slug>` on `<track>/<slug>` convention closely
 * enough without inventing a second naming scheme this verb would then have
 * to document. ^decision ^naming>}
 *
 * {<`prune` reads git's dry-run report off STDERR, not stdout: measured
 * against git 2.50.1, `worktree prune --dry-run --verbose` exits 0 with an
 * EMPTY stdout and the "Removing worktrees/…: …" lines on stderr. Reading
 * stdout would make every stale galley report as "nothing to prune" while
 * still exiting 0 — a silent false negative in a report whose entire job is
 * to be trusted before a real prune. ^decision ^stderr-report>}
 *
 * {<A prunable galley (its directory is gone) reports edition
 * "(worktree missing)" / `editionSource: "unavailable"`, never "(unborn)":
 * porcelain still carries that entry's last-known HEAD sha, so the galley is
 * not empty of history, it is merely unreachable. "(unborn)" is reserved for
 * a worktree that genuinely has no HEAD yet (porcelain omits the `HEAD` line
 * entirely) — a real, if rare, state for a worktree `pull`ed before its first
 * commit. Found empirically running `list` over the real development
 * repository, which is exactly the kind of live-state surprise `galleys.rn`
 * exists to report honestly. ^decision ^unavailable-not-unborn>}
 */
import { basename, resolve } from "node:path";
import { parseArgs } from "node:util";
import { openLibrary, systemGitRunner, type GitResult, type GitRunner, type Library } from "../../packages/writ-core/src/index.ts";
import { stableJson } from "./util.ts";

/**
 * {<`invoke`/`captured` are writ-core's OWN seam helpers and stop at the
 * package boundary (`src/index.ts`'s own header: "shared inside the package
 * and stop at this boundary") — only `GitRunner.run` and the `GitResult` it
 * returns are public. This is the outside-the-package equivalent, kept
 * identical in shape so every call below reads exactly as it would inside
 * writ-core itself. ^decision ^public-seam-only>}
 */
function runGit(runner: GitRunner, cwd: string, args: readonly string[]): GitResult {
  return runner.run({ args: Object.freeze([...args]), cwd });
}

function captured(result: GitResult): string {
  const stderr = result.stderr.trim();
  return stderr === "" ? `exit ${String(result.exitCode)}` : `exit ${String(result.exitCode)}: ${stderr}`;
}

const USAGE =
  "fleet galley list|pull <name> [--from <ref>]|strike <name>|prune [--repo <path>] [--json]\n" +
  "  list             table of galleys: name, branch, impression, edition, age, state, prunable\n" +
  "  pull <name>      git worktree add -b <name> .worktrees/<name> <--from ref, default HEAD>\n" +
  "  strike <name>    remove a CLEAN galley; refuses a dirty or locked one\n" +
  "  prune            report what `git worktree prune` would drop (dry run; never mutates)\n" +
  "  --repo <path>    the repository to operate on (default: the repository this runs in)\n" +
  "  --json           machine-readable output\n";

const NAME_PATTERN = /^[A-Za-z0-9._-]+$/;

// ─── porcelain reading ────────────────────────────────────────────────────

interface WorktreeEntry {
  readonly path: string;
  readonly head: string | null;
  readonly branchRef: string | null;
  readonly detached: boolean;
  readonly bare: boolean;
  readonly locked: boolean;
  readonly lockedReason: string | null;
  readonly prunableFlag: boolean;
  readonly prunableReason: string | null;
}

/**
 * Groups on the one line every porcelain entry is guaranteed to open
 * (`worktree `) rather than on blank-line separation, which git's docs never
 * pin the exact placement of (^decision ^parser above).
 */
function parseWorktreePorcelain(stdout: string): readonly WorktreeEntry[] {
  const entries: WorktreeEntry[] = [];
  let path: string | null = null;
  let head: string | null = null;
  let branchRef: string | null = null;
  let detached = false;
  let bare = false;
  let locked = false;
  let lockedReason: string | null = null;
  let prunableFlag = false;
  let prunableReason: string | null = null;

  const flush = (): void => {
    if (path === null) return;
    entries.push({ path, head, branchRef, detached, bare, locked, lockedReason, prunableFlag, prunableReason });
  };

  for (const rawLine of stdout.split("\n")) {
    const line = rawLine.trimEnd();
    if (line.startsWith("worktree ")) {
      flush();
      path = line.slice("worktree ".length);
      head = null;
      branchRef = null;
      detached = false;
      bare = false;
      locked = false;
      lockedReason = null;
      prunableFlag = false;
      prunableReason = null;
      continue;
    }
    if (path === null) continue; // stray line before the first entry opens
    if (line.startsWith("HEAD ")) head = line.slice("HEAD ".length);
    else if (line.startsWith("branch ")) branchRef = line.slice("branch ".length);
    else if (line === "detached") detached = true;
    else if (line === "bare") bare = true;
    else if (line === "locked") locked = true;
    else if (line.startsWith("locked ")) {
      locked = true;
      lockedReason = line.slice("locked ".length);
    } else if (line === "prunable") prunableFlag = true;
    else if (line.startsWith("prunable ")) {
      prunableFlag = true;
      prunableReason = line.slice("prunable ".length);
    }
  }
  flush();
  return entries;
}

function branchName(ref: string | null): string | null {
  if (ref === null) return null;
  return ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : ref;
}

function humanAge(seconds: number): string {
  if (seconds < 0) return "0s";
  const units: readonly (readonly [string, number])[] = [
    ["d", 86_400],
    ["h", 3_600],
    ["m", 60],
    ["s", 1],
  ];
  for (const [suffix, size] of units) {
    if (seconds >= size) return `${String(Math.floor(seconds / size))}${suffix}`;
  }
  return "0s";
}

export interface GalleyRow {
  readonly name: string;
  readonly path: string;
  readonly branch: string | null;
  readonly detached: boolean;
  readonly bare: boolean;
  readonly impression: string | null;
  readonly edition: string;
  readonly editionSource: "tag" | "subject" | "unborn" | "unavailable";
  readonly headCommittedAt: string | null;
  readonly ageSeconds: number | null;
  readonly age: string;
  readonly state: "clean" | "dirty" | "unknown";
  readonly locked: boolean;
  readonly lockedReason: string | null;
  readonly prunable: boolean;
  readonly prunableReason: string | null;
}

/** Reads what git already knows about one worktree; tolerant of a missing directory (prunable). */
function inspectEntry(runner: typeof systemGitRunner, entry: WorktreeEntry, now: number): GalleyRow {
  const name = basename(entry.path);
  const branch = entry.detached ? null : branchName(entry.branchRef);

  let edition = "(unborn)";
  let editionSource: "tag" | "subject" | "unborn" | "unavailable" = "unborn";
  let headCommittedAt: string | null = null;
  let state: "clean" | "dirty" | "unknown" = "unknown";

  // A prunable entry (directory gone) is reported "unavailable", never
  // "unborn": its administrative HEAD sha (`entry.head`) may well be a real,
  // non-empty commit — the worktree is not empty, it is merely unreachable —
  // and conflating the two would tell a reader git has no history for a
  // galley that in fact has plenty. ^decision ^unavailable-not-unborn (see
  // header).
  if (entry.prunableFlag) {
    edition = "(worktree missing)";
    editionSource = "unavailable";
  } else if (entry.head !== null) {
    const described = runGit(runner, entry.path, ["describe", "--tags", entry.head]);
    if (described.exitCode === 0 && described.stdout.trim() !== "") {
      edition = described.stdout.trim();
      editionSource = "tag";
    } else {
      const subject = runGit(runner, entry.path, ["log", "-1", "--format=%s", entry.head]);
      if (subject.exitCode === 0) {
        edition = subject.stdout.trim();
        editionSource = "subject";
      } else {
        // Neither a tag NOR the commit's own subject could be read: the
        // impression's object is administratively known (a sha is recorded)
        // but not actually reachable from this worktree — a real state found
        // running against the live repository (galleys.rn's ^finding), not a
        // hypothetical. `editionSource: "subject"` here would have implied a
        // subject was successfully read; it was not.
        edition = "(unknown)";
        editionSource = "unavailable";
      }
    }
    const committedAt = runGit(runner, entry.path, ["log", "-1", "--format=%cI", entry.head]);
    headCommittedAt = committedAt.exitCode === 0 ? committedAt.stdout.trim() : null;

    const status = runGit(runner, entry.path, ["status", "--porcelain"]);
    state = status.exitCode === 0 ? (status.stdout.trim() === "" ? "clean" : "dirty") : "unknown";
  }

  const ageSeconds = headCommittedAt === null ? null : Math.max(0, Math.floor((now - Date.parse(headCommittedAt)) / 1000));

  return Object.freeze({
    name,
    path: entry.path,
    branch,
    detached: entry.detached,
    bare: entry.bare,
    impression: entry.head,
    edition,
    editionSource,
    headCommittedAt,
    ageSeconds,
    age: ageSeconds === null ? "-" : humanAge(ageSeconds),
    state,
    locked: entry.locked,
    lockedReason: entry.lockedReason,
    prunable: entry.prunableFlag,
    prunableReason: entry.prunableReason,
  });
}

export function listGalleys(library: Library, now: number = Date.now()): readonly GalleyRow[] {
  const listed = runGit(library.runner, library.root, ["worktree", "list", "--porcelain"]);
  if (listed.exitCode !== 0) {
    throw new Error(`git worktree list failed: ${captured(listed)}`);
  }
  return parseWorktreePorcelain(listed.stdout).map((entry) => inspectEntry(library.runner, entry, now));
}

function renderTable(rows: readonly GalleyRow[]): string {
  const headers = ["NAME", "BRANCH", "IMPRESSION", "EDITION", "AGE", "STATE", "PRUNABLE", "PATH"];
  const lines = rows.map((row) => [
    row.name,
    row.branch ?? (row.detached ? "(detached)" : "-"),
    row.impression === null ? "-" : row.impression.slice(0, 12),
    row.edition,
    row.age,
    row.state,
    row.prunable ? `yes${row.prunableReason === null ? "" : ` (${row.prunableReason})`}` : "no",
    row.path,
  ]);
  const widths = headers.map((header, index) =>
    Math.max(header.length, ...lines.map((line) => (line[index] ?? "").length)),
  );
  const renderRow = (cells: readonly string[]): string =>
    cells.map((cell, index) => cell.padEnd(widths[index] ?? 0)).join("  ").trimEnd();
  return [renderRow(headers), ...lines.map(renderRow)].join("\n");
}

// ─── verbs ────────────────────────────────────────────────────────────────

function resolveRepoRoot(explicit: string | undefined): string {
  return resolve(explicit ?? process.cwd());
}

function openRepo(repoPath: string): Library {
  const opened = openLibrary(repoPath, systemGitRunner);
  if (!opened.ok) {
    throw new Error(`${repoPath} is not a git repository (pass --repo): ${opened.errors.map((issue) => issue.message).join("; ")}`);
  }
  return opened.library;
}

function repoTopLevel(library: Library): string {
  const result = runGit(library.runner, library.root, ["rev-parse", "--show-toplevel"]);
  if (result.exitCode !== 0) throw new Error(`git rev-parse --show-toplevel failed: ${captured(result)}`);
  return result.stdout.trim();
}

function doList(library: Library, json: boolean): number {
  const rows = listGalleys(library);
  process.stdout.write(json ? stableJson(rows) : `${renderTable(rows)}\n`);
  return 0;
}

function doPull(library: Library, name: string, from: string, json: boolean): number {
  if (!NAME_PATTERN.test(name)) {
    process.stderr.write(`fleet galley pull: <name> must match ${NAME_PATTERN.source} — got ${JSON.stringify(name)}\n`);
    return 2;
  }
  const top = repoTopLevel(library);
  const targetPath = resolve(top, ".worktrees", name);
  const added = runGit(library.runner, top, ["worktree", "add", "-b", name, targetPath, from]);
  if (added.exitCode !== 0) {
    process.stderr.write(`fleet galley pull: git worktree add failed: ${captured(added)}\n`);
    return 1;
  }
  const row = inspectEntry(
    library.runner,
    { path: targetPath, head: null, branchRef: `refs/heads/${name}`, detached: false, bare: false, locked: false, lockedReason: null, prunableFlag: false, prunableReason: null },
    Date.now(),
  );
  const rows = listGalleys(library).filter((candidate) => candidate.path === targetPath);
  const pulled = rows[0] ?? row;
  process.stdout.write(json ? stableJson(pulled) : `pulled ${name} at ${targetPath} (branch ${name}, from ${from})\n`);
  return 0;
}

function doStrike(library: Library, name: string, json: boolean): number {
  const entries = parseWorktreePorcelain(
    (() => {
      const listed = runGit(library.runner, library.root, ["worktree", "list", "--porcelain"]);
      if (listed.exitCode !== 0) throw new Error(`git worktree list failed: ${captured(listed)}`);
      return listed.stdout;
    })(),
  );
  const entry = entries.find((candidate) => basename(candidate.path) === name || candidate.path.endsWith(`/.worktrees/${name}`));
  if (entry === undefined) {
    process.stderr.write(`fleet galley strike: no galley named ${JSON.stringify(name)}\n`);
    return 1;
  }
  if (entry.locked) {
    const reason = entry.lockedReason === null ? "" : `: ${entry.lockedReason}`;
    process.stdout.write(json ? stableJson({ struck: false, reason: "locked", name, path: entry.path }) : `refused: ${name} is locked${reason}\n`);
    return 1;
  }
  const status = runGit(library.runner, entry.path, ["status", "--porcelain"]);
  const dirty = status.exitCode !== 0 || status.stdout.trim() !== "";
  if (dirty) {
    process.stdout.write(json ? stableJson({ struck: false, reason: "dirty", name, path: entry.path }) : `refused: ${name} is dirty (${entry.path}); commit, stash, or clean it before striking\n`);
    return 1;
  }
  const removed = runGit(library.runner, library.root, ["worktree", "remove", entry.path]);
  if (removed.exitCode !== 0) {
    process.stderr.write(`fleet galley strike: git worktree remove failed: ${captured(removed)}\n`);
    return 1;
  }
  process.stdout.write(json ? stableJson({ struck: true, name, path: entry.path }) : `struck ${name} (${entry.path})\n`);
  return 0;
}

function doPrune(library: Library, json: boolean): number {
  const result = runGit(library.runner, library.root, ["worktree", "prune", "--dry-run", "--verbose"]);
  if (result.exitCode !== 0) {
    process.stderr.write(`fleet galley prune: git worktree prune failed: ${captured(result)}\n`);
    return 1;
  }
  // Git 2.50 writes `worktree prune --dry-run --verbose`'s report to STDERR,
  // not stdout, even on success (exit 0) — verified empirically; reading
  // stdout here silently reports "nothing to prune" every time (^decision
  // ^stderr-report, see header).
  const stderrLines = result.stderr.split("\n").map((line) => line.trim()).filter((line) => line.length > 0);
  const lines = stderrLines.filter((line) => line.startsWith("Removing worktrees/"));
  const diagnostics = stderrLines.filter((line) => !line.startsWith("Removing worktrees/"));
  if (diagnostics.length > 0) process.stderr.write(`${diagnostics.join("\n")}\n`);
  process.stdout.write(
    json
      ? stableJson({ wouldPrune: lines })
      : lines.length === 0
        ? "nothing to prune.\n"
        : `${lines.join("\n")}\n`,
  );
  return 0;
}

export async function run(argv: readonly string[]): Promise<number> {
  const parsed = parseArgs({
    args: [...argv],
    allowPositionals: true,
    strict: true,
    options: {
      repo: { type: "string" },
      from: { type: "string" },
      json: { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });
  if (parsed.values.help || parsed.positionals.length === 0) {
    process.stdout.write(USAGE);
    return parsed.values.help ? 0 : 2;
  }

  const [subcommand, name] = parsed.positionals;
  const json = parsed.values.json === true;

  try {
    const repoPath = resolveRepoRoot(parsed.values.repo);
    const library = openRepo(repoPath);

    switch (subcommand) {
      case "list":
        return doList(library, json);
      case "pull":
        if (name === undefined) {
          process.stderr.write("fleet galley pull requires <name>.\n");
          return 2;
        }
        return doPull(library, name, parsed.values.from ?? "HEAD", json);
      case "strike":
        if (name === undefined) {
          process.stderr.write("fleet galley strike requires <name>.\n");
          return 2;
        }
        return doStrike(library, name, json);
      case "prune":
        return doPrune(library, json);
      default:
        process.stderr.write(`fleet galley: unknown subcommand ${JSON.stringify(subcommand)}.\n${USAGE}`);
        return 2;
    }
  } catch (thrown) {
    process.stderr.write(`fleet galley: ${thrown instanceof Error ? thrown.message : String(thrown)}\n`);
    return 2;
  }
}
