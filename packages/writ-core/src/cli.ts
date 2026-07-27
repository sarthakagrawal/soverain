#!/usr/bin/env bun
/**
 * `@soverain/writ-core` — the M4 dev CLI (`writ`; the root script is
 * pre-committed, so this module adds no manifest of its own).
 *
 * Contract: specs/contracts/m4-interfaces.md §6 — four verbs,
 *
 *   writ init <path> [--json]
 *   writ desk create <name> (--pattern <glob> [--pattern <glob>…] | --rule <json>)
 *                           [--guidance <text>] [--root <path>] [--json]
 *   writ desk snapshot <name> [--root <path>] [--json]
 *   writ commit --desk <name> --repos <a,b,…> -m <subject> [--json]
 *
 * `node:util.parseArgs` + `node:fs` only. Exit codes: `0` ok · `1` a reported
 * failure (dirty worktree, stale snapshot, partial landing) · `2` usage or IO.
 * The line between them is worth stating once: exit 2 means the invocation was
 * never viable — a bad flag, a root that is not a library — and exit 1 means
 * writ did the work it was asked to and is telling you the answer is no. A
 * failure of the second kind is therefore always *printed on stdout*, in json
 * mode as a report and otherwise as text; writ never exits non-zero silently.
 *
 * `desk create` is the only verb here that writes: it upserts the store,
 * regenerates the module, and commits exactly those two paths under a `track`
 * message (§2.2). Default guidance is `"Files of desk <name>."` (§6).
 *
 * This module is the only impure module in the package besides
 * `systemGitRunner` (stdout/stderr, `process.exitCode`, `node:fs`) and is
 * deliberately NOT re-exported from `index.ts` (§6): the dev CLI is a bin, not
 * API. And like every other module here it grants nothing — it names desks,
 * writes files and makes commits (§0).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { parseRule, type Rule } from "@soverain/soverain-kernel";

import {
  DESKS_MODULE_PATH,
  DESK_STORE_PATH,
  generateDesksModule,
  readDeskStore,
  upsertDesk,
  writeDeskStore,
} from "./codegen.js";
import { desk, snapshotDesk, type DeskDefinition } from "./desk.js";
import {
  initLibrary,
  invoke,
  libraryState,
  openLibrary,
  systemGitRunner,
  WritError,
  type Library,
  type WrIssue,
} from "./git.js";
import { applyDeskCommit, planDeskCommit } from "./cross-repo.js";
import { applyTracking, type TrackPlan } from "./track.js";

// ─── Exit codes (§6) ─────────────────────────────────────────────────────────

const EXIT_OK = 0;
const EXIT_REPORTED = 1;
const EXIT_USAGE = 2;

const USAGE = [
  "usage:",
  "  writ init <path> [--json]",
  "  writ desk create <name> (--pattern <glob>… | --rule <json>) [--guidance <text>] [--root <path>] [--json]",
  "  writ desk snapshot <name> [--root <path>] [--json]",
  "  writ commit --desk <name> --repos <a,b,…> -m <subject> [--root <path>] [--json]",
].join("\n");

// ─── Reporting ───────────────────────────────────────────────────────────────

function fail(message: string): number {
  process.stderr.write(`writ: ${message}\n${USAGE}\n`);
  return EXIT_USAGE;
}

function emitJsonLine(payload: unknown): void {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

function emitLine(text: string): void {
  process.stdout.write(`${text}\n`);
}

function renderIssue(rejected: WrIssue): string {
  const where = rejected.path.length === 0 ? "" : ` at ${rejected.path.join(".")}`;
  return `${rejected.code}${where}: ${rejected.message}`;
}

/**
 * A refused operation, reported on stdout because it is an answer rather than a
 * mishap (§6). The json shape mirrors the report shapes the verbs print on
 * success: an `ok` flag and the issues that decided it.
 */
function reported(issues: readonly WrIssue[], json: boolean): number {
  if (json) emitJsonLine({ ok: false, errors: issues.map((rejected) => ({ ...rejected, path: [...rejected.path] })) });
  else for (const rejected of issues) emitLine(renderIssue(rejected));
  return EXIT_REPORTED;
}

