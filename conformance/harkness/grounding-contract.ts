/**
 * The M3 grounding contract, checked end to end against the real broker.
 *
 * Contract: specs/contracts/m3-interfaces.md §5.2 `grounding-contract` rows —
 * (a) the exact string, (b) the fail-closed decision table over the skeleton
 * workspace, (c) the state machine (no authority without `ground()`, deep-frozen
 * manifests, complete audits), (d) advisory stamping plus the CLI banner, and
 * (e) HK006 representability rejections with byte-stable `planDigest` — over the
 * §5.1 pre-committed fixtures reached by name through `conformance/fixtures-m3.ts`
 * (§5.3). Also §1.3 (the authority transition), §2.1 (representability), §2.4
 * (advisory labeling) and §4 (the HK codes).
 * Normative: harkness-grounding-1.0 amendment 1 (the rejection string is
 * **byte-contractual** and compared with `===`) and amendment 2 (the triple
 * binding plus the `enforcement` stamp on every record);
 * authority-model-1.0 §2 (the state machine), §3 (enforcement labeling and
 * reject-never-approximate), §4 (fail-closed) and §6 (append-only audit).
 *
 * Four habits shape everything below.
 *
 * **Checkers, not assertions.** Every entry point returns `null` when the pin
 * holds and a counterexample string when it does not, so the flat suite reads
 * one value with one `expect` and a failure arrives as *data* naming the row
 * that broke. Nothing here imports `bun:test`.
 *
 * **The real broker, never a stub.** Every decision below is taken by
 * `ground()` over a `LocalBroker` against a materialized workspace. A mock
 * broker would let this suite agree with an implementation that grants
 * authority the OS would never hand out — precisely the drift §5.2 exists to
 * catch, and precisely what M12's native broker must not be able to hide.
 *
 * **The literal is read from the frozen spec.** `checkExactString` does not
 * compare two copies of a string this file also holds: it extracts the
 * amendment-1 literal from `specs/normative/harkness-grounding-1.0.md` and
 * closes the identity chain constant `===` throw `===` spec. A reworded
 * constant and a reworded copy of the pin would otherwise agree with each
 * other.
 *
 * **Hermetic.** Workspaces are `mkdtemp` scratch trees, the CLI runs with
 * `SOVERAIN_HOME` pointed at another one, and every directory this module
 * creates is removed again (§6 note 1). Nothing here reads or writes the
 * development repo, `~/.renown`, `~/.hark`, or the network.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  UNGROUNDED_SCOPE_ERROR,
  andScope,
  ground,
  memorySink,
  neutralScope,
  orScope,
  scope,
  templateAllows,
  validateAuditRecord,
} from "../../packages/harkness-core/src/index.ts";
import type {
  AuditRecord,
  AuditSink,
  Clock,
  GroundOutcome,
  GroundedScope,
  HkIssue,
  PrincipalContext,
  ProposedAction,
  ProtectedManifest,
  Rule,
  ScopeTemplate,
} from "../../packages/harkness-core/src/index.ts";
import { LocalBroker, validateRepresentable } from "../../packages/harkness-run/src/index.ts";
import type { RepresentabilityReport } from "../../packages/harkness-run/src/index.ts";

import {
  HARKNESS_DECISION_TABLE,
  HARKNESS_TEMPLATES,
  HARKNESS_WORKSPACE_SKELETON,
} from "../fixtures-m3.ts";

// ─── repo-relative locations this module reads ───────────────────────────────

const REPO_ROOT = new URL("../../", import.meta.url);

/** harkness-grounding-1.0 amendment 1 — read, never written (§0 guarded path). */
const GROUNDING_SPEC = fileURLToPath(new URL("specs/normative/harkness-grounding-1.0.md", REPO_ROOT));

/** §2.5: `hark` is a bin, not API, so it is spawned rather than imported. */
const HARK_CLI = fileURLToPath(new URL("packages/harkness-run/src/cli.ts", REPO_ROOT));

/** The worked example the §2.5 CLI grounds (`builder`, representable by construction). */
const BUILDER_MODULE = fileURLToPath(new URL("scopes/dev/builder.ts", REPO_ROOT));

