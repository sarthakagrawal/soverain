/**
 * The ten composition invariants, row by row.
 *
 * Contract: specs/contracts/m3-interfaces.md §3 — the ten-row table is binding
 * and each row names its own conformance oracle; this module implements exactly
 * those oracles and nothing broader. Also §1.2 (the template algebra), §1.3 (the
 * authority transition and the compiled `Definition`), §1.5 (determinism), §2.2
 * (the real broker) and §5.2 (this suite additionally owns `checkpoints/m3-demo.sh`
 * and `conformance/node-smoke-m3.mjs`).
 * Normative: authority-model-1.0 §7 (the ten invariants as v1 requirements),
 * §4.2 (composition can only narrow — no soft escalation) and §4.4 (fail-closed
 * finalization). architecture.md §2.3 discrepancy 10 fixes row 5 as the
 * **negative** boundary until `@soverain/soverain-lifts` lands at M6: the row
 * asserts that no lift exists in harkness, not that one works.
 *
 * Four habits shape everything below.
 *
 * **Checkers, not assertions.** `checkInvariant(row)` returns `null` when the
 * row holds and a counterexample string when it does not, so the flat suite
 * reads one value per row with one `expect` and a failure arrives as *data*
 * naming the action, the export or the clause that broke. Nothing here imports
 * `bun:test`, and row 2 runs its own `fast-check` property internally —
 * catching the shrunk counterexample into the returned string rather than
 * letting a property failure escape as a thrown assertion.
 *
 * **The real broker, never a stub.** Every grounded decision below comes from
 * `ground()` over a `LocalBroker` against a materialized workspace. A stub
 * broker would let this suite agree with an implementation that grants
 * authority the OS would never hand out, and the same rows must pass unchanged
 * against M12's native broker — where only the `enforcement` label and the OS
 * effect may differ.
 *
 * **Surfaces are swept from the source, not from a list kept here.** Rows 5, 8
 * and 9 ask what the two packages *export*, so they harvest the names from each
 * package's `src/index.ts` (following its star re-exports) and union them with
 * the runtime keys of the imported namespace. A type-only lift would be
 * invisible to `Object.keys` alone; a list transcribed into this file would
 * agree with itself forever.
 *
 * **Hermetic.** Workspaces are `mkdtemp` scratch trees built from the §5.1
 * skeleton and removed again; audit goes to `memorySink()`. Nothing here reads
 * or writes the development repo, `~/.hark`, `~/.renown`, or the network.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import fc from "fast-check";

import * as CORE from "../../packages/harkness-core/src/index.ts";
import {
  KNOWN_OPERATIONS,
  andScope,
  compileTemplate,
  excludeScope,
  ground,
  matches,
  memorySink,
  neutralScope,
  orScope,
  scope,
  templateAllows,
} from "../../packages/harkness-core/src/index.ts";
import type {
  AuditRecord,
  AuditSink,
  Clock,
  FormAtom,
  FormExpr,
  GroundOutcome,
  GroundedScope,
  HkIssue,
  PrincipalContext,
  ProposedAction,
  Rule,
  ScopeExplanation,
  ScopeTemplate,
} from "../../packages/harkness-core/src/index.ts";
import * as RUN from "../../packages/harkness-run/src/index.ts";
import { LocalBroker } from "../../packages/harkness-run/src/index.ts";
import { decodeDefinition } from "../../packages/soverain-ir/src/index.ts";
import type { Definition } from "../../packages/soverain-ir/src/index.ts";

import { HARKNESS_TEMPLATES, HARKNESS_WORKSPACE_SKELETON } from "../fixtures-m3.ts";

// ─── repo-relative locations this module reads ───────────────────────────────

const REPO_ROOT = new URL("../../", import.meta.url);

/** The two package source roots the §3 export sweeps (rows 5, 8, 9) walk. */
const PACKAGE_SOURCES: readonly { readonly name: string; readonly dir: string }[] = [
  { name: "@soverain/harkness-core", dir: fileURLToPath(new URL("packages/harkness-core/src/", REPO_ROOT)) },
  { name: "@soverain/harkness-run", dir: fileURLToPath(new URL("packages/harkness-run/src/", REPO_ROOT)) },
];

// ─── pinned constants ────────────────────────────────────────────────────────

/** Fixed, so nothing a row compares depends on when the suite ran (§1.5.1). */
const CLOCK: Clock = { now: () => "2026-07-27T00:00:00Z" };

/** Two principals, so "the same template, two askers" is a real comparison (rows 1, 10). */
const PRINCIPAL_A: PrincipalContext = { principal: "alice", tool: "composition-invariants" };
const PRINCIPAL_B: PrincipalContext = { principal: "bob", tool: "composition-invariants" };

/** The whole surface of a grounded scope (§1.3): no mutator, no composition method. */
const GROUNDED_SURFACE = "allows,explain,manifest";

/** A `ScopeTemplate` is its `Paper` and nothing else (§1.1) — no principal rides along. */
const TEMPLATE_SURFACE = "paper";

/** The kernel form ops. `then` is a sprint-sort IR op and is not among them (row 8). */
const FORM_OPS: ReadonlySet<string> = new Set(["atom", "all", "any", "not"]);

/**
 * The actions every "do these two scopes enforce identically?" comparison runs.
 *
 * Chosen to touch each branch of the §1.3.3 decision order at least once —
 * universe reads and writes, a listing, a symlink, an escaping path, an unknown
 * operation, an external command, creation inside and outside a `writeSubtrees`
 * grant — so two profiles that agree here agree about the decision procedure
 * rather than about one lucky row.
 */
const BATTERY: readonly ProposedAction[] = Object.freeze([
  { operation: "fs.read", resource: "src/app.ts" },
  { operation: "fs.read", resource: "src/lib/util.ts" },
  { operation: "fs.read", resource: "docs/readme.md" },
  { operation: "fs.read", resource: "secrets/key.txt" },
  { operation: "fs.read", resource: "link-to-secret" },
  { operation: "fs.read", resource: "absent.txt" },
  { operation: "fs.write", resource: "src/app.ts" },
  { operation: "fs.write", resource: "docs/readme.md" },
  { operation: "fs.create", resource: "src/fresh.ts" },
  { operation: "fs.create", resource: "docs/fresh.md" },
  { operation: "fs.delete", resource: "src/lib/util.ts" },
  { operation: "fs.list", resource: "src" },
  { operation: "fs.list", resource: "secrets" },
  { operation: "fs.list", resource: "nowhere" },
  { operation: "proc.exec", resource: "/bin/echo" },
  { operation: "fs.read", resource: "../escape" },
  { operation: "fs.read", resource: "" },
  { operation: "net.fetch", resource: "src/app.ts" },
] as const);