// ─── Shared resolution ───────────────────────────────────────────────────────

/** `--root` if given, else the working directory — the library being addressed. */
function rootOf(requested: string | undefined): string {
  return requested === undefined ? process.cwd() : requested;
}

type Opened = { readonly ok: true; readonly library: Library } | { readonly ok: false; readonly code: number };

/**
 * A root that is not a git work tree is WR001, and WR001 is a usage verdict:
 * the invocation named something that cannot be operated on at all, so there is
 * no work whose outcome could be reported.
 */
function open(root: string): Opened {
  const outcome = openLibrary(root, systemGitRunner);
  if (!outcome.ok) {
    process.stderr.write(`writ: ${outcome.errors.map(renderIssue).join("; ")}\n`);
    return { ok: false, code: EXIT_USAGE };
  }
  return { ok: true, library: outcome.library };
}

/**
 * The named desk, read back out of the library's own store.
 *
 * §4 pin 1 makes the store the source of truth, so both `desk snapshot` and
 * `writ commit` resolve a name the same way: read the store, find the entry,
 * and rebuild the definition through `desk` — which re-checks the M4 rule
 * restrictions rather than trusting what was on disk.
 */
type Resolved =
  | { readonly ok: true; readonly definition: DeskDefinition }
  | { readonly ok: false; readonly code: number };

function resolveDesk(library: Library, name: string, json: boolean): Resolved {
  const outcome = readDeskStore(library);
  if (!outcome.ok) return { ok: false, code: reported(outcome.errors, json) };

  const entry = outcome.store.desks.find((candidate) => candidate.name === name);
  if (entry === undefined) {
    return { ok: false, code: fail(`no desk named '${name}' in ${join(library.root, DESK_STORE_PATH)}`) };
  }
  try {
    return { ok: true, definition: desk({ name: entry.name, rule: entry.rule, guidance: entry.guidance }) };
  } catch (thrown) {
    return { ok: false, code: fail(thrown instanceof Error ? thrown.message : String(thrown)) };
  }
}

// ─── writ init ───────────────────────────────────────────────────────────────

function runInit(path: string, json: boolean): number {
  try {
    mkdirSync(path, { recursive: true });
  } catch (thrown) {
    return fail(thrown instanceof Error ? thrown.message : `cannot create '${path}'`);
  }

  const outcome = initLibrary(path, systemGitRunner);
  if (!outcome.ok) return reported(outcome.errors, json);

  const state = libraryState(outcome.library);
  if (json) emitJsonLine({ ok: true, root: path, ...state });
  else emitLine(`initialized writ library at ${path} (head ${state.head ?? "unborn"}, ${state.trackedCount} tracked)`);
  return EXIT_OK;
}

// ─── writ desk create ────────────────────────────────────────────────────────

/** §6: the default when `--guidance` is absent. */
function defaultGuidance(name: string): string {
  return `Files of desk ${name}.`;
}

/**
 * Writes the store and the regenerated module, then commits exactly those two
 * paths under a `track` message (§6). Re-running with an unchanged definition
 * leaves the tree alone rather than making an empty commit — regeneration is
 * idempotent (§4 pin 3), so there is nothing to record.
 */
