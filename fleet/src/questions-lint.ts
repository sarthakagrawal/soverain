#!/usr/bin/env bun
/**
 * `fleet questions-lint` — the "defaults in effect" table (ADR-0047 Track D;
 * plans/PLAN_portrait-one-shot_20260902.rn §73).
 *
 * {<FORMAT.rn already makes `defaultIfUnanswered` mandatory on every record
 * and, since the ADR-0041 amendment, `recommendation` mandatory (and never
 * bare `none`) on every `kind: question` record — this verb is the machine
 * check that keeps that rule true, and its normal output is not a pass/fail
 * line but the table of what an unanswered `kind: question` record is
 * silently doing right now: every day it sits open, its
 * `defaultIfUnanswered` is the operative decision, and a decider should be
 * able to see that without opening the record. ^decision ^purpose>}
 *
 * {<Only `kind: question` is in scope, not `physical-ask` or `sign-off` —
 * ADR-0041's three-way (Yes/No/Alternative) reading of `recommendation` is a
 * `kind: question`-only mechanism (FORMAT.rn's amendment names the kind
 * explicitly), and several real `physical-ask` records legitimately carry
 * `recommendation: none` with `options: none — free prose` (w9, for
 * instance) because there is nothing to recommend a position on when the
 * record is asking for a physical act, not a design ruling. Widening the
 * check to every kind would flag those as violations for a rule that was
 * never written to cover them. ^decision ^scope>}
 *
 * {<A record parses the same way `design-questions/build-viewer.ts` and
 * `fleet/src/rulings-from-drafts.ts` parse it (this is the third copy of
 * that ~30-line parser; there is no shared module in this track's ownership
 * list to hold one). Strict validation — `id` must equal the filename,
 * `kind`/`status` must be literal enum tokens — is what lets a directory
 * scan skip `FORMAT.rn`'s own template block and `drift-log.rn`'s empty
 * shell without hardcoding either filename. ^decision ^parser>}
 *
 * {<"In effect since" is the date `git log --diff-filter=A --format=%as`
 * gives for the record's file — the day it was first committed, i.e. the
 * day the default actually started governing — falling back to a
 * `YYYY-MM-DD` found in the record's own `phase:` line when the file has no
 * git history yet (a freshly-drafted record, or a hermetic test fixture
 * that was never committed at all). Git is invoked via `spawnSync`
 * directly, matching `fleet/src/protected.ts`'s and `fleet/src/gate.ts`'s
 * own convention, so the repo-wide `test-preload.ts` hermetic-env wrapper
 * (which wraps `spawnSync`/`spawn`, not `execFileSync`) actually applies in
 * tests. The git root used is whatever `git -C <dir> rev-parse
 * --show-toplevel` reports for the records directory itself, not a
 * hardcoded repository root — so the same code path is exercised (not just
 * the fallback) by a hermetic test that `git init`s its own scratch fixture
 * directory. ^decision ^since-date ^hermetic>}
 *
 * {<Exit codes: 0 when every in-scope open record carries a non-empty,
 * non-"none" `recommendation` and a non-empty `defaultIfUnanswered`; 1 on
 * any violation (the fleet-verb "findings" case — this is the one verb in
 * Track D where that case is real); 2 on usage/IO errors. ^decision
 * ^exit-codes>}
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const EXIT_OK = 0;
const EXIT_VIOLATIONS = 1;
const EXIT_USAGE = 2;

type QuestionStatus = "open" | "answered" | "done";
type QuestionKind = "question" | "physical-ask" | "sign-off";

interface QuestionRecord {
  readonly path: string;
  readonly id: string;
  readonly kind: QuestionKind;
  readonly status: QuestionStatus;
  readonly phase: string;
  readonly recommendation: string;
  readonly defaultIfUnanswered: string;
}

// ─── design-question record loading (see the header's ^parser decision) ────

const RECORD_RE = /\{<record: design-question([\s\S]*?)\^design-question[^>]*>\}/;
const KNOWN_KINDS: ReadonlySet<string> = new Set(["question", "physical-ask", "sign-off"]);
const KNOWN_STATUSES: ReadonlySet<string> = new Set(["open", "answered", "done"]);

function parseQuestionRecord(path: string, text: string): QuestionRecord | null {
  const match = RECORD_RE.exec(text);
  if (!match) return null;
  const body = match[1] ?? "";
  const fields = new Map<string, string>();
  for (const line of body.split("\n")) {
    const idx = line.indexOf(":");
    if (idx < 1) continue;
    const key = line.slice(0, idx).trim();
    if (key.length === 0 || fields.has(key)) continue;
    fields.set(key, line.slice(idx + 1).trim());
  }
  const id = fields.get("id") ?? "";
  const kind = fields.get("kind") ?? "";
  const status = fields.get("status") ?? "";
  const expectedId = basename(path, ".rn");
  if (id !== expectedId) return null;
  if (!KNOWN_KINDS.has(kind)) return null;
  if (!KNOWN_STATUSES.has(status)) return null;
  return {
    path,
    id,
    kind: kind as QuestionKind,
    status: status as QuestionStatus,
    phase: fields.get("phase") ?? "",
    recommendation: fields.get("recommendation") ?? "",
    defaultIfUnanswered: fields.get("defaultIfUnanswered") ?? "",
  };
}

function loadQuestionRecords(dir: string): QuestionRecord[] {
  const entries = readdirSync(dir)
    .filter((name) => name.endsWith(".rn"))
    .sort((a, b) => a.localeCompare(b));
  const records: QuestionRecord[] = [];
  for (const entry of entries) {
    const path = join(dir, entry);
    const text = readFileSync(path, "utf8");
    const record = parseQuestionRecord(path, text);
    if (record) records.push(record);
  }
  return records;
}

// ─── "in effect since" date resolution ─────────────────────────────────────

function gitRootFor(dir: string): string | null {
  const result = spawnSync("git", ["-C", dir, "rev-parse", "--show-toplevel"], { encoding: "utf8", timeout: 10_000 });
  if (result.status !== 0) return null;
  const root = result.stdout.trim();
  return root.length > 0 ? root : null;
}

function firstCommittedDate(fileAbsPath: string, dirAbsPath: string): string | null {
  const root = gitRootFor(dirAbsPath);
  if (root === null) return null;
  // `git rev-parse --show-toplevel` reports the resolved (symlink-free) path
  // (macOS's /var/folders is itself a symlink to /private/var/folders), so
  // the file path must be resolved the same way before computing a relative
  // pathspec — otherwise `relative()` walks up through the symlink boundary
  // and produces a path git reports zero history for. ^decision ^realpath
  let realFile: string;
  try {
    realFile = realpathSync(fileAbsPath);
  } catch {
    realFile = fileAbsPath;
  }
  const rel = relative(root, realFile).split("\\").join("/");
  const result = spawnSync("git", ["-C", root, "log", "--diff-filter=A", "--format=%as", "--", rel], {
    encoding: "utf8",
    timeout: 10_000,
  });
  if (result.status !== 0) return null;
  const lines = result.stdout
    .trim()
    .split("\n")
    .filter((line) => line.length > 0);
  return lines.length > 0 ? (lines[lines.length - 1] as string) : null;
}

const PHASE_DATE_RE = /(\d{4}-\d{2}-\d{2})/;

function phaseDate(phase: string): string | null {
  const match = PHASE_DATE_RE.exec(phase);
  return match ? (match[1] as string) : null;
}

function effectiveSince(record: QuestionRecord, dirAbsPath: string): { date: string | null; source: "git" | "phase" | "unknown" } {
  const fromGit = firstCommittedDate(record.path, dirAbsPath);
  if (fromGit !== null) return { date: fromGit, source: "git" };
  const fromPhase = phaseDate(record.phase);
  if (fromPhase !== null) return { date: fromPhase, source: "phase" };
  return { date: null, source: "unknown" };
}

// ─── CLI ────────────────────────────────────────────────────────────────────

function printUsage(stream: { write: (s: string) => void }): void {
  stream.write(
    "usage: fleet questions-lint [--questions design-questions] [--json]\n" +
      "  Every kind: question record with status: open must carry a recommendation that is not\n" +
      "  'none' and a non-empty defaultIfUnanswered. Prints the 'defaults in effect' table for every\n" +
      "  such record (record, default, in effect since). Exit 1 on any violation.\n",
  );
}

interface Row {
  readonly id: string;
  readonly recommendation: string;
  readonly defaultIfUnanswered: string;
  readonly since: string | null;
  readonly sinceSource: "git" | "phase" | "unknown";
  readonly violations: readonly string[];
}

export async function run(argv: readonly string[]): Promise<number> {
  let questionsDir = "design-questions";
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string;
    if (arg === "--help" || arg === "-h") {
      printUsage(process.stdout);
      return EXIT_OK;
    } else if (arg === "--questions") {
      const value = argv[++i];
      if (value === undefined) {
        process.stderr.write("questions-lint: --questions requires a directory\n");
        return EXIT_USAGE;
      }
      questionsDir = value;
    } else if (arg === "--json") {
      json = true;
    } else {
      process.stderr.write(`questions-lint: unknown argument ${arg}\n`);
      return EXIT_USAGE;
    }
  }

  const questionsPath = resolve(questionsDir);
  if (!existsSync(questionsPath)) {
    process.stderr.write(`questions-lint: --questions directory not found: ${questionsDir}\n`);
    return EXIT_USAGE;
  }

  const openQuestions = loadQuestionRecords(questionsPath).filter((r) => r.kind === "question" && r.status === "open");

  const rows: Row[] = openQuestions.map((record) => {
    const recommendation = record.recommendation.trim();
    const defaultIfUnanswered = record.defaultIfUnanswered.trim();
    const violations: string[] = [];
    if (recommendation.length === 0) violations.push("missing recommendation");
    else if (recommendation.toLowerCase() === "none") violations.push("recommendation is 'none' (ADR-0041 requires a position)");
    if (defaultIfUnanswered.length === 0) violations.push("missing defaultIfUnanswered");
    const since = effectiveSince(record, questionsPath);
    return {
      id: record.id,
      recommendation,
      defaultIfUnanswered,
      since: since.date,
      sinceSource: since.source,
      violations,
    };
  });

  const violatingRows = rows.filter((r) => r.violations.length > 0);
  const ok = violatingRows.length === 0;

  if (json) {
    process.stdout.write(
      `${JSON.stringify(
        {
          ok,
          questionsDir,
          recordsChecked: rows.length,
          violations: violatingRows.map((r) => ({ id: r.id, reasons: r.violations })),
          defaults: rows.map((r) => ({ id: r.id, default: r.defaultIfUnanswered, since: r.since, sinceSource: r.sinceSource })),
        },
        null,
        2,
      )}\n`,
    );
    return ok ? EXIT_OK : EXIT_VIOLATIONS;
  }

  if (!ok) {
    process.stdout.write(`questions-lint: ${String(violatingRows.length)} violation(s)\n`);
    for (const row of violatingRows) {
      for (const reason of row.violations) process.stdout.write(`  ${row.id}: ${reason}\n`);
    }
    process.stdout.write("\n");
  }

  process.stdout.write("defaults in effect\n");
  if (rows.length === 0) {
    process.stdout.write("  (no open kind: question records)\n");
  } else {
    for (const row of rows) {
      const since = row.since ?? "unknown";
      const flag = row.violations.length > 0 ? " [VIOLATION]" : "";
      process.stdout.write(`  ${row.id}${flag}\n`);
      process.stdout.write(`    default in effect since ${since}: ${row.defaultIfUnanswered || "(none recorded)"}\n`);
    }
  }

  return ok ? EXIT_OK : EXIT_VIOLATIONS;
}

if (import.meta.main) process.exit(await run(process.argv.slice(2)));