// ─── pinned constants ────────────────────────────────────────────────────────

/**
 * harkness-grounding-1.0 amendment 1, verbatim. The two backticks around
 * `ground()` are literal characters; conformance compares with `===`, so this
 * value may not be reworded, wrapped or interpolated — and `checkExactString`
 * proves it still equals what the frozen spec spells.
 */
const EXACT_UNGROUNDED_MESSAGE =
  "scope is an ungrounded policy template; call `ground()` with an authenticated workspace";

/** §2.4.4: the line every human-readable `hark` document opens with. */
const HARK_BANNER = "enforcement: advisory — cooperative check, not containment";

/** M3 has exactly one enforcement mode (§0, authority-model §3). */
const ADVISORY = "advisory";

/** The §1.4 record fields, in the order §1.4 declares them. */
const AUDIT_FIELDS: readonly string[] = [
  "kind",
  "timestamp",
  "policyDigest",
  "workspaceIdentity",
  "groundingRevision",
  "canonicalResourceDecision",
  "enforcement",
  "shadowed",
  "principalContext",
];

/** The whole surface of a grounded scope (§1.3): no mutator, no composition method. */
const GROUNDED_SURFACE = "allows,explain,manifest";

/** Fixed, so nothing in a digest or a record depends on when the suite ran (§1.5.1). */
const CLOCK: Clock = { now: () => "2026-07-27T00:00:00Z" };

const PRINCIPAL: PrincipalContext = { principal: "conformance", tool: "grounding-contract" };

const SHA256_HEX = /^[0-9a-f]{64}$/;

// ─── the §5.1 fixtures ───────────────────────────────────────────────────────

interface SkeletonFile {
  readonly path: string;
  readonly contents: string;
}

interface SkeletonSymlink {
  readonly path: string;
  readonly target: string;
}

interface SkeletonFixture {
  readonly directories: readonly string[];
  readonly files: readonly SkeletonFile[];
  readonly symlinks: readonly SkeletonSymlink[];
}

/** One `ScopeTemplateInput` as templates.json spells it: rules are JSON literals. */
interface TemplateAtom {
  readonly noun: string;
  readonly guidance: string;
  readonly operations: readonly string[];
  readonly resources: Rule;
}

interface TemplateExpectation {
  readonly representable: boolean;
  readonly violationKinds: readonly string[];
  /** Present when the template is representable but still refused at grounding. */
  readonly groundError?: string;
}

interface TemplateDescriptor {
  readonly atoms: readonly TemplateAtom[];
  readonly andNeutral: boolean;
  readonly expect: TemplateExpectation;
}

interface TemplatesFixture {
  readonly templates: Readonly<Record<string, TemplateDescriptor>>;
}

interface DecisionRow {
  readonly template: string;
  readonly action: ProposedAction;
  readonly expect: { readonly allowed: boolean; readonly reason: string };
}

interface DecisionTableFixture {
  readonly rows: readonly DecisionRow[];
}

function readJson<T>(url: URL): T {
  return JSON.parse(readFileSync(fileURLToPath(url), "utf8")) as T;
}

function skeletonFixture(): SkeletonFixture {
  return readJson<SkeletonFixture>(HARKNESS_WORKSPACE_SKELETON);
}

function templatesFixture(): TemplatesFixture {
  return readJson<TemplatesFixture>(HARKNESS_TEMPLATES);
}

function decisionTableFixture(): DecisionTableFixture {
  return readJson<DecisionTableFixture>(HARKNESS_DECISION_TABLE);
}

function templateNames(): readonly string[] {
  return Object.keys(templatesFixture().templates);
}

// ─── §5.1 materialization ────────────────────────────────────────────────────

/**
 * Builds `harkness/workspace-skeleton@1` into a fresh temp directory: the
 * declared directories, the declared files with their contents, and the one
 * symlink. The link is created with its *relative* target, which is what makes
 * it a second name for `secrets/key.txt` inside the workspace — the broker must
 * refuse it as a resource (§2.2.3) rather than follow it, and the
 * `symlink-denied` row of the decision table is the check that it does.
 *
 * Every call gets its own root, so two groundings can be compared across
 * independent copies of one skeleton (which is how `planDigest` stability is
 * distinguished from path stability).
 */