function landDesk(library: Library, definition: DeskDefinition, json: boolean): number {
  const store = readDeskStore(library);
  if (!store.ok) return reported(store.errors, json);

  const next = upsertDesk(store.store, definition);
  try {
    writeDeskStore(library, next);
    writeFileSync(join(library.root, DESKS_MODULE_PATH), generateDesksModule(next), "utf8");
  } catch (thrown) {
    return fail(thrown instanceof Error ? thrown.message : "cannot write the desk store");
  }

  const pending = invoke(library.runner, library.root, [
    "status",
    "--porcelain",
    "--",
    DESK_STORE_PATH,
    DESKS_MODULE_PATH,
  ]);
  const unchanged = pending.exitCode === 0 && pending.stdout.trim() === "";

  let commitId: string | null = null;
  if (!unchanged) {
    // Exactly the two writ paths reach the index — never a user's own file.
    const plan: TrackPlan = Object.freeze({
      toAdd: Object.freeze([DESK_STORE_PATH, DESKS_MODULE_PATH]),
      ignored: Object.freeze([] as readonly string[]),
    });
    const committed = applyTracking(library, plan, `track desk ${definition.name}`);
    if (!committed.ok) return reported(committed.errors, json);
    commitId = committed.commitId;
  }

  if (json) {
    emitJsonLine({
      ok: true,
      desk: definition.name,
      root: library.root,
      files: [DESK_STORE_PATH, DESKS_MODULE_PATH],
      commitId,
    });
  } else {
    emitLine(
      commitId === null
        ? `desk ${definition.name} is already current in ${library.root}`
        : `desk ${definition.name}: tracked ${DESK_STORE_PATH} and ${DESKS_MODULE_PATH} in ${commitId}`,
    );
  }
  return EXIT_OK;
}

interface CreateFlags {
  readonly pattern: readonly string[] | undefined;
  readonly rule: string | undefined;
  readonly guidance: string | undefined;
  readonly root: string | undefined;
}

function runDeskCreate(name: string, flags: CreateFlags, json: boolean): number {
  const hasPattern = flags.pattern !== undefined && flags.pattern.length > 0;
  const hasRule = flags.rule !== undefined;
  // §3 pin 1 as a usage rule: exactly one of the two ways to say what a desk is.
  if (hasPattern === hasRule) {
    return fail(
      hasPattern
        ? "desk create takes --pattern or --rule, not both"
        : "desk create needs --pattern <glob> or --rule <json>",
    );
  }

  let rule: Rule | undefined;
  if (hasRule) {
    let decoded: unknown;
    try {
      decoded = JSON.parse(flags.rule!);
    } catch (thrown) {
      return fail(`--rule is not valid JSON: ${thrown instanceof Error ? thrown.message : String(thrown)}`);
    }
    // A rule off the command line is as hostile as one off disk: the kernel
    // decides what a rule is, here as in §4 pin 1.
    const parsed = parseRule(decoded);
    if (!parsed.ok) {
      return fail(`--rule rejected by kernel: ${parsed.errors.map((e) => `${e.code}: ${e.message}`).join("; ")}`);
    }
    rule = parsed.rule;
  }

  let definition: DeskDefinition;
  try {
    definition = desk({
      name,
      ...(hasPattern ? { pattern: flags.pattern! } : { rule: rule! }),
      guidance: flags.guidance ?? defaultGuidance(name),
    });
  } catch (thrown) {
    return fail(thrown instanceof WritError ? `${thrown.code}: ${thrown.message}` : String(thrown));
  }

  const opened = open(rootOf(flags.root));
  if (!opened.ok) return opened.code;
  return landDesk(opened.library, definition, json);
}

// ─── writ desk snapshot ──────────────────────────────────────────────────────

function runDeskSnapshot(name: string, root: string | undefined, json: boolean): number {
  const opened = open(rootOf(root));
  if (!opened.ok) return opened.code;

  const resolved = resolveDesk(opened.library, name, json);
  if (!resolved.ok) return resolved.code;

  const outcome = snapshotDesk(opened.library, resolved.definition);
  if (!outcome.ok) return reported(outcome.errors, json);

  // json = the record verbatim (§6): no envelope, no added fields.
  if (json) emitJsonLine(outcome.snapshot);
  else {
    const { snapshot } = outcome;
    emitLine(`${snapshot.desk} ${snapshot.digest} (tree ${snapshot.treeRef}, ${snapshot.members.length} members)`);
    for (const member of snapshot.members) emitLine(`  ${member.blobSha} ${member.path}`);
  }
  return EXIT_OK;
}

// ─── writ commit ─────────────────────────────────────────────────────────────

