#!/usr/bin/env bun
/**
 * `hark` — the M3 dev CLI (bun-invoked until M7; the root script is
 * pre-committed, so this module adds no manifest of its own).
 *
 * Contract: specs/contracts/m3-interfaces.rn §2.5 — three verbs,
 *
 *   hark ground  <template-module> --workspace <path> [--principal <id>] [--json]
 *   hark explain <template-module> --workspace <path> --operation <op> --resource <path> [--json]
 *   hark audit tail [-n <count>] [--json]
 *
 * `node:util.parseArgs` only. Exit codes: `0` ok · `1` denied or violations
 * reported · `2` usage or IO. The line between 1 and 2 is worth stating once:
 * exit 2 means the invocation was never viable — a bad flag, a module that is
 * not a template, an audit store that will not open — and exit 1 means hark did
 * the work it was asked to and is telling you the answer is no. A refusal of
 * the second kind is therefore always *printed on stdout*, as json or as text;
 * hark never exits non-zero silently.
 *
 * §2.4.4 and authority-model-1.0 §3: every human-readable output begins with
 * the pinned banner. It is not decoration. M3 grounds advisory scopes — hark
 * decides, records and reports, and it does not contain anything — so the first
 * line a human reads says so, on stdout and on stderr alike. `--json` output
 * carries the same claim in the `enforcement` field instead, because a machine
 * reader parses a document rather than a page.
 *
 * A template module is any module whose **default export** is a `ScopeTemplate`
 * (`scopes/dev/builder.ts` and `scopes/dev/read-only.ts` ship as the worked
 * examples). Importing one grants nothing; `ground()` against an authenticated
 * workspace is the only authority transition, and misusing an ungrounded
 * template anywhere surfaces the exact HK001 string on stderr (§0, §4).
 *
 * This module is the only impure one in the package besides the store and the
 * spawn seam (stdout/stderr, `process.exitCode`, `process.env`), and it is
 * deliberately NOT re-exported from `index.ts` (§2.5): the dev CLI is a bin,
 * not API.
 */
import { existsSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { HarknessError, UNGROUNDED_SCOPE_ERROR, ground } from "@soverain/harkness-core";
import type {
  AuditRecord,
  Clock,
  GroundedScope,
  HkIssue,
  PrincipalContext,
  ScopeExplanation,
  ScopeTemplate,
} from "@soverain/harkness-core";

import { SqliteAuditStore } from "./audit-store.js";
import { LocalBroker } from "./broker.js";

// ─── the pinned banner (§2.4.4) ──────────────────────────────────────────────

/**
 * Byte-contractual: the m3 demo and the §5.2 grounding-contract suite compare
 * this line, and authority-model-1.0 §3 is the reason it may not be softened.
 * Advisory enforcement is a cooperative check — it decides and records, and a
 * child process that ignores the answer is not stopped by anything here.
 */
const BANNER = "enforcement: advisory — cooperative check, not containment";

// ─── exit codes (§2.5) ───────────────────────────────────────────────────────

const EXIT_OK = 0;
const EXIT_REPORTED = 1;
const EXIT_USAGE = 2;

const USAGE = [
  "usage:",
  "  hark ground <template-module> --workspace <path> [--principal <id>] [--json]",
  "  hark explain <template-module> --workspace <path> --operation <op> --resource <path> [--json]",
  "  hark audit tail [-n <count>] [--json]",
].join("\n");

/** The default principal when `--principal` is absent: this is a dev CLI, run by a person. */
const DEFAULT_PRINCIPAL = "dev";
const TOOL = "hark";

/** `audit tail` without `-n`. */
const DEFAULT_TAIL = 20;

// ─── output ──────────────────────────────────────────────────────────────────

function emit(text: string): void {
  process.stdout.write(`${text}\n`);
}

function emitJson(payload: unknown): void {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

/** Every human-readable stdout document opens with the banner, no exceptions. */
function emitHuman(lines: readonly string[]): void {
  emit([BANNER, ...lines].join("\n"));
}

/** stderr is read by humans too, so it opens the same way. */
function fail(message: string): number {
  process.stderr.write(`${BANNER}\nhark: ${message}\n${USAGE}\n`);
  return EXIT_USAGE;
}

function renderIssue(rejected: HkIssue): string {
  const where = rejected.path.length === 0 ? "" : ` at ${rejected.path.join(".")}`;
  return `${rejected.code}${where}: ${rejected.message}`;
}

/**
 * A refused operation, reported on stdout because it is an answer rather than a
 * mishap. The json shape mirrors the success reports: an `ok` flag and the
 * issues that decided it.
 */
function reported(issues: readonly HkIssue[], json: boolean): number {
  if (json) {
    emitJson({ ok: false, errors: issues.map((rejected) => ({ ...rejected, path: [...rejected.path] })) });
  } else {
    emitHuman(issues.map(renderIssue));
  }
  return EXIT_REPORTED;
}

// ─── the injected seams ──────────────────────────────────────────────────────

/** ISO-8601 UTC seconds (§1.1) — the one place this CLI reads a real clock. */
const clock: Clock = { now: () => `${new Date().toISOString().slice(0, 19)}Z` };

function principalOf(requested: string | undefined): PrincipalContext {
  return { principal: requested ?? DEFAULT_PRINCIPAL, tool: TOOL };
}

type Session = { readonly store: SqliteAuditStore; readonly broker: LocalBroker };

/**
 * The audit trail is resolved from `SOVERAIN_HOME` (§1.4 via
 * `resolveDatabasePath("hark", "audit.db", env)`), and a trail that cannot be
 * opened is exit 2: hark will not decide anything it cannot record.
 *
 * This is the one place hark chooses a concrete `AuditSink` (harkness-core's
 * seam, §1.4/§2.3): `SqliteAuditStore` is the tested, on-main backend, chosen
 * over a writ-backed alternative that was reviewed and blocked
 * (writ-redesign-gate-review.rn M3 — it imported `@soverain/writ-core`
 * directly into this package, against architecture.rn's injection-seam rule,
 * and never proved itself at decision-grain volume). A future backend swap —
 * writ-based or otherwise — replaces this one constructor call; nothing else
 * in this file, or in harkness-core, needs to change to make that swap.
 */
function openSession(): Session | number {
  try {
    const store = new SqliteAuditStore({ env: process.env });
    return { store, broker: new LocalBroker({ clock, sink: store }) };
  } catch (error) {
    return fail(`cannot open the audit store: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// ─── template modules (§2.5) ─────────────────────────────────────────────────

/**
 * A module path resolves against the working directory when it names one; any
 * other spelling is handed to the resolver as written, so a package specifier
 * keeps working once templates start shipping inside packages.
 */
function moduleSpecifier(spec: string): string {
  const path = isAbsolute(spec) ? spec : resolve(process.cwd(), spec);
  return existsSync(path) ? pathToFileURL(path).href : spec;
}

type Loaded = { readonly ok: true; readonly template: ScopeTemplate } | { readonly ok: false; readonly code: number };

/**
 * Loading is a usage question, not a policy one: a module that will not import,
 * or one whose default export is not a template, means the invocation named
 * something hark cannot ground — there is no work whose outcome could be
 * reported (exit 2).
 */
async function loadTemplate(spec: string): Promise<Loaded> {
  let module: { readonly default?: unknown };
  try {
    module = (await import(moduleSpecifier(spec))) as { readonly default?: unknown };
  } catch (error) {
    return { ok: false, code: fail(`cannot import template module '${spec}': ${describe(error)}`) };
  }
  const candidate: unknown = module.default;
  if (typeof candidate !== "object" || candidate === null || !("paper" in candidate)) {
    return {
      ok: false,
      code: fail(`template module '${spec}' must default-export a ScopeTemplate`),
    };
  }
  return { ok: true, template: candidate as ScopeTemplate };
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// ─── grounding, shared by `ground` and `explain` ─────────────────────────────

type Grounded =
  | { readonly ok: true; readonly scope: GroundedScope }
  | { readonly ok: false; readonly errors: readonly HkIssue[] };

function groundTemplate(
  template: ScopeTemplate,
  root: string,
  session: Session,
  principal: PrincipalContext,
): Grounded {
  const outcome = ground(template, { root }, session.broker, {
    clock,
    sink: session.store,
    principal,
  });
  return outcome.ok ? { ok: true, scope: outcome.scope } : { ok: false, errors: outcome.errors };
}

// ─── verb: ground (§2.5) ─────────────────────────────────────────────────────

interface GroundOptions {
  readonly workspace: string | undefined;
  readonly principal: string | undefined;
  readonly json: boolean;
}

async function runGround(spec: string, options: GroundOptions): Promise<number> {
  if (options.workspace === undefined) return fail("ground needs --workspace <path>");
  const loaded = await loadTemplate(spec);
  if (!loaded.ok) return loaded.code;

  const session = openSession();
  if (typeof session === "number") return session;

  try {
    const outcome = groundTemplate(loaded.template, options.workspace, session, principalOf(options.principal));
    if (!outcome.ok) return reported(outcome.errors, options.json);

    const { manifest } = outcome.scope;
    // The pinned §2.5 report shape, field for field.
    const report = {
      ok: true,
      policyDigest: manifest.policyDigest,
      workspaceId: manifest.workspace.id,
      groundingRevision: manifest.groundingRevision,
      planDigest: manifest.plan.planDigest,
      decisions: manifest.plan.decisions.length,
      writeSubtrees: [...manifest.plan.writeSubtrees],
      deniedSymlinks: [...manifest.plan.deniedSymlinks],
      enforcement: manifest.enforcement,
    };

    if (options.json) emitJson(report);
    else
      emitHuman([
        `policy      ${report.policyDigest}`,
        `workspace   ${report.workspaceId}`,
        `revision    ${report.groundingRevision}`,
        `plan        ${report.planDigest}`,
        `decisions   ${report.decisions}`,
        `write       ${report.writeSubtrees.length === 0 ? "(none)" : report.writeSubtrees.join(" ")}`,
        `symlinks    ${report.deniedSymlinks.length === 0 ? "(none)" : report.deniedSymlinks.join(" ")}`,
      ]);
    return EXIT_OK;
  } finally {
    session.store.close();
  }
}

// ─── verb: explain (§2.5) ────────────────────────────────────────────────────

interface ExplainOptions extends GroundOptions {
  readonly operation: string | undefined;
  readonly resource: string | undefined;
}

/**
 * Grounds, then explains exactly one action. A denied action still prints its
 * explanation — that is the whole point of the verb — but it exits 1, because
 * "denied, reported" is what exit 1 means (§2.5). Only a grounding that never
 * happened is a different kind of failure, and it reports its HK issues.
 */
async function runExplain(spec: string, options: ExplainOptions): Promise<number> {
  if (options.workspace === undefined) return fail("explain needs --workspace <path>");
  if (options.operation === undefined) return fail("explain needs --operation <op>");
  if (options.resource === undefined) return fail("explain needs --resource <path>");
  const loaded = await loadTemplate(spec);
  if (!loaded.ok) return loaded.code;

  const session = openSession();
  if (typeof session === "number") return session;

  try {
    const outcome = groundTemplate(loaded.template, options.workspace, session, principalOf(options.principal));
    if (!outcome.ok) return reported(outcome.errors, options.json);

    const explanation: ScopeExplanation = outcome.scope.explain({
      operation: options.operation,
      resource: options.resource,
    });

    if (options.json) emitJson(explanation);
    else emitHuman(renderExplanation(explanation));
    return explanation.decision.allowed ? EXIT_OK : EXIT_REPORTED;
  } finally {
    session.store.close();
  }
}

function renderExplanation(explanation: ScopeExplanation): readonly string[] {
  const { decision, rule } = explanation;
  const lines = [
    `${decision.allowed ? "allow" : "deny"}  ${decision.action.operation} ${decision.action.resource}`,
    `reason      ${decision.reason}`,
    `policy      ${decision.policyDigest}`,
    `workspace   ${decision.workspaceId}`,
    `revision    ${decision.groundingRevision}`,
  ];
  if (rule === null) {
    // Denied before the rule ran, so there is no trace to show (§1.3 pin 5).
    lines.push("rule        (not consulted)");
    return lines;
  }
  lines.push(`rule        verdict ${rule.verdict}`);
  for (const node of rule.nodes) lines.push(`  ${node.path.join(".") || "·"} ${node.op} ${node.verdict}`);
  return lines;
}

// ─── verb: audit tail (§2.5) ─────────────────────────────────────────────────

function runAuditTail(count: string | undefined, json: boolean): number {
  const limit = count === undefined ? DEFAULT_TAIL : Number(count);
  if (!Number.isInteger(limit) || limit < 0) return fail(`-n needs a non-negative integer, got '${String(count)}'`);

  const session = openSession();
  if (typeof session === "number") return session;

  try {
    const records = session.store.tail(limit);
    if (json) emitJson(records);
    else emitHuman(records.map(renderRecord));
    return EXIT_OK;
  } finally {
    session.store.close();
  }
}

function renderRecord(entry: AuditRecord): string {
  return [
    entry.timestamp,
    entry.kind,
    entry.principalContext.principal,
    entry.workspaceIdentity,
    entry.groundingRevision,
    entry.enforcement,
    entry.shadowed ? "shadowed" : "-",
    entry.canonicalResourceDecision,
  ].join("  ");
}

// ─── entry point ─────────────────────────────────────────────────────────────

const OPTIONS = {
  workspace: { type: "string" },
  principal: { type: "string" },
  operation: { type: "string" },
  resource: { type: "string" },
  json: { type: "boolean" },
  n: { type: "string", short: "n" },
} as const;

async function main(argv: readonly string[]): Promise<number> {
  let parsed: ReturnType<typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>>;
  try {
    parsed = parseArgs({ args: [...argv], options: OPTIONS, allowPositionals: true, strict: true });
  } catch (error) {
    return fail(describe(error));
  }

  const { values, positionals } = parsed;
  const json = values.json === true;
  const [verb, ...rest] = positionals;
  if (verb === undefined) return fail("missing verb");

  switch (verb) {
    case "ground": {
      const [spec, ...extra] = rest;
      if (spec === undefined) return fail("ground needs a <template-module> operand");
      if (extra.length > 0) return fail(`unexpected operand '${extra[0]}'`);
      return runGround(spec, { workspace: values.workspace, principal: values.principal, json });
    }
    case "explain": {
      const [spec, ...extra] = rest;
      if (spec === undefined) return fail("explain needs a <template-module> operand");
      if (extra.length > 0) return fail(`unexpected operand '${extra[0]}'`);
      return runExplain(spec, {
        workspace: values.workspace,
        principal: values.principal,
        operation: values.operation,
        resource: values.resource,
        json,
      });
    }
    case "audit": {
      const [subverb, ...extra] = rest;
      if (subverb === undefined) return fail("audit needs a subverb (tail)");
      if (subverb !== "tail") return fail(`unknown audit subverb '${subverb}'`);
      if (extra.length > 0) return fail(`unexpected operand '${extra[0]}'`);
      return runAuditTail(values.n, json);
    }
    default:
      return fail(`unknown verb '${verb}'`);
  }
}

/**
 * The one place HK001 can reach a user through this CLI. Misusing an ungrounded
 * template is programmer misuse rather than a decision, so it is not a report —
 * it goes to stderr, and it carries the contractual string *verbatim* on its
 * own line, because that is what the m3 demo greps and what conformance
 * compares with `===` (§0, §4, harkness-grounding-1.0 amendment 1).
 */
main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    if (error instanceof HarknessError && error.code === "HK001") {
      process.stderr.write(`${BANNER}\n${UNGROUNDED_SCOPE_ERROR}\n`);
      process.exitCode = EXIT_REPORTED;
      return;
    }
    if (error instanceof HarknessError) {
      process.stderr.write(`${BANNER}\nhark: ${error.code}: ${error.message}\n`);
      process.exitCode = EXIT_USAGE;
      return;
    }
    process.stderr.write(`${BANNER}\nhark: ${describe(error)}\n`);
    process.exitCode = EXIT_USAGE;
  },
);