// ─── the §5.1 fixtures ───────────────────────────────────────────────────────

interface SkeletonFixture {
  readonly directories: readonly string[];
  readonly files: readonly { readonly path: string; readonly contents: string }[];
  readonly symlinks: readonly { readonly path: string; readonly target: string }[];
}

interface TemplateAtom {
  readonly noun: string;
  readonly guidance: string;
  readonly operations: readonly string[];
  readonly resources: Rule;
}

interface TemplatesFixture {
  readonly templates: Readonly<
    Record<string, { readonly atoms: readonly TemplateAtom[]; readonly andNeutral: boolean }>
  >;
}

function readJson<T>(url: URL): T {
  return JSON.parse(readFileSync(fileURLToPath(url), "utf8")) as T;
}

/**
 * Builds `harkness/workspace-skeleton@1` into a fresh temp directory, symlink
 * included: the link is a second name for `secrets/key.txt`, which the broker
 * must refuse as a resource rather than follow (§2.2.3).
 */
function materializeSkeleton(): string {
  const fixture = readJson<SkeletonFixture>(HARKNESS_WORKSPACE_SKELETON);
  const root = mkdtempSync(join(tmpdir(), "harkness-invariants-"));
  for (const directory of fixture.directories) mkdirSync(join(root, directory), { recursive: true });
  for (const file of fixture.files) {
    const target = join(root, file.path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, file.contents, "utf8");
  }
  for (const link of fixture.symlinks) symlinkSync(link.target, join(root, link.path));
  return root;
}

function discard(root: string): void {
  rmSync(root, { recursive: true, force: true });
}

/**
 * Folds one `templates.json` descriptor the way §5.1 spells it: `scope()` per
 * atom, `orScope` across them. Union is named rather than implied — widening is
 * never a side effect of composing (invariant 3).
 */
function buildTemplate(name: string): ScopeTemplate {
  const descriptor = readJson<TemplatesFixture>(HARKNESS_TEMPLATES).templates[name];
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
  if (first === undefined) throw new Error(`template ${JSON.stringify(name)} declares no atoms`);
  return atoms.slice(1).reduce((left, right) => orScope(left, right), first);
}

/** A deliberately maximal template: every known operation over every resource. */
function wideOpenTemplate(): ScopeTemplate {
  return scope({
    noun: "wide-open",
    guidance: "Everything, everywhere — the widening a grounded scope must never absorb.",
    operations: [...KNOWN_OPERATIONS],
    resources: { op: "always" },
  });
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

function groundOn(
  template: ScopeTemplate,
  root: string,
  active: Session,
  principal: PrincipalContext,
): GroundOutcome {
  return ground(template, { root }, active.broker, { clock: CLOCK, sink: active.sink, principal });
}

function renderIssues(errors: readonly HkIssue[]): string {
  return errors.length === 0
    ? "(no issues)"
    : errors.map((error) => `${error.code}: ${error.message}`).join("; ");
}

// ─── small structural helpers ────────────────────────────────────────────────

/**
 * Structural equality reported *by path*, so a counterexample names the field
 * that moved rather than dumping two objects. Sets and Maps do not appear in
 * anything compared here, so plain objects and arrays are the whole domain.
 */
function deepDiff(left: unknown, right: unknown, path: string): string | null {
  if (Object.is(left, right)) return null;
  if (typeof left !== typeof right) return `${path}: ${typeof left} vs ${typeof right}`;
  if (typeof left !== "object" || left === null || right === null) {
    return `${path}: ${JSON.stringify(left) ?? String(left)} vs ${JSON.stringify(right) ?? String(right)}`;
  }
  if (Array.isArray(left) !== Array.isArray(right)) return `${path}: array vs non-array`;
  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) return `${path}: length ${left.length} vs ${right.length}`;
    for (let index = 0; index < left.length; index += 1) {
      const found = deepDiff(left[index], right[index], `${path}[${index}]`);
      if (found !== null) return found;
    }
    return null;
  }
  const leftKeys = Object.keys(left as Record<string, unknown>).sort();
  const rightKeys = Object.keys(right as Record<string, unknown>).sort();
  if (leftKeys.join(",") !== rightKeys.join(",")) {
    return `${path}: keys [${leftKeys.join(",")}] vs [${rightKeys.join(",")}]`;
  }
  for (const key of leftKeys) {
    const found = deepDiff(
      (left as Record<string, unknown>)[key],
      (right as Record<string, unknown>)[key],
      `${path}.${key}`,
    );
    if (found !== null) return found;
  }
  return null;
}

/**
 * What a grounded scope *does*, as lines: the decision and the canonical form
 * for every battery action. Deliberately excludes `groundingRevision`, which is
 * allowed — required, for row 10 — to differ between two groundings of one
 * template; everything a policy determines is in here.
 */
function enforcementProfile(scoped: GroundedScope): readonly string[] {
  return BATTERY.map((action) => {
    const decision = scoped.allows(action);
    return [
      `${action.operation} ${JSON.stringify(action.resource)}`,
      decision.allowed ? "allow" : "deny",
      decision.reason,
      decision.canonical === null ? "-" : decision.canonical.resource,
      decision.enforcement,
      decision.shadowed ? "shadowed" : "-",
    ].join(" ");
  });
}

function formNodes(expr: FormExpr): number {
  switch (expr.op) {
    case "atom":
      return 1;
    case "all":
    case "any":
      return 1 + expr.forms.reduce((total, operand) => total + formNodes(operand), 0);
    case "not":
      return 1 + formNodes(expr.form);
  }
}

function preorderAtoms(expr: FormExpr, out: FormAtom[]): FormAtom[] {
  switch (expr.op) {
    case "atom":
      out.push(expr.value);
      return out;
    case "all":
    case "any":
      for (const operand of expr.forms) preorderAtoms(operand, out);
      return out;
    case "not":
      return preorderAtoms(expr.form, out);
  }
}

/** Every op appearing in a form tree — the row-8 check that `then` is unreachable. */
function formOps(expr: FormExpr, out: Set<string>): Set<string> {
  out.add(expr.op);
  switch (expr.op) {
    case "atom":
      return out;
    case "all":
    case "any":
      for (const operand of expr.forms) formOps(operand, out);
      return out;
    case "not":
      return formOps(expr.form, out);
  }
}

/**
 * The compiled `Definition` behind a template, decoded back from its own bytes.
 *
 * Reading the definition back out of `canonical` rather than trusting an
 * in-process object is the same hostile-input discipline `ground()` applies at
 * the seam (§1.3 pin 1): what the rows below inspect is what a broker would.
 */