function runCommit(
  name: string,
  repoList: string,
  subject: string,
  root: string | undefined,
  json: boolean,
): number {
  const repos = repoList
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  if (repos.length === 0) return fail("--repos needs at least one repository root");

  const opened = open(rootOf(root));
  if (!opened.ok) return opened.code;

  const resolved = resolveDesk(opened.library, name, json);
  if (!resolved.ok) return resolved.code;

  // §5 pin 1 — preflight every repo before any of them is touched. A refusal
  // here (dirty worktree, unreadable store) lands nothing anywhere, and is
  // reported rather than swallowed.
  const planned = planDeskCommit(
    repos.map((repoRoot) => ({ root: repoRoot })),
    resolved.definition,
    systemGitRunner,
  );
  if (!planned.ok) return reported(planned.errors, json);

  const applied = applyDeskCommit(planned.plan, subject, systemGitRunner);
  const report = applied.report;

  if (json) {
    // json output = the ApplyReport (§6), complete or not.
    if (report !== null) emitJsonLine(report);
    else emitJsonLine({ ok: false, errors: applied.ok ? [] : applied.errors.map((e) => ({ ...e, path: [...e.path] })) });
  } else if (report !== null) {
    emitLine(`writId ${report.writId} (${report.complete ? "complete" : "incomplete"})`);
    for (const entry of report.results) emitLine(`  ${entry.status} ${entry.root}: ${entry.detail}`);
  }
  if (!applied.ok && !json) {
    for (const rejected of applied.errors) emitLine(renderIssue(rejected));
  }

  // §5 pin 3: a partial landing is a reported failure, never a rollback.
  return applied.ok && report !== null && report.complete ? EXIT_OK : EXIT_REPORTED;
}

// ─── Entry point ─────────────────────────────────────────────────────────────

interface Values {
  readonly json?: boolean | undefined;
  readonly pattern?: string[] | undefined;
  readonly rule?: string | undefined;
  readonly guidance?: string | undefined;
  readonly root?: string | undefined;
  readonly desk?: string | undefined;
  readonly repos?: string | undefined;
  readonly message?: string | undefined;
}

function main(argv: readonly string[]): number {
  let values: Values;
  let positionals: readonly string[];
  try {
    const parsed = parseArgs({
      args: [...argv],
      options: {
        json: { type: "boolean" },
        pattern: { type: "string", multiple: true },
        rule: { type: "string" },
        guidance: { type: "string" },
        root: { type: "string" },
        desk: { type: "string" },
        repos: { type: "string" },
        message: { type: "string", short: "m" },
      },
      allowPositionals: true,
      strict: true,
    });
    values = parsed.values;
    positionals = parsed.positionals;
  } catch (error) {
    return fail(error instanceof Error ? error.message : "could not parse arguments");
  }

  const json = values.json === true;
  const [verb, ...rest] = positionals;
  if (verb === undefined) return fail("missing verb");

  switch (verb) {
    case "init": {
      const [path, ...extra] = rest;
      if (path === undefined) return fail("init needs a <path> operand");
      if (extra.length > 0) return fail(`unexpected operand '${extra[0]}'`);
      return runInit(path, json);
    }
    case "desk": {
      const [action, name, ...extra] = rest;
      if (action === undefined) return fail("desk needs a subverb (create | snapshot)");
      if (action !== "create" && action !== "snapshot") return fail(`unknown desk subverb '${action}'`);
      if (name === undefined) return fail(`desk ${action} needs a <name> operand`);
      if (extra.length > 0) return fail(`unexpected operand '${extra[0]}'`);
      if (action === "snapshot") return runDeskSnapshot(name, values.root, json);
      return runDeskCreate(
        name,
        { pattern: values.pattern, rule: values.rule, guidance: values.guidance, root: values.root },
        json,
      );
    }
    case "commit": {
      if (rest.length > 0) return fail(`unexpected operand '${rest[0]}'`);
      if (values.desk === undefined) return fail("commit needs --desk <name>");
      if (values.repos === undefined) return fail("commit needs --repos <a,b,…>");
      if (values.message === undefined) return fail("commit needs -m <subject>");
      return runCommit(values.desk, values.repos, values.message, values.root, json);
    }
    default:
      return fail(`unknown verb '${verb}'`);
  }
}

process.exitCode = main(process.argv.slice(2));
