/**
 * Track rules and structured commit messages for `@soverain/writ-core`.
 *
 * Contract: specs/contracts/m4-interfaces.rn §2 (rule shapes through an arktype
 * boundary; rules evaluated in order against the repo-relative path via kernel
 * `matchGlobV1` with last match winning; the plan drawn from
 * `git ls-files --others --exclude-standard`; `applyTracking` adding exactly
 * `plan.toAdd` and committing under the §1.1 writ identity; the pinned message
 * bytes and `parseMessage ∘ renderMessage = identity`), §7 (WR002/WR003).
 * Normative: specs/contracts/m1-interfaces.md §2.2 — glob-v1 lives in the
 * kernel and is never re-implemented here (m4 §9.2).
 *
 * Every git effect flows through `library.runner` (§0 purity): this module
 * never touches `node:child_process`.
 */
import { type } from "arktype";
import { KernelError, glob, matchGlobV1 } from "@soverain/soverain-kernel";
import { WritError, type GitResult, type GitRunner, type Library, type WrIssue } from "./git.js";

// ─── shared helpers ──────────────────────────────────────────────────────────

function issue(code: WrIssue["code"], path: readonly (string | number)[], message: string): WrIssue {
  return Object.freeze({ code, path: Object.freeze([...path]), message });
}