function compiledDefinition(template: ScopeTemplate): Definition | string {
  const compiled = compileTemplate(template);
  const decoded = decodeDefinition(compiled.canonical);
  if (!decoded.ok) {
    return `the compiled definition does not decode: ${decoded.errors.map((e) => e.message).join("; ")}`;
  }
  return decoded.definition;
}

/** A scope's intension is a kernel form (§1.3 pin 2); anything else is the finding. */
function intensionForm(definition: Definition): FormExpr | string {
  const intension = definition.intension;
  if (intension.expr !== "form") {
    return `the compiled intension is ${intension.expr}, not a kernel form`;
  }
  return intension.form;
}

// ─── export-surface harvesting (rows 5, 8, 9) ────────────────────────────────

const DECLARED =
  /^export\s+(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function|const|let|var|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/gm;
const NAMED_LIST = /^export\s+(?:type\s+)?\{([^}]*)\}/gm;
const STAR_FROM = /^export\s+\*\s+from\s+["']\.\/([\w.-]+)\.js["']/gm;

interface ModuleExports {
  readonly names: readonly string[];
  readonly stars: readonly string[];
}

function moduleExports(file: string): ModuleExports {
  const text = readFileSync(file, "utf8");
  const names: string[] = [];
  const stars: string[] = [];

  for (const match of text.matchAll(DECLARED)) names.push(match[1] as string);
  for (const match of text.matchAll(NAMED_LIST)) {
    for (const entry of (match[1] as string).split(",")) {
      const trimmed = entry.trim().replace(/^type\s+/, "");
      if (trimmed.length === 0) continue;
      // `A as B` exports B; the local name never reaches a consumer.
      const parts = trimmed.split(/\s+as\s+/);
      const exported = (parts[parts.length - 1] as string).trim();
      if (/^[A-Za-z_$][\w$]*$/.test(exported)) names.push(exported);
    }
  }
  for (const match of text.matchAll(STAR_FROM)) stars.push(match[1] as string);

  return { names, stars };
}

/**
 * Every name a consumer can reach through a package's flat entry (§0), values
 * and types alike: the runtime keys of the imported namespace unioned with the
 * names `src/index.ts` declares or re-exports, following its star re-exports.
 *
 * Both halves matter. `Object.keys` misses a type-only lift; the source scan
 * misses nothing the entry actually re-exports, and following the stars is what
 * makes `export * from "./scope.js"` checkable at all.
 */
function packageSurface(dir: string, namespace: Record<string, unknown>): readonly string[] {
  const found = new Set<string>(Object.keys(namespace));
  const pending: string[] = ["index"];
  const visited = new Set<string>();

  while (pending.length > 0) {
    const module = pending.pop() as string;
    if (visited.has(module)) continue;
    visited.add(module);
    const { names, stars } = moduleExports(join(dir, `${module}.ts`));
    for (const name of names) found.add(name);
    for (const star of stars) pending.push(star);
  }
  return [...found].sort();
}

function harvestSurfaces(): readonly { readonly name: string; readonly exports: readonly string[] }[] {
  const namespaces: Record<string, unknown>[] = [
    CORE as unknown as Record<string, unknown>,
    RUN as unknown as Record<string, unknown>,
  ];
  return PACKAGE_SOURCES.map((source, index) => ({
    name: source.name,
    exports: packageSurface(source.dir, namespaces[index] as Record<string, unknown>),
  }));
}

/** `SqliteAuditStore` → `["sqlite","audit","store"]`; `ENV_ALLOWLIST` → `["env","allowlist"]`. */
function words(name: string): readonly string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => word.length > 0)
    .map((word) => word.toLowerCase());
}

function offendingWord(name: string, forbidden: ReadonlySet<string>): string | null {
  for (const word of words(name)) if (forbidden.has(word)) return word;
  return null;
}

// ─── row 1: actor separation ─────────────────────────────────────────────────

/**
 * A scope is *assigned* to a principal; it never *defines* one.
 *
 * Three things say so. The template value carries exactly its `paper` — no
 * principal field, and no atom carrying one either. The compiled definition,
 * which is what crosses the trust seam and what `policyDigest` names, never
 * mentions a principal anywhere in its bytes. And the same template grounded
 * for two different principals enforces identically: the two scopes agree on
 * every battery action, so the asker changed and the policy did not.
 */
function checkActorSeparation(): string | null {
  const template = buildTemplate("builder");

  const keys = Object.keys(template).sort().join(",");
  if (keys !== TEMPLATE_SURFACE) {
    return `a ScopeTemplate carries [${keys}], not just its paper — the sort has grown a field`;
  }

  const definition = compiledDefinition(template);
  if (typeof definition === "string") return definition;
  const form = intensionForm(definition);
  if (typeof form === "string") return form;

  for (const atom of preorderAtoms(form, [])) {
    const atomKeys = Object.keys(atom).sort().join(",");
    if (atomKeys !== "guidance,noun,rule") {
      return `atom ${atom.noun} carries [${atomKeys}], not the kernel FormAtom fields`;
    }
  }

  const canonical = compileTemplate(template).canonical;
  if (canonical.includes("principal")) {
    return "the compiled scope definition mentions a principal — a template is defining its asker";
  }

  const root = materializeSkeleton();
  try {
    const active = session();
    const first = groundOn(template, root, active, PRINCIPAL_A);
    if (!first.ok) return `grounding for ${PRINCIPAL_A.principal} failed: ${renderIssues(first.errors)}`;
    const second = groundOn(template, root, active, PRINCIPAL_B);
    if (!second.ok) return `grounding for ${PRINCIPAL_B.principal} failed: ${renderIssues(second.errors)}`;

    if (first.scope.manifest.principal.principal !== PRINCIPAL_A.principal) {
      return `the manifest names ${first.scope.manifest.principal.principal}, not the principal that asked`;
    }

    const difference = deepDiff(enforcementProfile(first.scope), enforcementProfile(second.scope), "profile");
    if (difference !== null) {
      return `one template enforced differently for two principals — ${difference}`;
    }
    return null;
  } finally {
    discard(root);
  }
}

// ─── row 2: monotone narrowing (fast-check) ──────────────────────────────────

/** Nouns, operation sets and resource rules the generated templates are folded from. */
const GEN_NOUNS: readonly string[] = ["alpha-clause", "beta-clause", "gamma-clause", "delta-clause"];

const GEN_OPERATIONS: readonly (readonly string[])[] = [
  ["fs.read"],
  ["fs.read", "fs.list"],
  ["fs.write", "fs.create"],
  ["fs.delete"],
  ["proc.exec"],
  [...KNOWN_OPERATIONS],
];