export function materializeSkeleton(): { root: string } {
  const fixture = skeletonFixture();
  const root = mkdtempSync(join(tmpdir(), "harkness-skeleton-"));

  for (const directory of fixture.directories) {
    mkdirSync(join(root, directory), { recursive: true });
  }
  for (const file of fixture.files) {
    const target = join(root, file.path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, file.contents, "utf8");
  }
  for (const link of fixture.symlinks) {
    symlinkSync(link.target, join(root, link.path));
  }

  return { root };
}

function discard(root: string): void {
  rmSync(root, { recursive: true, force: true });
}

// ─── §5.1 template descriptors ───────────────────────────────────────────────

/**
 * Folds one templates.json descriptor into a working template: `scope()` per
 * atom, `orScope` across them, and `andScope(…, neutralScope)` when the
 * descriptor sets `andNeutral`.
 *
 * Union is spelled out rather than implied because widening is never a side
 * effect of composing (invariant 3), and the neutral element is composed rather
 * than substituted because the point of the `neutral-composed` row is that an
 * unfinished template still *composes* normally and is refused at `ground()`
 * (§1.2.4, HK003).
 */
export function buildTemplate(name: string): ScopeTemplate {
  const descriptor = templatesFixture().templates[name];
  if (descriptor === undefined) {
    throw new Error(`templates.json declares no template named ${JSON.stringify(name)}`);
  }

  const atoms = descriptor.atoms.map((atom) =>
    scope({
      noun: atom.noun,
      guidance: atom.guidance,
      operations: atom.operations,
      resources: atom.resources,
    }),
  );
  const first = atoms[0];
  if (first === undefined) {
    throw new Error(`template ${JSON.stringify(name)} declares no atoms`);
  }

  const folded = atoms.slice(1).reduce((left, right) => orScope(left, right), first);
  return descriptor.andNeutral ? andScope(folded, neutralScope) : folded;
}

// ─── grounding sessions ──────────────────────────────────────────────────────

type MemorySink = AuditSink & { readonly records: readonly AuditRecord[] };

interface Session {
  readonly broker: LocalBroker;
  readonly sink: MemorySink;
}

/** One broker over one in-memory trail — revisions are per broker (§2.2.4). */
function session(): Session {
  const sink = memorySink();
  return { sink, broker: new LocalBroker({ clock: CLOCK, sink }) };
}

function groundOn(template: ScopeTemplate, root: string, active: Session): GroundOutcome {
  return ground(template, { root }, active.broker, {
    clock: CLOCK,
    sink: active.sink,
    principal: PRINCIPAL,
  });
}

function renderIssues(errors: readonly HkIssue[]): string {
  return errors.length === 0
    ? "(no issues)"
    : errors.map((error) => `${error.code}: ${error.message}`).join("; ");
}

function hasCode(errors: readonly HkIssue[], code: string): boolean {
  return errors.some((error) => error.code === code);
}