/** §1 pin 3: a runner that throws never throws through the library surface. */
function invoke(runner: GitRunner, cwd: string, args: readonly string[]): GitResult {
  let result: GitResult;
  try {
    result = runner.run({ args, cwd });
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
function captured(result: GitResult): string {
  const stderr = result.stderr.trim();
  return stderr === "" ? `exit ${result.exitCode}` : `exit ${result.exitCode}: ${stderr}`;
}

// ─── §2 track rules ──────────────────────────────────────────────────────────

/** `pattern` is a kernel glob-v1 pattern (m1 §2.2). */
export interface TrackRule {
  readonly pattern: string;
  readonly effect: "track" | "ignore";
}

export type TrackRulesOutcome =
  | { readonly ok: true; readonly rules: readonly TrackRule[] }
  | { readonly ok: false; readonly errors: readonly WrIssue[] };

const trackRulesSchema = type({ pattern: "string", effect: "'track' | 'ignore'" }).array();

/**
 * Hostile-input boundary: a bad shape and an invalid glob-v1 pattern are both
 * WR003, the latter wrapping the kernel's KR003 (§2, §7).
 */
export function parseTrackRules(value: unknown): TrackRulesOutcome {
  const validated = trackRulesSchema(value);
  if (validated instanceof type.errors) {
    return {
      ok: false,
      errors: validated.map((error) =>
        issue(
          "WR003",
          ["rules", ...error.path.map((segment) => (typeof segment === "symbol" ? segment.toString() : segment))],
          `invalid track rule: ${error.message}`,
        ),
      ),
    };
  }
  const errors: WrIssue[] = [];
  const rules: TrackRule[] = [];
  validated.forEach((rule, index) => {
    try {
      // The kernel validates glob-v1 eagerly and throws KR003; writ never
      // compiles a pattern of its own (m4 §9.2).
      glob("resource", rule.pattern);
    } catch (thrown) {
      errors.push(
        issue(
          "WR003",
          ["rules", index, "pattern"],
          thrown instanceof KernelError
            ? `invalid glob-v1 pattern (${thrown.code}): ${thrown.message}`
            : `invalid glob-v1 pattern: ${String(thrown)}`,
        ),
      );
      return;
    }
    rules.push(Object.freeze({ pattern: rule.pattern, effect: rule.effect }));
  });
  if (errors.length > 0) return { ok: false, errors: Object.freeze(errors) };
  return { ok: true, rules: Object.freeze(rules) };
}

/**
 * Whether a repo-relative path is matched by a track-rule pattern.
 *
 * The match itself is always the kernel's `matchGlobV1` — glob-v1 is never
 * re-implemented (m4 §9.2). The one thing decided here, at the rule layer, is
 * the conventional reading of a `**` *path segment*: it stands for zero or
 * more directories, so `**​/*.md` covers `readme.md` at the repo root as well
 * as `docs/guide.md`. Each elision is handed straight back to the kernel.
 */
function matchesPattern(pattern: string, path: string): boolean {
  if (matchGlobV1(pattern, path)) return true;
  const segments = pattern.split("/");
  for (let i = 0; i < segments.length - 1; i += 1) {
    if (segments[i] !== "**") continue;
    const elided = [...segments.slice(0, i), ...segments.slice(i + 1)].join("/");
    if (matchesPattern(elided, path)) return true;
  }
  return false;
}

/** Both lists sorted (§2). */
export interface TrackPlan {
  readonly toAdd: readonly string[];
  readonly ignored: readonly string[];
}

export type TrackPlanOutcome =
  | { readonly ok: true; readonly plan: TrackPlan }
  | { readonly ok: false; readonly errors: readonly WrIssue[] };

/**
 * §2 pin 1: candidates are the untracked, non-ignored files; rules evaluate in
 * order and the **last** match wins; no match at all leaves the file out of
 * both lists.
 */
export function planTracking(library: Library, rules: readonly TrackRule[]): TrackPlanOutcome {
  const listed = invoke(library.runner, library.root, [
    "ls-files",
    "--others",
    "--exclude-standard",
    "-z",
  ]);
  if (listed.exitCode !== 0) {
    return {
      ok: false,
      errors: [issue("WR002", ["library"], `git ls-files failed at ${library.root}: ${captured(listed)}`)],
    };
  }
  const candidates = listed.stdout.split("\0").filter((entry) => entry.length > 0);
  const toAdd: string[] = [];
  const ignored: string[] = [];
  for (const path of candidates) {
    let effect: TrackRule["effect"] | null = null;
    for (let index = 0; index < rules.length; index += 1) {
      const rule = rules[index]!;
      let matched: boolean;
      try {
        matched = matchesPattern(rule.pattern, path);
      } catch (thrown) {
        return {
          ok: false,
          errors: [
            issue(
              "WR003",
              ["rules", index, "pattern"],
              thrown instanceof KernelError
                ? `invalid glob-v1 pattern (${thrown.code}): ${thrown.message}`
                : `invalid glob-v1 pattern: ${String(thrown)}`,
            ),
          ],
        };
      }
      if (matched) effect = rule.effect;
    }
    if (effect === "track") toAdd.push(path);
    else if (effect === "ignore") ignored.push(path);
  }
  return {
    ok: true,
    plan: Object.freeze({
      toAdd: Object.freeze(toAdd.sort()),
      ignored: Object.freeze(ignored.sort()),
    }),
  };
}

export type CommitOutcome =
  | { readonly ok: true; readonly commitId: string }
  | { readonly ok: false; readonly errors: readonly WrIssue[] };

/**
 * §1 pin 1: every commit writ makes carries this identity on the invocation —
 * nothing identity-relevant is ever read from the environment.
 */
const IDENTITY: readonly string[] = [
  "-c",
  "user.name=writ",
  "-c",
  "user.email=writ@soverain.local",
  "-c",
  "commit.gpgsign=false",
];

/**
 * `git add` exactly `plan.toAdd` (never a path the plan did not name), then
 * commit with `renderMessage`. §2 pin 3: an empty `toAdd` is a no-op returning
 * the current head, and an unborn head with an empty plan is WR002.
 */
export function applyTracking(library: Library, plan: TrackPlan, subject: string): CommitOutcome {
  const badSubject = subjectIssue(subject);
  if (badSubject !== null) return { ok: false, errors: [badSubject] };

  const { root, runner } = library;
  if (plan.toAdd.length === 0) {
    const head = invoke(runner, root, ["rev-parse", "--verify", "HEAD"]);
    if (head.exitCode !== 0) {
      return {
        ok: false,
        errors: [issue("WR002", ["library"], `no head to return at ${root}: ${captured(head)}`)],
      };
    }
    return { ok: true, commitId: head.stdout.trim() };
  }

  const added = invoke(runner, root, ["add", "--", ...plan.toAdd]);
  if (added.exitCode !== 0) {
    return { ok: false, errors: [issue("WR002", ["plan", "toAdd"], `git add failed: ${captured(added)}`)] };
  }
  const message = renderMessage({ verb: "track", subject, meta: {} });
  const committed = invoke(runner, root, [...IDENTITY, "commit", "-m", message]);
  if (committed.exitCode !== 0) {
    return { ok: false, errors: [issue("WR002", ["library"], `git commit failed: ${captured(committed)}`)] };
  }
  const head = invoke(runner, root, ["rev-parse", "--verify", "HEAD"]);
  if (head.exitCode !== 0) {
    return { ok: false, errors: [issue("WR002", ["library"], `git rev-parse failed: ${captured(head)}`)] };
  }
  return { ok: true, commitId: head.stdout.trim() };
}

// ─── §2.2 structured messages (pinned bytes) ─────────────────────────────────

export interface WritMessage {
  readonly verb: "track" | "desk-commit";
  readonly subject: string;
  readonly meta: Readonly<Record<string, string>>;
}

const VERBS: readonly WritMessage["verb"][] = ["track", "desk-commit"];

/** Subject: non-empty, single line, ≤ 72 characters (§2 pin 2). */
const SUBJECT_LIMIT = 72;

function subjectIssue(subject: string): WrIssue | null {
  if (typeof subject !== "string" || subject.length === 0) {
    return issue("WR003", ["subject"], "commit subject must be a non-empty string");
  }
  if (/[\n\r]/.test(subject)) {
    return issue("WR003", ["subject"], "commit subject must be a single line");
  }
  if (Array.from(subject).length > SUBJECT_LIMIT) {
    return issue("WR003", ["subject"], `commit subject must be at most ${SUBJECT_LIMIT} characters`);
  }
  return null;
}

/**
 * Canonical JSON of the meta object: keys sorted, `JSON.stringify` escaping,
 * no insignificant whitespace (§2 pin 2).
 */
function canonicalMeta(meta: Readonly<Record<string, string>>): string {
  const keys = Object.keys(meta).sort();
  const body = keys.map((key) => `${JSON.stringify(key)}:${JSON.stringify(meta[key])}`).join(",");
  return `{${body}}`;
}

/**
 * The pinned bytes: `writ(<verb>): <subject>` + `\n\n` +
 * `Writ-Meta: <canonical-json>` + `\n`. Programmer misuse (unknown verb, bad
 * subject, non-string meta value) throws `WritError` (§0 error style).
 */
export function renderMessage(message: WritMessage): string {
  if (!VERBS.includes(message.verb)) {
    throw new WritError("WR003", `unknown writ verb: ${JSON.stringify(message.verb)}`);
  }
  const bad = subjectIssue(message.subject);
  if (bad !== null) throw new WritError("WR003", bad.message);
  for (const [key, value] of Object.entries(message.meta)) {
    if (typeof value !== "string") {
      throw new WritError("WR003", `writ meta value for ${JSON.stringify(key)} must be a string`);
    }
  }
  return `writ(${message.verb}): ${message.subject}\n\nWrit-Meta: ${canonicalMeta(message.meta)}\n`;
}

const MESSAGE = /^writ\((track|desk-commit)\): ([^\n\r]*)\n\nWrit-Meta: ([^\n\r]*)\n$/;

/**
 * The exact inverse of `renderMessage`: anything else — an ordinary commit, an
 * unknown verb, a missing or non-canonical meta line — is `null`, and nothing
 * throws (§2 pin 2).
 */
export function parseMessage(text: string): WritMessage | null {
  if (typeof text !== "string") return null;
  const matched = MESSAGE.exec(text);
  if (matched === null) return null;
  const verb = matched[1] as WritMessage["verb"];
  const subject = matched[2]!;
  const metaText = matched[3]!;
  if (subjectIssue(subject) !== null) return null;

  let decoded: unknown;
  try {
    decoded = JSON.parse(metaText);
  } catch {
    return null;
  }
  if (decoded === null || typeof decoded !== "object" || Array.isArray(decoded)) return null;
  const meta: Record<string, string> = {};
  for (const [key, value] of Object.entries(decoded as Record<string, unknown>)) {
    if (typeof value !== "string") return null;
    meta[key] = value;
  }
  // Only bytes `renderMessage` could have produced round-trip.
  if (canonicalMeta(meta) !== metaText) return null;
  return Object.freeze({ verb, subject, meta: Object.freeze(meta) });
}