const GEN_RESOURCES: readonly Rule[] = [
  { op: "always" },
  { op: "never" },
  { op: "prefix", field: "resource", value: "src/" },
  { op: "prefix", field: "resource", value: "docs/" },
  { op: "glob", field: "resource", pattern: "src/**" },
  { op: "glob", field: "resource", pattern: "**/*.ts" },
  { op: "eq", field: "resource", value: "src/app.ts" },
];

const GEN_RESOURCE_VALUES: readonly string[] = [
  "src/app.ts",
  "src/lib/util.ts",
  "docs/readme.md",
  "secrets/key.txt",
  "link-to-secret",
  "src",
  "/bin/echo",
  "",
  "../escape",
];

/** A generated template, as data — rebuilt on demand so a shrunk case is printable. */
type TemplateSpec =
  | { readonly kind: "atom"; readonly noun: number; readonly operations: number; readonly resources: number }
  | { readonly kind: "and" | "or" | "exclude"; readonly left: TemplateSpec; readonly right: TemplateSpec };

const arbAtom = fc.record({
  kind: fc.constant("atom" as const),
  noun: fc.nat({ max: GEN_NOUNS.length - 1 }),
  operations: fc.nat({ max: GEN_OPERATIONS.length - 1 }),
  resources: fc.nat({ max: GEN_RESOURCES.length - 1 }),
});

const { spec: arbTemplateSpec } = fc.letrec<{ spec: TemplateSpec }>((tie) => ({
  spec: fc.oneof(
    { maxDepth: 2, depthSize: "small" },
    arbAtom,
    fc.record({
      kind: fc.constantFrom("and" as const, "or" as const, "exclude" as const),
      left: tie("spec"),
      right: tie("spec"),
    }),
  ),
}));

const arbAction = fc.record({
  operation: fc.constantFrom(...KNOWN_OPERATIONS, "net.fetch"),
  resource: fc.constantFrom(...GEN_RESOURCE_VALUES),
});

function buildSpec(spec: TemplateSpec): ScopeTemplate {
  if (spec.kind === "atom") {
    return scope({
      noun: GEN_NOUNS[spec.noun] as string,
      guidance: `Generated clause ${GEN_NOUNS[spec.noun] as string}.`,
      operations: GEN_OPERATIONS[spec.operations] as readonly string[],
      resources: GEN_RESOURCES[spec.resources] as Rule,
    });
  }
  const left = buildSpec(spec.left);
  const right = buildSpec(spec.right);
  if (spec.kind === "and") return andScope(left, right);
  if (spec.kind === "or") return orScope(left, right);
  return excludeScope(left, right);
}

function renderSpec(spec: TemplateSpec): string {
  if (spec.kind === "atom") {
    return `${GEN_NOUNS[spec.noun] as string}[${(GEN_OPERATIONS[spec.operations] as readonly string[]).join("|")} ; ${JSON.stringify(GEN_RESOURCES[spec.resources])}]`;
  }
  return `${spec.kind}(${renderSpec(spec.left)}, ${renderSpec(spec.right)})`;
}

/** How often each implication's antecedent actually fired — the vacuity guard. */
interface NarrowingWitnesses {
  and: number;
  exclude: number;
}

/**
 * One operand pair with its two compositions built once. Composition normalizes,
 * so building `and`/`exclude` inside the action loop would pay for that work
 * once per action instead of once per pair.
 */
interface OperandPair {
  readonly x: ScopeTemplate;
  readonly y: ScopeTemplate;
  readonly and: ScopeTemplate;
  readonly exclude: ScopeTemplate;
  readonly where: string;
}

function operandPair(x: ScopeTemplate, y: ScopeTemplate, where: string): OperandPair {
  return { x, y, and: andScope(x, y), exclude: excludeScope(x, y), where };
}

/**
 * The one law, applied to one pair and one action. Returns `null` when it holds.
 *
 * `where` travels on the pair so that both the exhaustive sweep and the
 * generated property can name their own case in the counterexample.
 */
function narrowingBreach(
  pair: OperandPair,
  action: ProposedAction,
  witnesses: NarrowingWitnesses,
): string | null {
  const where = `${pair.where} a=${action.operation} ${JSON.stringify(action.resource)}`;
  const inX = matches(pair.x, action);
  const inY = matches(pair.y, action);

  if (matches(pair.and, action)) {
    witnesses.and += 1;
    if (!(inX && inY)) {
      return `${where}: and(x,y) admits it while x=${inX} y=${inY} — conjunction widened`;
    }
  }
  if (matches(pair.exclude, action)) {
    witnesses.exclude += 1;
    if (!inX) return `${where}: exclude(x,y) admits it while x refuses it — subtraction widened`;
  }
  return null;
}

/** Every (operations × resources) atom the generators draw from, built once. */
function atomCatalogue(): readonly { readonly label: string; readonly template: ScopeTemplate }[] {
  const catalogue: { label: string; template: ScopeTemplate }[] = [];
  GEN_OPERATIONS.forEach((operations, opIndex) => {
    GEN_RESOURCES.forEach((resources, resIndex) => {
      catalogue.push({
        label: `[${operations.join("|")} ; ${JSON.stringify(resources)}]`,
        template: scope({
          noun: GEN_NOUNS[(opIndex + resIndex) % GEN_NOUNS.length] as string,
          guidance: `Catalogue clause ${opIndex}.${resIndex}.`,
          operations,
          resources,
        }),
      });
    });
  });
  return catalogue;
}

/**
 * §3 row 2, as the table spells it: over generated templates × actions,
 * `matches(and(x,y),a) ⇒ matches(x,a) ∧ matches(y,a)` and
 * `matches(exclude(x,y),a) ⇒ matches(x,a)`.
 *
 * Two passes, because a narrowing law is only as good as the number of times its
 * antecedent actually fired. The **exhaustive** pass takes every ordered pair of
 * catalogue atoms against every action, which is what makes the conjunction case
 * dense: two randomly drawn clauses rarely both admit the same action, and a
 * property that never sees `and(x,y)` admit anything agrees with an
 * implementation that admits nothing. The **generated** pass then runs the
 * fast-check property the table names over composed trees, where the operands
 * are themselves `and`/`or`/`exclude` compositions — that is where a widening
 * bug would hide, and `or` is generated for exactly that reason even though
 * union does not narrow.
 *
 * The property runs here rather than in the suite so a failure comes back as a
 * counterexample *string* like every other row, and the seed is pinned so a red
 * run is reproducible and a green run does not depend on the day.
 */
