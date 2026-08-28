/**
 * W6 — the conformance parity harness. Identical advisory-vs-native verdicts,
 * asserted at the RIGHT grain.
 *
 * Contract: plans/phase0-wall-contract.rn §2 `^parity` — two legs, boolean-
 * outcome + digest grain only, never "EACCES == reason string" (a category
 * error that would pass vacuously); §4 row W6; §6 acceptance ("conformance is
 * identical advisory-vs-enforced … digest parity (leg 1) and outcome parity
 * (leg 2) green"). Reads the frozen conformance fixtures by name through
 * `conformance/fixtures-m3.ts` (`HARKNESS_WORKSPACE_SKELETON`,
 * `HARKNESS_TEMPLATES`, `HARKNESS_DECISION_TABLE`), never editing them.
 *
 * {<Leg 1 — DIGEST parity. For every representable template fixture, TS
 * `compileTemplate` + `planFromUniverse` (through a real `LocalBroker`'s
 * enumeration) yield `policyDigest` and `planDigest`; `harkd ground` over the
 * same template + workspace re-decodes, re-enumerates, and re-plans
 * independently, emitting a spec whose `planDigest` must equal the TS one —
 * proving the two authorities agree on WHAT was granted. The TS half runs
 * everywhere; the harkd comparison skips `requires-landlock` when the tools are
 * absent. There is no TS Landlock-ruleset compiler (it is Rust-only, frozen by
 * golden vectors), so `specDigest` is NOT compared from TS — omitted honestly
 * rather than faked. ^decision ^invariant>}
 *
 * {<Leg 2 — OUTCOME parity. For every decision-table row naming a real fs
 * operation, the advisory `decision.allowed` (via TS `ground()`/`scope.allows`
 * over a `LocalBroker`, the `grounding-contract.ts` idiom) equals the native
 * enforced outcome (the static child attempts that op under the launcher;
 * success ⇔ allowed). Identity is asserted at the BOOLEAN-outcome grain only.
 * Rows whose expectation is a reason-taxonomy denial — `symlink-denied`,
 * `unknown-resource`, `invalid-action`, `unknown-operation` — are advisory-only:
 * the kernel returns just allow/deny and those reasons are the decision's
 * EXPLANATION, so those rows are asserted advisory-side but their OS outcome is
 * NOT compared (only `rule-allow`/`rule-deny` rows over real materializable fs
 * ops are). ^decision ^parity ^hazard>}
 *
 * {<The native leg-2 template is the conformance template OR'd with a
 * `proc.exec` grant on the static child, so harkd's `add_exec_rules` grants the
 * child `execute`+`read_file` and the launcher can exec it after
 * `restrict_self`. That added disjunct changes no fs decision (`proc.exec` never
 * enters `planFromUniverse`'s per-file access), so the native outcome is
 * compared against the advisory decision of the UNAUGMENTED conformance
 * template — apples to apples on the fs grants the row exercises. ^why>}
 *
 * Hermetic: every workspace is an `mkdtemp` scratch tree, discarded in
 * `finally`. Nothing here reads or writes the development repo, `~/.renown`,
 * `~/.hark`, or the network.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  andScope,
  compileTemplate,
  ground,
  memorySink,
  neutralScope,
  orScope,
  scope,
} from "../../harkness-core/src/index.ts";
import type {
  Clock,
  GroundedScope,
  PrincipalContext,
  ProposedAction,
  Rule,
  ScopeTemplate,
} from "../../harkness-core/src/index.ts";
import { LocalBroker, planFromUniverse } from "../../harkness-run/src/index.ts";

import {
  HARKNESS_DECISION_TABLE,
  HARKNESS_TEMPLATES,
  HARKNESS_WORKSPACE_SKELETON,
} from "../../../conformance/fixtures-m3.ts";
import {
  CHILD_BASENAME,
  compileNativeChild,
  groundViaHarkd,
  runNativeLauncher,
} from "./battery-native.ts";
import type { NativeTools } from "./battery-native.ts";

// ─── fixed context (mirrors grounding-contract.ts) ───────────────────────────

const CLOCK: Clock = { now: () => "2026-07-27T00:00:00Z" };
const PRINCIPAL: PrincipalContext = { principal: "w6-parity", tool: "harkness-native/parity.ts" };
const REVISION = "w6-parity";

// ─── fixture shapes (as the JSON spells them) ────────────────────────────────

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
interface TemplateAtom {
  readonly noun: string;
  readonly guidance: string;
  readonly operations: readonly string[];
  readonly resources: Rule;
}
interface TemplateDescriptor {
  readonly atoms: readonly TemplateAtom[];
  readonly andNeutral: boolean;
  readonly expect: {
    readonly representable: boolean;
    readonly violationKinds: readonly string[];
    readonly groundError?: string;
  };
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

function templatesFixture(): TemplatesFixture {
  return readJson<TemplatesFixture>(HARKNESS_TEMPLATES);
}
function skeletonFixture(): SkeletonFixture {
  return readJson<SkeletonFixture>(HARKNESS_WORKSPACE_SKELETON);
}
function decisionTableFixture(): DecisionTableFixture {
  return readJson<DecisionTableFixture>(HARKNESS_DECISION_TABLE);
}

// ─── materialization + template construction ─────────────────────────────────

/** Builds the workspace skeleton into a fresh temp directory (grounding-contract idiom). */
function materializeSkeleton(): { root: string; cleanup: () => void } {
  const fixture = skeletonFixture();
  const root = mkdtempSync(join(tmpdir(), "w6-parity-skeleton-"));
  for (const directory of fixture.directories) mkdirSync(join(root, directory), { recursive: true });
  for (const file of fixture.files) {
    const target = join(root, file.path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, file.contents, "utf8");
  }
  for (const link of fixture.symlinks) symlinkSync(link.target, join(root, link.path));
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

/** Folds one templates.json descriptor into a working `ScopeTemplate`. */
function buildConformanceTemplate(name: string): ScopeTemplate {
  const descriptor = templatesFixture().templates[name];
  if (descriptor === undefined) throw new Error(`templates.json declares no template ${JSON.stringify(name)}`);
  const atoms = descriptor.atoms.map((atom) =>
    scope({
      noun: atom.noun,
      guidance: atom.guidance,
      operations: atom.operations,
      resources: atom.resources,
    }),
  );
  const first = atoms[0];
  if (first === undefined) throw new Error(`template ${JSON.stringify(name)} declares no atoms`);
  const folded = atoms.slice(1).reduce((left, right) => orScope(left, right), first);
  return descriptor.andNeutral ? andScope(folded, neutralScope) : folded;
}

/** The conformance template OR'd with a `proc.exec` grant on the static child. */
function augmentWithExec(template: ScopeTemplate): ScopeTemplate {
  const execGrant = scope({
    noun: "parity-exec",
    guidance: "W6 native: the static child the launcher execs after restrict_self.",
    operations: ["proc.exec"],
    resources: { op: "eq", field: "resource", value: CHILD_BASENAME },
  });
  return orScope(template, execGrant);
}

/** The templates leg 1 measures: representable and not refused at grounding. */
function digestTemplateNames(): readonly string[] {
  return Object.entries(templatesFixture().templates)
    .filter(([, descriptor]) => descriptor.expect.representable && descriptor.expect.groundError === undefined)
    .map(([name]) => name);
}

// ─── leg 1 — DIGEST parity ───────────────────────────────────────────────────

export interface DigestParityRow {
  readonly template: string;
  readonly tsPolicyDigest: string;
  readonly tsPlanDigest: string;
  /** harkd's independently-computed planDigest, or `null` when tools absent. */
  readonly harkdPlanDigest: string | null;
  /** Whether harkd's planDigest equals the TS one, or `null` when not compared. */
  readonly planParity: boolean | null;
}

export interface Leg1Report {
  readonly tsComputed: boolean;
  readonly harkdCompared: boolean;
  /** Overall planDigest parity across all rows, or `null` when the native half skipped. */
  readonly parity: boolean | null;
  readonly rows: readonly DigestParityRow[];
  /** A counterexample when parity is false; `null` when it holds or the native half skipped. */
  readonly counterexample: string | null;
  readonly skip: string | null;
}

/** The spec JSON `harkd ground --emit-spec` writes carries `planDigest`. */
function harkdPlanDigestOf(specPath: string): string {
  const spec = JSON.parse(readFileSync(specPath, "utf8")) as { planDigest?: unknown };
  if (typeof spec.planDigest !== "string") {
    throw new Error(`harkd spec at ${specPath} has no string planDigest`);
  }
  return spec.planDigest;
}

/**
 * Leg 1. The TS half (policy + plan digests) runs everywhere; the harkd
 * comparison runs only when `tools` is non-null, and is skipped
 * `requires-landlock` otherwise.
 */
export function digestParityLeg1(tools: NativeTools | null): Leg1Report {
  const rows: DigestParityRow[] = [];
  let counterexample: string | null = null;

  for (const name of digestTemplateNames()) {
    const template = buildConformanceTemplate(name);
    const policyDigest = compileTemplate(template).digest;

    const { root, cleanup } = materializeSkeleton();
    try {
      const broker = new LocalBroker({ clock: CLOCK, sink: memorySink() });
      const authenticated = broker.authenticateWorkspace({ root });
      if (!authenticated.ok) throw new Error(`workspace authentication failed for ${name}`);
      const enumerated = broker.enumerateUniverse(authenticated.workspace);
      if (!enumerated.ok) throw new Error(`universe enumeration failed for ${name}`);
      const tsPlanDigest = planFromUniverse(template.paper, enumerated.universe).planDigest;

      let harkdDigest: string | null = null;
      let planParity: boolean | null = null;
      if (tools !== null) {
        const specPath = groundViaHarkd(tools, root, compileTemplate(template).canonical);
        harkdDigest = harkdPlanDigestOf(specPath);
        planParity = harkdDigest === tsPlanDigest;
        if (!planParity && counterexample === null) {
          counterexample = `${name}: harkd planDigest ${harkdDigest} != TS planDigest ${tsPlanDigest}`;
        }
      }

      rows.push(
        Object.freeze({
          template: name,
          tsPolicyDigest: policyDigest,
          tsPlanDigest,
          harkdPlanDigest: harkdDigest,
          planParity,
        }),
      );
    } finally {
      cleanup();
    }
  }

  const harkdCompared = tools !== null;
  return Object.freeze({
    tsComputed: true,
    harkdCompared,
    parity: harkdCompared ? rows.every((row) => row.planParity === true) : null,
    rows: Object.freeze(rows),
    counterexample,
    skip: harkdCompared ? null : "requires-landlock",
  });
}

// ─── leg 2 — OUTCOME parity ──────────────────────────────────────────────────

const FS_OPERATIONS: ReadonlySet<string> = new Set(["fs.read", "fs.write", "fs.create", "fs.list"]);
const CHILD_MODE: Readonly<Record<string, string>> = Object.freeze({
  "fs.read": "cat",
  "fs.write": "write",
  "fs.create": "create",
  "fs.list": "list",
});

/**
 * OS-comparable rows: a real fs operation whose expectation is an actual grant
 * decision (`rule-allow`/`rule-deny`), so the kernel's allow/deny is a genuine
 * Landlock verdict rather than a `symlink-denied`/`unknown-resource`/
 * `invalid-action`/`unknown-operation` reason-taxonomy denial.
 */
function isOsComparable(row: DecisionRow): boolean {
  return (
    FS_OPERATIONS.has(row.action.operation) &&
    (row.expect.reason === "rule-allow" || row.expect.reason === "rule-deny")
  );
}

export interface OutcomeParityRow {
  readonly template: string;
  readonly action: ProposedAction;
  readonly advisoryAllowed: boolean;
  /** Did the launcher child's real OS attempt succeed, or `null` when not compared? */
  readonly nativeSucceeded: boolean | null;
  readonly parity: boolean | null;
}

export interface Leg2Report {
  readonly advisoryOk: boolean;
  readonly advisoryCounterexample: string | null;
  readonly nativeCompared: boolean;
  /** Overall boolean-outcome parity, or `null` when the native half skipped. */
  readonly parity: boolean | null;
  readonly parityCounterexample: string | null;
  readonly rowsCompared: number;
  readonly rows: readonly OutcomeParityRow[];
  readonly skip: string | null;
}

/**
 * Leg 2. The advisory pass (every row, every reason) runs everywhere and is the
 * §5.2(b) fail-closed table re-driven here; the native OS comparison
 * (OS-comparable rows only) runs when `tools` is non-null, and is skipped
 * `requires-landlock` otherwise.
 */
export function outcomeParityLeg2(tools: NativeTools | null): Leg2Report {
  const rows = decisionTableFixture().rows;
  const { root, cleanup } = materializeSkeleton();

  const outcomeRows: OutcomeParityRow[] = [];
  let advisoryCounterexample: string | null = null;
  let parityCounterexample: string | null = null;
  let rowsCompared = 0;

  try {
    // Advisory arm — grounded once per template over the plain skeleton, reused
    // across its rows (a scope is a snapshot; re-grounding per row would hide
    // any dependence on the snapshot).
    const advisory = new LocalBroker({ clock: CLOCK, sink: memorySink() });
    const advisoryScopes = new Map<string, GroundedScope>();
    const groundAdvisory = (name: string): GroundedScope => {
      const held = advisoryScopes.get(name);
      if (held !== undefined) return held;
      const outcome = ground(buildConformanceTemplate(name), { root }, advisory, {
        clock: CLOCK,
        sink: memorySink(),
        principal: PRINCIPAL,
      });
      if (!outcome.ok) {
        throw new Error(
          `grounding ${name} against the skeleton failed: ${outcome.errors
            .map((issue) => `${issue.code}: ${issue.message}`)
            .join("; ")}`,
        );
      }
      advisoryScopes.set(name, outcome.scope);
      return outcome.scope;
    };

    const advisoryAllowed = new Map<DecisionRow, boolean>();
    for (const row of rows) {
      const decision = groundAdvisory(row.template).allows(row.action);
      advisoryAllowed.set(row, decision.allowed);
      const where = `${row.template} ${row.action.operation} ${row.action.resource}`;
      if (
        advisoryCounterexample === null &&
        (decision.allowed !== row.expect.allowed || decision.reason !== row.expect.reason)
      ) {
        advisoryCounterexample = `${where}: advisory expected ${
          row.expect.allowed ? "allow" : "deny"
        }/${row.expect.reason}, got ${decision.allowed ? "allow" : "deny"}/${decision.reason}`;
      }
    }

    // Native arm — augmented templates grounded through harkd once each over the
    // child-bearing workspace; the launcher runs the child per OS-comparable row.
    if (tools !== null) {
      const child = compileNativeChild(root, tools.cc);
      const specByTemplate = new Map<string, { specPath: string; policyDigest: string }>();
      const groundNative = (name: string): { specPath: string; policyDigest: string } => {
        const held = specByTemplate.get(name);
        if (held !== undefined) return held;
        const augmented = augmentWithExec(buildConformanceTemplate(name));
        const compiled = compileTemplate(augmented);
        const specPath = groundViaHarkd(tools, root, compiled.canonical);
        const record = { specPath, policyDigest: compiled.digest };
        specByTemplate.set(name, record);
        return record;
      };

      for (const row of rows) {
        if (!isOsComparable(row)) {
          outcomeRows.push(
            Object.freeze({
              template: row.template,
              action: row.action,
              advisoryAllowed: advisoryAllowed.get(row)!,
              nativeSucceeded: null,
              parity: null,
            }),
          );
          continue;
        }
        const { specPath, policyDigest } = groundNative(row.template);
        const mode = CHILD_MODE[row.action.operation]!;
        const run = runNativeLauncher(
          tools,
          root,
          specPath,
          policyDigest,
          child,
          [mode, row.action.resource],
          false,
        );
        if (run.exitCode === 125) {
          throw new Error(
            `launcher refused row ${row.template} ${row.action.operation} ${row.action.resource}: ${run.stderr}`,
          );
        }
        const nativeSucceeded = run.exitCode === 0;
        const advisoryOutcome = advisoryAllowed.get(row)!;
        const parity = nativeSucceeded === advisoryOutcome;
        rowsCompared += 1;
        if (!parity && parityCounterexample === null) {
          parityCounterexample = `${row.template} ${row.action.operation} ${row.action.resource}: advisory ${
            advisoryOutcome ? "allow" : "deny"
          }, native ${nativeSucceeded ? "succeeded" : `failed(exit ${String(run.exitCode)})`}`;
        }
        outcomeRows.push(
          Object.freeze({
            template: row.template,
            action: row.action,
            advisoryAllowed: advisoryOutcome,
            nativeSucceeded,
            parity,
          }),
        );
      }
    } else {
      for (const row of rows) {
        outcomeRows.push(
          Object.freeze({
            template: row.template,
            action: row.action,
            advisoryAllowed: advisoryAllowed.get(row)!,
            nativeSucceeded: null,
            parity: null,
          }),
        );
      }
    }
  } finally {
    cleanup();
  }

  const nativeCompared = tools !== null;
  return Object.freeze({
    advisoryOk: advisoryCounterexample === null,
    advisoryCounterexample,
    nativeCompared,
    parity: nativeCompared ? parityCounterexample === null : null,
    parityCounterexample,
    rowsCompared,
    rows: Object.freeze(outcomeRows),
    skip: nativeCompared ? null : "requires-landlock",
  });
}