/** What a call threw, as data — `null` when it returned instead. */
function thrownBy(action: () => unknown): { readonly code: string; readonly message: string } | null {
  try {
    action();
    return null;
  } catch (error) {
    const code: unknown = (error as { readonly code?: unknown }).code;
    return {
      code: typeof code === "string" ? code : "",
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

// ─── (a) the exact string (amendment 1) ──────────────────────────────────────

/**
 * The amendment-1 literal as the frozen spec spells it: a fenced line whose
 * inner backticks are markdown-escaped. Unescaping `\`` is the only
 * transformation — everything else is the contract's own bytes.
 */
function amendmentOneLiteral(): string | null {
  const text = readFileSync(GROUNDING_SPEC, "utf8");
  for (const line of text.split("\n")) {
    const fenced = line.replace(/^>\s*/, "").trim();
    if (!fenced.startsWith("`") || !fenced.endsWith("`") || fenced.length < 2) continue;
    const literal = fenced.slice(1, -1).replace(/\\`/g, "`");
    if (literal.startsWith("scope is an ungrounded policy template")) return literal;
  }
  return null;
}

/**
 * §5.2 (a): the exported constant, the `templateAllows` throw and the
 * amendment-1 literal are one string, compared with `===`. Every fixture
 * template is asked — the refusal is a property of *being ungrounded*, not of
 * any particular policy — and the code is checked too, because HK001 is what
 * tells a caller this was programmer misuse rather than a denial (§4).
 */
export function checkExactString(): string | null {
  const literal = amendmentOneLiteral();
  if (literal === null) {
    return "harkness-grounding-1.0 amendment 1 no longer spells the rejection string as a fenced literal";
  }
  if (literal !== EXACT_UNGROUNDED_MESSAGE) {
    return `the amendment-1 literal is ${JSON.stringify(literal)}, not ${JSON.stringify(EXACT_UNGROUNDED_MESSAGE)}`;
  }
  if (UNGROUNDED_SCOPE_ERROR !== EXACT_UNGROUNDED_MESSAGE) {
    return `UNGROUNDED_SCOPE_ERROR is ${JSON.stringify(UNGROUNDED_SCOPE_ERROR)}, not the amendment-1 literal`;
  }

  for (const name of templateNames()) {
    const template = buildTemplate(name);
    const thrown = thrownBy(() => templateAllows(template));
    if (thrown === null) {
      return `templateAllows(${name}) answered instead of throwing — an ungrounded template decided`;
    }
    if (thrown.message !== EXACT_UNGROUNDED_MESSAGE) {
      return `templateAllows(${name}) threw ${JSON.stringify(thrown.message)}, not the amendment-1 literal`;
    }
    if (thrown.code !== "HK001") {
      return `templateAllows(${name}) threw ${thrown.code || "an unclassified error"}, not HK001`;
    }
  }
  return null;
}

// ─── (b) the fail-closed decision table ──────────────────────────────────────

/**
 * §5.2 (b): every `decision-table.json` row, decided by a real grounded scope
 * over the materialized skeleton. Both halves of the expectation are compared —
 * a row that denies for the wrong reason is a fail-closed table that happens to
 * agree today, and the §1.3.3 order is exactly what the `reason` column pins.
 *
 * Each template is grounded once and reused across its rows, because a scope is
 * a snapshot: re-grounding per row would silently re-enumerate the workspace
 * and hide any dependence on the snapshot (invariant 7).
 */
export function checkDecisionTable(): string | null {
  const rows = decisionTableFixture().rows;
  const { root } = materializeSkeleton();
  try {
    const active = session();
    const grounded = new Map<string, GroundedScope>();

    for (const row of rows) {
      let scoped = grounded.get(row.template);
      if (scoped === undefined) {
        const outcome = groundOn(buildTemplate(row.template), root, active);
        if (!outcome.ok) {
          return `grounding ${row.template} against the skeleton failed: ${renderIssues(outcome.errors)}`;
        }
        scoped = outcome.scope;
        grounded.set(row.template, scoped);
      }

      const decision = scoped.allows(row.action);
      const where = `${row.template} ${row.action.operation} ${row.action.resource}`;
      if (decision.allowed !== row.expect.allowed || decision.reason !== row.expect.reason) {
        return `${where}: expected ${row.expect.allowed ? "allow" : "deny"}/${row.expect.reason}, got ${
          decision.allowed ? "allow" : "deny"
        }/${decision.reason}`;
      }
      // The triple binding travels on the decision itself (amendment 2).
      if (decision.policyDigest !== scoped.manifest.policyDigest) {
        return `${where}: the decision names policy ${decision.policyDigest}, the manifest ${scoped.manifest.policyDigest}`;
      }
      if (decision.workspaceId !== scoped.manifest.workspace.id) {
        return `${where}: the decision names workspace ${decision.workspaceId}, the manifest ${scoped.manifest.workspace.id}`;
      }
      if (decision.groundingRevision !== scoped.manifest.groundingRevision) {
        return `${where}: the decision names revision ${decision.groundingRevision}, the manifest ${scoped.manifest.groundingRevision}`;
      }
    }
    return null;
  } finally {
    discard(root);
  }
}

// ─── (c) the state machine ───────────────────────────────────────────────────

/** Recursive frozenness, reported by path so a counterexample names the field. */
function findUnfrozen(value: unknown, path: string): string | null {
  if (typeof value !== "object" || value === null) return null;
  if (!Object.isFrozen(value)) return `${path} is not frozen`;
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      const found = findUnfrozen(value[index], `${path}[${index}]`);
      if (found !== null) return found;
    }
    return null;
  }
  for (const [key, held] of Object.entries(value as Record<string, unknown>)) {
    const found = findUnfrozen(held, `${path}.${key}`);
    if (found !== null) return found;
  }
  return null;
}

/**
 * The §1.4 minimum, field for field: the record validates at core's own
 * boundary, carries exactly the declared fields, binds the policy, the
 * workspace and the revision it was decided under (amendment 2), and names the
 * principal who asked.
 */
function auditGap(record: AuditRecord, manifest: ProtectedManifest, index: number): string | null {
  const where = `audit record ${index} (${record.kind})`;

  const outcome = validateAuditRecord(record);
  if (!outcome.ok) return `${where} is not a well-formed record: ${renderIssues(outcome.errors)}`;

  const fields = Object.keys(record).sort().join(",");
  const declared = [...AUDIT_FIELDS].sort().join(",");
  if (fields !== declared) return `${where} carries fields [${fields}], not the §1.4 [${declared}]`;

  if (record.timestamp !== CLOCK.now()) {
    return `${where} did not take its timestamp from the injected clock: ${record.timestamp}`;
  }
  if (record.policyDigest !== manifest.policyDigest) {
    return `${where} names policy ${JSON.stringify(record.policyDigest)}, not ${manifest.policyDigest}`;
  }
  if (record.workspaceIdentity !== manifest.workspace.id) {
    return `${where} names workspace ${JSON.stringify(record.workspaceIdentity)}, not ${manifest.workspace.id}`;
  }
  if (record.groundingRevision !== manifest.groundingRevision) {
    return `${where} names revision ${JSON.stringify(record.groundingRevision)}, not ${manifest.groundingRevision}`;
  }
  if (record.canonicalResourceDecision.length === 0) {
    return `${where} records no canonical resource decision`;
  }
  if (record.enforcement !== ADVISORY) {
    return `${where} is stamped ${JSON.stringify(record.enforcement)}, not "advisory"`;
  }
  if (record.shadowed !== false) return `${where} is marked shadowed outside HARK_SHADOW`;
  if (
    record.principalContext.principal !== PRINCIPAL.principal ||
    record.principalContext.tool !== PRINCIPAL.tool
  ) {
    return `${where} names principal ${JSON.stringify(record.principalContext)}, not the grounding principal`;
  }
  return null;
}

/**
 * §5.2 (c): the authority-model §2 state machine has no shortcuts.
 *
 * Six things are asked, in the order the machine runs. An inert template is
 * inert — it exposes nothing but its `paper` and refuses to decide (HK001). A
 * workspace that cannot be authenticated yields no authority and is audited as
 * a denial (HK005): a path string is never a capability. An unresolved neutral
 * element is refused *before* the broker is consulted (HK003), so no plan is
 * ever computed for a policy its author has not finished writing. A grounded
 * scope carries exactly `{manifest, allows, explain}` — no mutator, no
 * composition method (pin 4, invariant 3) — and its manifest is deep-frozen and
 * rejects mutation. Every grounding and every decision appends exactly one
 * fully bound record, in order (§6). And a re-grounding moves the workspace
 * forward, so the earlier manifest is stale from that moment on (§2.2.5).
 */
export function checkStateMachine(): string | null {
  const { root } = materializeSkeleton();
  try {
    // 1. An inert template is inert.
    for (const name of templateNames()) {
      const template = buildTemplate(name);
      const keys = Object.keys(template).sort().join(",");
      if (keys !== "paper") {
        return `template ${name} exposes [${keys}] — an inert template carries nothing but its paper`;
      }
      const thrown = thrownBy(() => templateAllows(template));
      if (thrown === null || thrown.code !== "HK001") {
        return `template ${name} answered an authority question without ground()`;
      }
    }

    // 2. A spelled path is not a capability.
    const unauthenticated = session();
    const missing = groundOn(buildTemplate("read-src"), join(root, "no-such-workspace"), unauthenticated);
    if (missing.ok) {
      return "ground() granted authority over a workspace that could not be authenticated";
    }
    if (!hasCode(missing.errors, "HK005")) {
      return `an unauthenticated workspace was refused with ${renderIssues(missing.errors)}, not HK005`;
    }
    if (!unauthenticated.sink.records.some((record) => record.kind === "grounding-denied")) {
      return "a refused grounding left no grounding-denied record";
    }

    // 3. Fail-closed finalization: the placeholder never reaches the broker.
    const unfinished = session();
    const neutral = groundOn(buildTemplate("neutral-composed"), root, unfinished);
    if (neutral.ok) {
      return "ground() granted authority to a template still carrying the neutral element";
    }
    if (!hasCode(neutral.errors, "HK003")) {
      return `an unresolved neutral element was refused with ${renderIssues(neutral.errors)}, not HK003`;
    }
    if (!unfinished.sink.records.every((record) => record.kind === "grounding-denied")) {
      return "grounding an unresolved neutral element recorded something other than a denial";
    }

    // 4. The one authority transition.
    const live = session();
    const outcome = groundOn(buildTemplate("builder"), root, live);
    if (!outcome.ok) return `grounding builder against the skeleton failed: ${renderIssues(outcome.errors)}`;
    const scoped = outcome.scope;

    if (!Object.isFrozen(scoped)) return "the grounded scope is not frozen";
    const surface = Object.keys(scoped).sort().join(",");
    if (surface !== GROUNDED_SURFACE) {
      return `a grounded scope exposes [${surface}], not [${GROUNDED_SURFACE}] — §1.3 declares no mutator`;
    }

    const manifest = scoped.manifest;
    const unfrozen = findUnfrozen(manifest, "manifest");
    if (unfrozen !== null) return unfrozen;

    const digestBefore = manifest.policyDigest;
    thrownBy(() => {
      (manifest as { policyDigest: string }).policyDigest = "tampered";
    });
    if (manifest.policyDigest !== digestBefore) return "the manifest accepted a field mutation";

    const decisionsBefore = manifest.plan.decisions.length;
    thrownBy(() => (manifest.plan.decisions as { push(value: unknown): number }).push({ path: "x", access: "write" }));
    if (manifest.plan.decisions.length !== decisionsBefore) {
      return "the grounding plan accepted an appended decision";
    }

    // 5. Every grounding and every decision is audited, completely and in order.
    const actions = decisionTableFixture()
      .rows.filter((row) => row.template === "builder")
      .map((row) => row.action);
    for (const action of actions) scoped.allows(action);

    const records = live.sink.records;
    const expected = 1 + actions.length;
    if (records.length !== expected) {
      return `expected ${expected} audit records (1 grounding + ${actions.length} decisions), got ${records.length}`;
    }
    if (records[0]!.kind !== "grounding") {
      return `the authority transition was audited as ${records[0]!.kind}, not grounding`;
    }
    for (let index = 1; index < records.length; index += 1) {
      if (records[index]!.kind !== "decision") {
        return `audit record ${index} is a ${records[index]!.kind}, not a decision`;
      }
    }
    for (let index = 0; index < records.length; index += 1) {
      const gap = auditGap(records[index]!, manifest, index);
      if (gap !== null) return gap;
    }

    // 6. Re-grounding, not mutation: the earlier revision goes stale.
    const again = groundOn(buildTemplate("builder"), root, live);
    if (!again.ok) return `re-grounding builder failed: ${renderIssues(again.errors)}`;
    if (again.scope.manifest.groundingRevision === manifest.groundingRevision) {
      return `re-grounding reused revision ${manifest.groundingRevision}`;
    }
    if (live.broker.isCurrent(manifest.workspace.id, manifest.groundingRevision)) {
      return `the manifest at revision ${manifest.groundingRevision} is still current after re-grounding`;
    }
    if (!live.broker.isCurrent(again.scope.manifest.workspace.id, again.scope.manifest.groundingRevision)) {
      return "the newest manifest is not the current revision";
    }
    return null;
  } finally {
    discard(root);
  }
}

// ─── (d) advisory labeling ───────────────────────────────────────────────────

interface HarkRun {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/**
 * Runs `hark` as the bin it is (§2.5), with `SOVERAIN_HOME` pointed at a
 * scratch directory so the audit trail this suite writes is its own and never
 * `~/.hark` (§6 note 1). `GIT_*` is dropped for the same reason the repo-wide
 * preload drops it: a hook-run test inherits an absolute `GIT_DIR`.
 */
function runHark(args: readonly string[], home: string): HarkRun {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined || key.startsWith("GIT_")) continue;
    env[key] = value;
  }
  env["SOVERAIN_HOME"] = home;

  const run = spawnSync(process.execPath, [HARK_CLI, ...args], {
    env,
    encoding: "utf8",
    cwd: fileURLToPath(REPO_ROOT),
    timeout: 120_000,
  });
  return { status: run.status, stdout: run.stdout ?? "", stderr: run.stderr ?? "" };
}

/**
 * §2.4.4: the banner opens hark's human output, and `--json` carries the same
 * claim in its `enforcement` field instead, because a machine reader parses a
 * document rather than a page.
 */
function checkBanner(root: string): string | null {
  const home = mkdtempSync(join(tmpdir(), "harkness-home-"));
  try {
    const human = runHark(["ground", BUILDER_MODULE, "--workspace", root], home);
    if (human.status !== 0) {
      return `hark ground exited ${String(human.status)}: ${(human.stderr || human.stdout).trim()}`;
    }
    const opening = human.stdout.split("\n")[0];
    if (opening !== HARK_BANNER) {
      return `hark's human output opens with ${JSON.stringify(opening)}, not the pinned banner ${JSON.stringify(HARK_BANNER)}`;
    }

    const machine = runHark(["ground", BUILDER_MODULE, "--workspace", root, "--json"], home);
    if (machine.status !== 0) {
      return `hark ground --json exited ${String(machine.status)}: ${(machine.stderr || machine.stdout).trim()}`;
    }
    let report: { readonly enforcement?: unknown };
    try {
      report = JSON.parse(machine.stdout) as { readonly enforcement?: unknown };
    } catch {
      return `hark ground --json did not emit one JSON document: ${machine.stdout.trim()}`;
    }
    if (report.enforcement !== ADVISORY) {
      return `hark ground --json reported enforcement ${JSON.stringify(report.enforcement)}, not "advisory"`;
    }
    return null;
  } finally {
    discard(home);
  }
}

/**
 * §5.2 (d): M3 labels what it is. Every decision, every manifest and every
 * audit record is stamped `"advisory"` and unshadowed, and the CLI says so on
 * its first line before it says anything else.
 *
 * This is not cosmetics. Advisory enforcement decides and records; it does not
 * contain. A reader who is not told that will read a denial as a stop
 * (authority-model §3), so the stamp and the banner are part of the contract
 * rather than part of the presentation.
 */
export function checkAdvisoryLabeling(): string | null {
  const { root } = materializeSkeleton();
  try {
    const active = session();
    const grounded = new Map<string, GroundedScope>();

    for (const row of decisionTableFixture().rows) {
      let scoped = grounded.get(row.template);
      if (scoped === undefined) {
        const outcome = groundOn(buildTemplate(row.template), root, active);
        if (!outcome.ok) {
          return `grounding ${row.template} against the skeleton failed: ${renderIssues(outcome.errors)}`;
        }
        scoped = outcome.scope;
        grounded.set(row.template, scoped);
        if (scoped.manifest.enforcement !== ADVISORY) {
          return `the ${row.template} manifest is stamped ${JSON.stringify(scoped.manifest.enforcement)}, not "advisory"`;
        }
      }

      const where = `${row.template} ${row.action.operation} ${row.action.resource}`;
      const decision = scoped.allows(row.action);
      if (decision.enforcement !== ADVISORY) {
        return `${where}: the decision is stamped ${JSON.stringify(decision.enforcement)}, not "advisory"`;
      }
      if (decision.shadowed !== false) {
        return `${where}: the decision is marked shadowed outside HARK_SHADOW`;
      }

      const explained = scoped.explain(row.action);
      if (explained.decision.enforcement !== ADVISORY) {
        return `${where}: explain() reported enforcement ${JSON.stringify(explained.decision.enforcement)}`;
      }
    }

    for (const record of active.sink.records) {
      if (record.enforcement !== ADVISORY || record.shadowed !== false) {
        return `an audit record is stamped ${JSON.stringify(record.enforcement)}${record.shadowed ? " and shadowed" : ""}`;
      }
    }

    return checkBanner(root);
  } finally {
    discard(root);
  }
}

// ─── (e) representability and plan stability ─────────────────────────────────

/**
 * §5.2 (e): reject, never approximate — and seal what is accepted.
 *
 * The three unrepresentable templates are refused with HK006 in advisory mode
 * exactly as M12's native broker will refuse them, so both modes accept the
 * same policy set and the parity suite has no drift to explain (§2.1 pin 3).
 * The violation *kinds* are compared against the fixture's own `expect` block,
 * because "rejected" is not enough: `ext-write` and `pattern-write` are refused
 * for materially different reasons and a checker that conflated them would let
 * the classification rot.
 *
 * The representable ones are grounded three times — twice against one workspace
 * and once against an independently materialized copy of the same skeleton —
 * and must seal to the same `planDigest` every time. Two groundings prove the
 * digest does not drift; the second workspace proves it names the *plan* rather
 * than the temp path it happened to be computed in (§1.5.4).
 */
export function checkRepresentability(): string | null {
  const primary = materializeSkeleton();
  const replica = materializeSkeleton();
  try {
    for (const [name, descriptor] of Object.entries(templatesFixture().templates)) {
      const template = buildTemplate(name);

      const report = validateRepresentable(template.paper as never) as RepresentabilityReport;
      if (report.ok !== descriptor.expect.representable) {
        return `${name}: templates.json expects representable=${descriptor.expect.representable}, validateRepresentable says ${report.ok}`;
      }
      const kinds = [...new Set(report.violations.map((violation) => violation.kind))].sort().join(",");
      const expectedKinds = [...descriptor.expect.violationKinds].sort().join(",");
      if (kinds !== expectedKinds) {
        return `${name}: violation kinds [${kinds}], expected [${expectedKinds}]`;
      }

      const active = session();
      const outcome = groundOn(template, primary.root, active);

      if (!descriptor.expect.representable) {
        if (outcome.ok) {
          return `${name} grounded despite being outside the Landlock-representable subset`;
        }
        if (!hasCode(outcome.errors, "HK006")) {
          return `${name} was refused with ${renderIssues(outcome.errors)}, not HK006`;
        }
        continue;
      }

      const groundError = descriptor.expect.groundError;
      if (groundError !== undefined) {
        if (outcome.ok) return `${name} grounded despite expecting ${groundError}`;
        if (!hasCode(outcome.errors, groundError)) {
          return `${name} was refused with ${renderIssues(outcome.errors)}, not ${groundError}`;
        }
        continue;
      }

      if (!outcome.ok) return `${name} failed to ground: ${renderIssues(outcome.errors)}`;
      const sealed = outcome.scope.manifest.plan.planDigest;
      if (!SHA256_HEX.test(sealed)) {
        return `${name}: planDigest ${JSON.stringify(sealed)} is not 64 lowercase hex characters`;
      }

      const again = groundOn(template, primary.root, active);
      if (!again.ok) return `${name} failed to re-ground: ${renderIssues(again.errors)}`;
      if (again.scope.manifest.plan.planDigest !== sealed) {
        return `${name}: planDigest drifted across re-grounding (${sealed} → ${again.scope.manifest.plan.planDigest})`;
      }
      if (again.scope.manifest.policyDigest !== outcome.scope.manifest.policyDigest) {
        return `${name}: policyDigest is not a pure function of the template`;
      }

      const elsewhere = groundOn(template, replica.root, session());
      if (!elsewhere.ok) {
        return `${name} failed to ground against a second copy of the skeleton: ${renderIssues(elsewhere.errors)}`;
      }
      if (elsewhere.scope.manifest.plan.planDigest !== sealed) {
        return `${name}: planDigest depends on the workspace path (${sealed} → ${elsewhere.scope.manifest.plan.planDigest})`;
      }
    }
    return null;
  } finally {
    discard(primary.root);
    discard(replica.root);
  }
}