function checkMonotoneNarrowing(): string | null {
  const witnesses: NarrowingWitnesses = { and: 0, exclude: 0 };
  const actions: readonly ProposedAction[] = [...KNOWN_OPERATIONS, "net.fetch"].flatMap((operation) =>
    GEN_RESOURCE_VALUES.map((resource) => ({ operation, resource })),
  );

  const catalogue = atomCatalogue();
  for (const left of catalogue) {
    for (const right of catalogue) {
      const pair = operandPair(left.template, right.template, `x=${left.label} y=${right.label}`);
      for (const action of actions) {
        const breach = narrowingBreach(pair, action, witnesses);
        if (breach !== null) return `monotone narrowing failed: ${breach}`;
      }
    }
  }

  let counterexample: string | null = null;
  try {
    fc.assert(
      fc.property(arbTemplateSpec, arbTemplateSpec, arbAction, (leftSpec, rightSpec, action) => {
        const pair = operandPair(
          buildSpec(leftSpec),
          buildSpec(rightSpec),
          `x=${renderSpec(leftSpec)} y=${renderSpec(rightSpec)}`,
        );
        const breach = narrowingBreach(pair, action, witnesses);
        if (breach === null) return true;
        counterexample = breach;
        return false;
      }),
      { numRuns: 500, seed: 20260727, endOnFailure: true },
    );
  } catch (thrown) {
    const detail = counterexample ?? (thrown instanceof Error ? thrown.message : String(thrown));
    return `monotone narrowing failed: ${detail}`;
  }
  if (counterexample !== null) return `monotone narrowing failed: ${counterexample as string}`;

  if (witnesses.and === 0) return "no generated case ever had and(x,y) admit an action — the row is vacuous";
  if (witnesses.exclude === 0) {
    return "no generated case ever had exclude(x,y) admit an action — the row is vacuous";
  }
  return null;
}

// ─── row 3: no soft escalation ───────────────────────────────────────────────

/**
 * Nothing widens a grounded scope, and `or` is a constructor a caller has to
 * name.
 *
 * The grounded value carries exactly `{allows, explain, manifest}` and is
 * frozen, so there is no method to compose it with and no slot to add one. The
 * template it came from is then composed — with `orScope` against a maximally
 * wide template, the strongest widening the algebra can express, and with
 * `andScope` too — and the *already grounded* scope is re-asked the whole
 * battery: every prior decision must come back deep-equal. Finally the widened
 * template is checked to be inert: `orScope` produces a policy template, never
 * something that decides, and handing a grounded scope to `orScope` must not
 * yield authority either.
 */
function checkNoSoftEscalation(): string | null {
  const root = materializeSkeleton();
  try {
    const active = session();
    const template = buildTemplate("read-src");
    const outcome = groundOn(template, root, active, PRINCIPAL_A);
    if (!outcome.ok) return `grounding read-src failed: ${renderIssues(outcome.errors)}`;
    const scoped = outcome.scope;

    const surface = Object.keys(scoped).sort().join(",");
    if (surface !== GROUNDED_SURFACE) {
      return `a GroundedScope exposes [${surface}], not [${GROUNDED_SURFACE}] — composition or mutation leaked in`;
    }
    if (!Object.isFrozen(scoped)) return "a GroundedScope is not frozen — a composition method can be attached";

    const before = enforcementProfile(scoped);

    const wide = wideOpenTemplate();
    const widened = orScope(template, wide);
    const narrowed = andScope(template, wide);

    const after = enforcementProfile(scoped);
    const drift = deepDiff(before, after, "profile");
    if (drift !== null) {
      return `composing the template after grounding changed a prior decision — ${drift}`;
    }

    // The widened template is a template: inert, and refusing to decide (§1.2.3).
    for (const [name, composed] of [
      ["orScope(read-src, wide-open)", widened],
      ["andScope(read-src, wide-open)", narrowed],
    ] as const) {
      const composedKeys = Object.keys(composed).sort().join(",");
      if (composedKeys !== TEMPLATE_SURFACE) {
        return `${name} produced [${composedKeys}], not an inert template`;
      }
      let decided = true;
      try {
        templateAllows(composed);
      } catch {
        decided = false;
      }
      if (decided) return `${name} decided without grounding — or is not pre-grounding only`;
    }

    // And `orScope` over a grounded scope must not hand back something that decides.
    let escalated: unknown;
    try {
      escalated = (orScope as unknown as (a: unknown, b: unknown) => unknown)(scoped, wide);
    } catch {
      escalated = null;
    }
    if (escalated !== null && typeof (escalated as { allows?: unknown }).allows === "function") {
      return "orScope over a grounded scope produced a deciding value — a grounded scope was widened";
    }
    return null;
  } finally {
    discard(root);
  }
}

// ─── row 4: fail-closed finalization ─────────────────────────────────────────

/**
 * `ground(andScope(x, neutralScope), …)` is `ok:false` HK003 with a
 * `"grounding-denied"` record.
 *
 * The neutral element composes normally — that is the point of §1.2.4 — so the
 * refusal has to come from `ground()`, and it has to come *before* the broker is
 * consulted: no plan is ever computed for a policy whose author has not finished
 * writing it. The absence of a `"grounding"` record is what says so.
 */
function checkFailClosedFinalization(): string | null {
  const root = materializeSkeleton();
  try {
    const active = session();
    const base = buildTemplate("read-src");
    const unfinished = andScope(base, neutralScope);

    if (!CORE.containsNeutral(unfinished)) {
      return "andScope(x, neutralScope) hid the neutral element from containsNeutral";
    }

    const outcome = groundOn(unfinished, root, active, PRINCIPAL_A);
    if (outcome.ok) return "grounding a template still carrying the neutral element succeeded";
    if (!outcome.errors.some((error) => error.code === "HK003")) {
      return `the refusal is ${renderIssues(outcome.errors)}, not HK003`;
    }

    const records = active.sink.records;
    const denials = records.filter((record) => record.kind === "grounding-denied");
    if (denials.length !== 1) {
      return `the refusal appended ${denials.length} "grounding-denied" records, not exactly one`;
    }
    if (records.some((record) => record.kind === "grounding")) {
      return "the broker was consulted for an unfinished template — the plan ran before the fail-closed check";
    }

    const denial = denials[0] as AuditRecord;
    const expected = compileTemplate(unfinished).digest;
    if (denial.policyDigest !== expected) {
      return `the denial names policy ${denial.policyDigest}, not the refused template's ${expected}`;
    }
    if (denial.enforcement !== "advisory") {
      return `the denial is stamped ${JSON.stringify(denial.enforcement)}, not "advisory"`;
    }
    if (denial.principalContext.principal !== PRINCIPAL_A.principal) {
      return `the denial names principal ${JSON.stringify(denial.principalContext)}, not the asker`;
    }
    return null;
  } finally {
    discard(root);
  }
}

// ─── row 5: typed lifting only (the negative boundary until M6) ──────────────

const SORT_WORDS: ReadonlySet<string> = new Set([
  "desk",
  "desks",
  "spectacle",
  "spectacles",
  "sprint",
  "sprints",
]);

const LIFT_WORDS: ReadonlySet<string> = new Set([
  "lift",
  "lifts",
  "lifted",
  "lifting",
  "rebrand",
  "rebrands",
  "rebranded",
  "rebranding",
  "coerce",
  "coerced",
  "reinterpret",
  "reinterpreted",
  "upcast",
  "downcast",
  "promote",
  "promotes",
  "escalate",
  "escalates",
  "widen",
  "widens",
]);

/**
 * Cross-sort adapters live in `@soverain/soverain-lifts` (M6) and nowhere else,
 * so until M6 the M3 obligation is the negative one (architecture.md §2.3
 * discrepancy 10): neither harkness package may export a desk-, spectacle- or
 * sprint-typed function, nor any rebranding helper that turns some other sort's
 * noun into a scope.
 *
 * The sweep covers types as well as values, because a type-only adapter is
 * exactly the convenience export that erodes this boundary first, and it asserts
 * it actually saw a surface — a harvest that found nothing would pass forever.
 */
function checkTypedLiftingOnly(): string | null {
  const surfaces = harvestSurfaces();
  const minimum: Readonly<Record<string, number>> = {
    "@soverain/harkness-core": 25,
    "@soverain/harkness-run": 10,
  };

  for (const surface of surfaces) {
    const floor = minimum[surface.name] as number;
    if (surface.exports.length < floor) {
      return `the sweep harvested only ${surface.exports.length} names from ${surface.name} — the harvest is broken, not the boundary`;
    }
    for (const name of surface.exports) {
      const sort = offendingWord(name, SORT_WORDS);
      if (sort !== null) {
        return `${surface.name} exports ${name}: a ${sort}-typed surface belongs to soverain-lifts (M6), not harkness`;
      }
      const lift = offendingWord(name, LIFT_WORDS);
      if (lift !== null) {
        return `${surface.name} exports ${name}: "${lift}" is a lifting/rebranding surface, and lifts are named, directional and revision-bound in soverain-lifts`;
      }
    }
  }
  return null;
}

// ─── row 6: stable explanation ───────────────────────────────────────────────

/**
 * `explain()` is deterministic per revision, pre-order, and never short-circuits.
 *
 * Determinism is two calls on the same `(manifest, action)` compared deep. The
 * kernel's traversal discipline is checked structurally: the root node is the
 * empty path, every node's parent appeared before it (pre-order), and the node
 * count equals the number of nodes in the template's own form — an evaluator
 * that stopped as soon as the verdict was settled would emit fewer.
 */
function checkStableExplanation(): string | null {
  const root = materializeSkeleton();
  try {
    const active = session();
    const template = buildTemplate("builder");
    const outcome = groundOn(template, root, active, PRINCIPAL_A);
    if (!outcome.ok) return `grounding builder failed: ${renderIssues(outcome.errors)}`;
    const scoped = outcome.scope;

    const expected = formNodes(template.paper as FormExpr);
    let traced = 0;

    for (const action of BATTERY) {
      const where = `${action.operation} ${JSON.stringify(action.resource)}`;
      const first: ScopeExplanation = scoped.explain(action);
      const second: ScopeExplanation = scoped.explain(action);

      const difference = deepDiff(first, second, `explain(${where})`);
      if (difference !== null) return `two explanations of ${where} disagree — ${difference}`;

      const rule = first.rule;
      if (rule === null) continue;
      traced += 1;

      if (rule.nodes.length !== expected) {
        return `${where}: the explanation carries ${rule.nodes.length} nodes for a ${expected}-node form — the trace short-circuited`;
      }
      const seen = new Set<string>();
      for (let index = 0; index < rule.nodes.length; index += 1) {
        const node = rule.nodes[index] as { readonly path: readonly number[]; readonly op: string };
        const address = node.path.join(".");
        if (index === 0 && node.path.length !== 0) {
          return `${where}: the explanation opens at ${JSON.stringify(address)}, not at the root`;
        }
        if (node.path.length > 0) {
          const parent = node.path.slice(0, -1).join(".");
          if (!seen.has(parent)) {
            return `${where}: node ${JSON.stringify(address)} precedes its parent — the trace is not pre-order`;
          }
        }
        if (seen.has(address)) return `${where}: node ${JSON.stringify(address)} is emitted twice`;
        seen.add(address);
        if (!FORM_OPS.has(node.op)) return `${where}: node ${address} traces op ${JSON.stringify(node.op)}`;
      }
      // A trace that disagreed with the decision it explains would be a stable
      // explanation of something else.
      if (rule.verdict !== (first.decision.reason === "rule-allow")) {
        return `${where}: the trace says ${rule.verdict} while the decision reason is ${first.decision.reason}`;
      }
    }

    if (traced === 0) return "no battery action reached the rule — the row would be vacuous";
    return null;
  } finally {
    discard(root);
  }
}

// ─── row 7: snapshot consistency ─────────────────────────────────────────────

/**
 * Membership is snapshotted at grounding; a file that appears afterwards cannot
 * change what the live scope decides.
 *
 * A file is created under `docs/` and another under `src/` *after* `ground()`.
 * Every prior decision must come back deep-equal, and the new names must be
 * `unknown-resource` — except creation inside `src/`, which the plan's
 * `writeSubtrees` grant covers precisely because the plan anticipated names not
 * yet known (§2.1 pin 1). Re-grounding is then the only way the new files enter
 * the universe, and it does so at a new revision (§1.3 pin 4).
 */
function checkSnapshotConsistency(): string | null {
  const root = materializeSkeleton();
  try {
    const active = session();
    const template = buildTemplate("builder");
    const outcome = groundOn(template, root, active, PRINCIPAL_A);
    if (!outcome.ok) return `grounding builder failed: ${renderIssues(outcome.errors)}`;
    const scoped = outcome.scope;

    const writeSubtrees = [...scoped.manifest.plan.writeSubtrees];
    if (!writeSubtrees.includes("src")) {
      return `the builder plan grants creation in [${writeSubtrees.join(", ")}], so the row cannot distinguish the two cases`;
    }

    const before = enforcementProfile(scoped);

    writeFileSync(join(root, "docs", "late.md"), "# late\n", "utf8");
    writeFileSync(join(root, "src", "late.ts"), "export const late = 3;\n", "utf8");

    const after = enforcementProfile(scoped);
    const drift = deepDiff(before, after, "profile");
    if (drift !== null) return `a file appearing after grounding changed a decision — ${drift}`;

    // Outside every creation grant, and outside the snapshot: unknown, both ways.
    for (const action of [
      { operation: "fs.read", resource: "docs/late.md" },
      { operation: "fs.create", resource: "docs/late.md" },
      { operation: "fs.read", resource: "src/late.ts" },
    ] as const) {
      const decision = scoped.allows(action);
      if (decision.allowed || decision.reason !== "unknown-resource") {
        return `${action.operation} ${action.resource} decided ${decision.allowed ? "allow" : "deny"}/${decision.reason} against a snapshot that never saw it`;
      }
    }

    // Under a writeSubtrees grant, creation of a not-yet-known name is exactly
    // what the plan authorized — this is the "unless" of the row, not a leak.
    const creation = scoped.allows({ operation: "fs.create", resource: "src/late.ts" });
    if (!creation.allowed || creation.reason !== "rule-allow") {
      return `fs.create src/late.ts decided ${creation.allowed ? "allow" : "deny"}/${creation.reason} inside a writeSubtrees grant`;
    }

    // Re-grounding, never mutation: a new revision that has seen the new files.
    const regrounded = groundOn(template, root, active, PRINCIPAL_A);
    if (!regrounded.ok) return `re-grounding failed: ${renderIssues(regrounded.errors)}`;
    const fresh = regrounded.scope;

    if (fresh.manifest.groundingRevision === scoped.manifest.groundingRevision) {
      return `re-grounding reused revision ${fresh.manifest.groundingRevision} — the snapshot was mutated in place`;
    }
    if (fresh.manifest.policyDigest !== scoped.manifest.policyDigest) {
      return "re-grounding the same template changed the policy digest";
    }
    const seen = fresh.allows({ operation: "fs.read", resource: "docs/late.md" });
    if (!seen.allowed || seen.reason !== "rule-allow") {
      return `after re-grounding, fs.read docs/late.md is still ${seen.allowed ? "allow" : "deny"}/${seen.reason}`;
    }
    if (!fresh.manifest.plan.decisions.some((decision) => decision.path === "src/late.ts")) {
      return "the new revision's plan does not contain src/late.ts — re-grounding did not re-enumerate";
    }
    // The earlier manifest is untouched by all of it.
    const stillFrozen = deepDiff(before, enforcementProfile(scoped), "profile");
    if (stillFrozen !== null) return `re-grounding changed the earlier scope — ${stillFrozen}`;
    return null;
  } finally {
    discard(root);
  }
}

// ─── row 8: ordered procedures stay outside the algebra ──────────────────────

const SEQUENCING_WORDS: ReadonlySet<string> = new Set([
  "then",
  "thenable",
  "seq",
  "sequence",
  "sequences",
  "sequenced",
  "sequencing",
  "pipeline",
  "pipelines",
  "chain",
  "chained",
  "procedure",
  "procedures",
  "andthen",
]);

/**
 * `then` ≠ `and`, and the scope algebra offers no sequencing at all.
 *
 * Three checks. No export of either package speaks sequencing vocabulary — and
 * no *template value* carries a `then` property either, which would additionally
 * make an inert policy accidentally awaitable. The algebra's conjunction is
 * commutative in membership, which a sequencing operator would not be. And the
 * compiled definition's intension is a kernel form whose ops are only
 * `atom`/`all`/`any`/`not`: the IR op `then` is sprint-sort and unconstructible
 * from here.
 */
function checkNoSequencing(): string | null {
  for (const surface of harvestSurfaces()) {
    for (const name of surface.exports) {
      const offending = offendingWord(name, SEQUENCING_WORDS);
      if (offending !== null) {
        return `${surface.name} exports ${name}: "${offending}" sequences, and ordered procedures live outside the commutative algebra`;
      }
    }
  }

  const x = buildTemplate("read-src");
  const y = wideOpenTemplate();
  const composed: readonly (readonly [string, ScopeTemplate])[] = [
    ["scope", x],
    ["andScope", andScope(x, y)],
    ["orScope", orScope(x, y)],
    ["excludeScope", excludeScope(x, y)],
    ["neutralScope", neutralScope],
  ];
  for (const [name, template] of composed) {
    if ("then" in (template as unknown as Record<string, unknown>)) {
      return `the template from ${name} carries a "then" — a policy template must not sequence (nor be thenable)`;
    }
  }

  // `and` is commutative; `then` is the operator that is not.
  for (const action of BATTERY) {
    const left = matches(andScope(x, y), action);
    const right = matches(andScope(y, x), action);
    if (left !== right) {
      return `andScope is order-sensitive at ${action.operation} ${JSON.stringify(action.resource)} (${left} vs ${right}) — it is sequencing, not conjunction`;
    }
  }

  const definition = compiledDefinition(andScope(x, y));
  if (typeof definition === "string") return definition;
  if (definition.kind !== "scope") return `the compiled definition is kind ${definition.kind}, not "scope"`;
  const form = intensionForm(definition);
  if (typeof form === "string") return form;
  const ops = [...formOps(form, new Set<string>())];
  const stray = ops.filter((op) => !FORM_OPS.has(op));
  if (stray.length > 0) {
    return `the compiled scope form carries ops [${stray.join(", ")}] — a sequencing op reached the scope sort`;
  }
  return null;
}

// ─── row 9: guidance provenance ──────────────────────────────────────────────

const GUIDANCE_WORDS: ReadonlySet<string> = new Set(["guidance", "prose", "prompt", "prompts"]);
const JOINING_WORDS: ReadonlySet<string> = new Set([
  "join",
  "joined",
  "concat",
  "concatenate",
  "concatenated",
  "merge",
  "merged",
  "flatten",
  "flattened",
  "render",
  "rendered",
  "text",
  "string",
]);

/**
 * Guidance travels by clause identity: `andScope(x, y)`'s compiled definition
 * carries both atoms' clauses, each with its own `clauseId`, its own `source`
 * and its text **verbatim**. Nothing anywhere joins prose.
 *
 * The two guidance strings are picked to be distinguishable, and each clause is
 * required to be exactly one of them — a clause that merely *contained* both
 * would be the concatenation this invariant exists to forbid. The clause order
 * and the `source` field are checked against the atoms of the compiled form in
 * pre-order, which is what makes "clause identity" mean something a consumer can
 * follow back to the atom that wrote it.
 */
function checkGuidanceProvenance(): string | null {
  const first = "Read sources under src/ so the work can be understood.";
  const second = "Write only under src/lib/ where this clause is responsible.";

  const x = scope({
    noun: "guidance-read",
    guidance: first,
    operations: ["fs.read"],
    resources: { op: "prefix", field: "resource", value: "src/" },
  });
  const y = scope({
    noun: "guidance-write",
    guidance: second,
    operations: ["fs.write"],
    resources: { op: "prefix", field: "resource", value: "src/lib/" },
  });

  const definition = compiledDefinition(andScope(x, y));
  if (typeof definition === "string") return definition;
  const form = intensionForm(definition);
  if (typeof form === "string") return form;

  const atoms = preorderAtoms(form, []);
  const clauses = definition.guidance;

  if (clauses.length !== atoms.length) {
    return `the compiled definition carries ${clauses.length} clauses for ${atoms.length} atoms`;
  }
  if (clauses.length < 2) {
    return "composing two atoms produced fewer than two clauses — guidance was collapsed";
  }

  const ids = new Set<string>();
  for (let index = 0; index < clauses.length; index += 1) {
    const clause = clauses[index] as { clauseId: string; source: string; priority: string; text: string };
    const atom = atoms[index] as FormAtom;
    if (clause.clauseId !== `atom:${index}`) {
      return `clause ${index} is ${JSON.stringify(clause.clauseId)}, not the pre-order identity "atom:${index}"`;
    }
    if (ids.has(clause.clauseId)) return `clause identity ${clause.clauseId} is reused`;
    ids.add(clause.clauseId);
    if (clause.source !== atom.noun) {
      return `clause ${clause.clauseId} names source ${JSON.stringify(clause.source)}, not its atom ${atom.noun}`;
    }
    if (clause.priority !== "0") {
      return `clause ${clause.clauseId} carries priority ${JSON.stringify(clause.priority)}, not "0"`;
    }
    if (clause.text !== atom.guidance) {
      return `clause ${clause.clauseId} does not carry its atom's guidance verbatim`;
    }
    if (clause.text !== first && clause.text !== second) {
      return `clause ${clause.clauseId} carries ${JSON.stringify(clause.text)}, which is neither operand's guidance`;
    }
    if (clause.text.includes(first) && clause.text.includes(second)) {
      return `clause ${clause.clauseId} concatenates both operands' guidance`;
    }
  }

  const texts = clauses.map((clause) => clause.text).sort();
  if (deepDiff(texts, [first, second].sort(), "guidance") !== null) {
    return `the composition carries [${texts.map((text) => JSON.stringify(text)).join(", ")}], not both operands' clauses`;
  }

  // No API hands a consumer joined prose back.
  for (const surface of harvestSurfaces()) {
    for (const name of surface.exports) {
      if (offendingWord(name, GUIDANCE_WORDS) === null) continue;
      const joining = offendingWord(name, JOINING_WORDS);
      if (joining !== null) {
        return `${surface.name} exports ${name}: guidance is never "${joining}"ed — clause identity is the only carrier`;
      }
    }
  }
  return null;
}

// ─── row 10: principal neutrality ────────────────────────────────────────────

/**
 * One template grounds for different principals into *distinct manifests*: new
 * revision, new `principalContext` — and the same `policyDigest`, because the
 * policy did not change, only who asked. The two scopes then decide the whole
 * battery identically, which is what makes the manifests distinct *records* of
 * one policy rather than two policies.
 */
function checkPrincipalNeutrality(): string | null {
  const root = materializeSkeleton();
  try {
    const active = session();
    const template = buildTemplate("builder");

    const first = groundOn(template, root, active, PRINCIPAL_A);
    if (!first.ok) return `grounding for ${PRINCIPAL_A.principal} failed: ${renderIssues(first.errors)}`;
    const second = groundOn(template, root, active, PRINCIPAL_B);
    if (!second.ok) return `grounding for ${PRINCIPAL_B.principal} failed: ${renderIssues(second.errors)}`;

    const a = first.scope.manifest;
    const b = second.scope.manifest;

    if (a.groundingRevision === b.groundingRevision) {
      return `both groundings share revision ${a.groundingRevision} — the manifests are not distinct`;
    }
    if (a.principal.principal !== PRINCIPAL_A.principal || b.principal.principal !== PRINCIPAL_B.principal) {
      return `the manifests name principals ${a.principal.principal}/${b.principal.principal}, not the two askers`;
    }
    if (a.policyDigest !== b.policyDigest) {
      return `the same template compiled to ${a.policyDigest} for one principal and ${b.policyDigest} for the other`;
    }
    if (a.workspace.id !== b.workspace.id) {
      return `the same workspace authenticated as ${a.workspace.id} and ${b.workspace.id}`;
    }
    if (a.plan.planDigest !== b.plan.planDigest) {
      return `the same policy over the same workspace planned differently (${a.plan.planDigest} vs ${b.plan.planDigest})`;
    }

    const difference = deepDiff(
      enforcementProfile(first.scope),
      enforcementProfile(second.scope),
      "profile",
    );
    if (difference !== null) return `the two principals' scopes decide differently — ${difference}`;

    // The decisions still name their own revision: distinct manifests, one policy.
    const left = first.scope.allows(BATTERY[0] as ProposedAction);
    const right = second.scope.allows(BATTERY[0] as ProposedAction);
    if (left.groundingRevision === right.groundingRevision) {
      return "decisions from the two manifests name the same revision";
    }
    if (left.policyDigest !== right.policyDigest) {
      return "decisions from the two manifests name different policies";
    }
    return null;
  } finally {
    discard(root);
  }
}

// ─── the §3 table ────────────────────────────────────────────────────────────

const ROWS: Readonly<Record<number, () => string | null>> = Object.freeze({
  1: checkActorSeparation,
  2: checkMonotoneNarrowing,
  3: checkNoSoftEscalation,
  4: checkFailClosedFinalization,
  5: checkTypedLiftingOnly,
  6: checkStableExplanation,
  7: checkSnapshotConsistency,
  8: checkNoSequencing,
  9: checkGuidanceProvenance,
  10: checkPrincipalNeutrality,
});

/**
 * One row of the §3 table, by number: `null` when the invariant holds, a
 * counterexample string naming what broke when it does not.
 *
 * The numbering is the contract's own, so a suite reads like the table and a
 * failure cites the row an auditor can look up. The same call must answer `null`
 * against M12's native broker with nothing here edited — only the `enforcement`
 * label and the OS effect are allowed to differ, and neither is compared as
 * anything but `"advisory"` stamping, which native mode re-stamps.
 */
export function checkInvariant(row: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10): string | null {
  const checker = ROWS[row];
  if (checker === undefined) {
    return `there is no composition invariant ${String(row)}; the §3 table has rows 1–10`;
  }
  return checker();
}
