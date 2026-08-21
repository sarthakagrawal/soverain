# m3-interfaces — the pre-committed Wave-B M3 public-interface contract

> **Status:** binding for all M3 TaskRequests · ADR-0006 · 2026-07-27 (system-architect).
> Packages: `@soverain/harkness-core`, `@soverain/harkness-run`. Normative sources:
> `specs/normative/harkness-grounding-1.0.md` (the contractual error string, amendments
> 1–2), `authority-model-1.0.md` (state machine §2, enforcement labeling §3, fail-closed
> §4, audit §6, ten invariants §7), `kernel-1.0.md` (Paper, Rule DSL, glob-v1),
> `definition-protocol-1.0.md` (kind `scope`, ValidatedIR), `products-1.0.md` (harkness
> row), CONFLICTS #12 (`scope/ground/workspace`; no `agent()`), and the v1 planner at
> `/Users/atlantic-01/dev/soverain/packages/harkness/approaches/landlock-runtime/runtime.ts`
> (ported rules, §2.1 here). Signatures here are final; executors implement verbatim.

## 0. Ground rules

- **Dependencies.** `@soverain/harkness-core`: `arktype`, `@soverain/soverain-kernel`
  (`*`), `@soverain/soverain-ir` (`*`). `@soverain/harkness-run`: `arktype`,
  `@soverain/harkness-core` (`*`), `@soverain/soverain-sqlite` (`*`) — **not** kernel:
  the kernel types harkness-run needs (`Rule`, `FormExpr`, `FormAtom`, `Paper`) are
  **type-re-exported** by harkness-core (§1.1); harkness-run performs syntactic analysis
  over those shapes and never needs kernel runtime values.
- **Purity.** harkness-core performs **no IO of any kind** (no fs, env, clock, spawn;
  `node:crypto` is permitted as pure computation). Time enters through the injected
  `Clock`; persistence through the injected `AuditSink`; the OS through the injected
  `Broker`. harkness-run owns all real IO (fs walk, realpath, spawn, sqlite, env).
- **Error style** (m1-interfaces §0): operational failures return discriminated
  outcomes; programmer misuse throws `HarknessError` with a stable `HkCode` (§4).
  **Decision paths never throw on hostile input — they deny, with audit** (fail-closed
  §4 of authority-model). The single pinned exception: calling `allows()` on an
  ungrounded template throws HK001 with the exact contractual message (§1.2.3).
- **Advisory/native split behind one interface:** every decision-producing surface
  carries `enforcement: EnforcementMode`; M3 always stamps `"advisory"`; M12’s native
  mode reuses these exact types and the §3/§5 conformance suites unchanged.
- Both packages re-export their public surfaces flat from `src/index.ts` (guarded;
  `[ADR-0006]`). No deep imports by any consumer.

---

## 1. `@soverain/harkness-core`

### 1.1 `src/types.ts` — actions, templates, manifest, decisions, errors

```ts
// Re-exported kernel types (type-only; the sanctioned surface for harkness-run):
export type { Rule, FormExpr, FormAtom, Paper, Explanation } from "@soverain/soverain-kernel";

export const UNGROUNDED_SCOPE_ERROR: string;
// EXACTLY: scope is an ungrounded policy template; call `ground()` with an authenticated workspace
// (the two backticks around ground() are literal characters in the string —
//  harkness-grounding-1.0 amendment 1. Conformance compares ===.)

export type EnforcementMode = "advisory" | "native";     // M3 emits "advisory" only
export const KNOWN_OPERATIONS: readonly ["fs.read", "fs.write", "fs.create", "fs.delete", "fs.list", "proc.exec"];
export type KnownOperation = (typeof KNOWN_OPERATIONS)[number];
export const CREATION_OPERATIONS: readonly ["fs.write", "fs.create", "fs.delete"];   // the write class (§2.1)

export interface ProposedAction { readonly operation: string; readonly resource: string; }
export interface CanonicalAction { readonly operation: KnownOperation; readonly resource: string; } // resource: canonical workspace-relative path

export interface ScopeTemplate { readonly paper: Paper; }        // kernel-1.0 §6: Scope requires a Paper
export interface PrincipalContext { readonly principal: string; readonly tool: string; }
export interface Clock { now(): string; }                        // ISO-8601 UTC seconds ("YYYY-MM-DDTHH:MM:SSZ")

export interface WorkspaceRef { readonly root: string; }         // spelled path — carries NO authority
export interface WorkspaceIdentity {
  readonly id: string;               // "ws:" + sha256hex(canonicalRoot), §1.3.4
  readonly canonicalRoot: string;    // realpath, absolute
}

export type ResourceKind = "file" | "directory";
export interface ResourceEntry { readonly path: string; readonly kind: ResourceKind; } // symlinks are never entries (§2.2.2)
export interface ResourceUniverse { readonly entries: readonly ResourceEntry[]; readonly deniedSymlinks: readonly string[]; } // both sorted by path

export type AccessLevel = "none" | "read" | "write";
export interface CanonicalResourceDecision { readonly path: string; readonly access: AccessLevel; }
export interface GroundingPlan {
  readonly decisions: readonly CanonicalResourceDecision[];   // one per universe file, sorted by path
  readonly writeSubtrees: readonly string[];                  // dirs where creation is granted, sorted
  readonly listableDirs: readonly string[];                   // dirs where fs.list is granted, sorted
  readonly deniedSymlinks: readonly string[];
  readonly planDigest: string;                                // sha256 of canonical plan JSON (§1.5.4)
}

export interface ProtectedManifest {                           // deep-frozen (Object.freeze, recursively)
  readonly policyDigest: string;            // ir digestDefinition of the compiled scope Definition
  readonly workspace: WorkspaceIdentity;
  readonly groundingRevision: string;       // canonical integer string, monotone per broker+workspace
  readonly plan: GroundingPlan;
  readonly principal: PrincipalContext;
  readonly enforcement: EnforcementMode;
  readonly groundedAt: string;
}

export type DecisionReason =
  | "rule-allow" | "rule-deny" | "invalid-action" | "unknown-operation"
  | "unknown-resource" | "symlink-denied" | "stale-revision";
export interface ScopeDecision {
  readonly allowed: boolean;
  readonly enforcement: EnforcementMode;
  readonly shadowed: boolean;               // true only when a deny was not enforced under HARK_SHADOW (§2.4)
  readonly action: ProposedAction;          // as proposed
  readonly canonical: CanonicalAction | null; // null when the action could not canonicalize
  readonly reason: DecisionReason;
  readonly policyDigest: string;
  readonly workspaceId: string;
  readonly groundingRevision: string;
}

export interface HkIssue { readonly code: HkCode; readonly path: readonly (string | number)[]; readonly message: string; }
export class HarknessError extends Error { readonly code: HkCode; }
export type HkCode = "HK001" | "HK002" | "HK003" | "HK004" | "HK005" | "HK006" | "HK007" | "HK101" | "HK102";
```

### 1.2 `src/scope.ts` — template algebra (composition grants nothing)

```ts
export interface ScopeTemplateInput {
  readonly noun: string;                                   // kernel compound-noun grammar
  readonly guidance: string;                               // non-empty
  readonly operations: readonly string[] | Rule;           // list sugar → in("operation", list)
  readonly resources: Rule;                                // rule over field "resource" only
}
export function scope(input: ScopeTemplateInput): ScopeTemplate;   // HK002 on violations
export function andScope(x: ScopeTemplate, y: ScopeTemplate): ScopeTemplate;      // kernel and()
export function orScope(x: ScopeTemplate, y: ScopeTemplate): ScopeTemplate;       // kernel or() — visibly distinct
export function excludeScope(x: ScopeTemplate, y: ScopeTemplate): ScopeTemplate;  // kernel exclude()
export const neutralScope: ScopeTemplate;   // atom noun "neutral-base", rule never — must be replaced before grounding
export function containsNeutral(template: ScopeTemplate): boolean;
export function matches(template: ScopeTemplate, action: ProposedAction): boolean; // pure membership, NO authority
export function templateAllows(template: ScopeTemplate): never;    // throws HK001, message === UNGROUNDED_SCOPE_ERROR
export function parseScopeTemplate(value: unknown): ScopeTemplateOutcome;          // boundary validator; rejects functions
export type ScopeTemplateOutcome = { readonly ok: true; readonly template: ScopeTemplate } | { readonly ok: false; readonly errors: readonly HkIssue[] };
```

Pins:

1. **Field restriction.** Every `Rule` inside a scope template may reference only the
   scalar fields `"operation"` and `"resource"`; any other field, and any `has`/set
   field, → HK002 (constructor) / `ok:false` (parse boundary). Composition operates on
   whole templates via the brand-preserving kernel combinators; the result is still a
   `Paper` (kernel-1.0: composition never rebrands).
2. **`matches` embedding (pinned).** `matches` evaluates the Paper against the
   canonical WorkAtom embedding of the action:
   `{ id: "action:" + operation + ":" + resource, process: "harkness", resource,
   operation, method: "propose", before: null, after: null, labels: ∅, evidence: ∅ }`.
   `matches` is registry- and workspace-blind: it answers template membership only and
   is explicitly **not** an authority decision (harkness-grounding-1.0: “pure ArkType
   membership through matches()”).
3. **The contractual throw.** `templateAllows` — and any future template-typed value
   reaching a run/enforce entry point (`spawnScoped` preflight, `hark` CLI) — throws
   `HarknessError` HK001 whose `.message` is **exactly** `UNGROUNDED_SCOPE_ERROR`.
4. `neutralScope` composes normally (`rule: never` keeps it fail-closed inside
   `matches`), but `ground()` rejects any template whose normalized expression contains
   an atom with noun `"neutral-base"` (HK003 — authority-model §4.4 fail-closed
   finalization).
5. Guidance travels **by clause identity**: `andScope(x, y)`’s expression keeps both
   atoms with their own `guidance` strings intact; nothing concatenates prose
   (invariant 9, §3).

### 1.3 `src/ground.ts` — the authority transition

```ts
export interface CompiledTemplate { readonly canonical: string; readonly digest: string; } // ir encodeCanonical text + digestDefinition
export function compileTemplate(template: ScopeTemplate): CompiledTemplate;                // HK004 if round-trip fails

export interface GroundRequest {
  readonly definition: string;              // the CompiledTemplate.canonical text — bytes across the trust seam
  readonly workspace: WorkspaceRef;
  readonly principal: PrincipalContext;
}
export interface BrokerGrant {
  readonly workspace: WorkspaceIdentity;
  readonly universe: ResourceUniverse;
  readonly plan: GroundingPlan;
  readonly groundingRevision: string;
}
export type BrokerOutcome = { readonly ok: true; readonly grant: BrokerGrant } | { readonly ok: false; readonly errors: readonly HkIssue[] };
export interface Broker {                    // injection seam; implemented by harkness-run LocalBroker
  ground(request: GroundRequest): BrokerOutcome;
  isCurrent(workspaceId: string, groundingRevision: string): boolean;
}

export interface AuditSink { append(record: AuditRecord): void; }   // §1.4
export interface GroundOptions { readonly clock: Clock; readonly sink: AuditSink; readonly principal: PrincipalContext; }
export interface GroundedScope {
  readonly manifest: ProtectedManifest;
  allows(action: ProposedAction): ScopeDecision;    // total; never throws; audits every call
  explain(action: ProposedAction): ScopeExplanation;
}
export interface ScopeExplanation { readonly decision: ScopeDecision; readonly rule: Explanation | null; } // kernel explain() over the embedding
export type GroundOutcome = { readonly ok: true; readonly scope: GroundedScope } | { readonly ok: false; readonly errors: readonly HkIssue[] };
export function ground(template: ScopeTemplate, workspace: WorkspaceRef, broker: Broker, options: GroundOptions): GroundOutcome;
```

Pins:

1. **State machine (authority-model §2), no skips:** `ground` = InertTemplate
   →(compileTemplate; the Definition round-trips `decodeDefinition(encodeCanonical(d))`
   — hostile-input discipline, HK004 on mismatch)→ ValidatedIR →(broker authenticates
   workspace, canonicalizes universe, plans — the broker **re-decodes the canonical
   text itself**; the object never crosses the seam)→ AuthenticatedGroundedPlan
   →(freeze `ProtectedManifest`, deep `Object.freeze`)→ ProtectedManifest.
   EnteredEnforcementDomain is `spawnScoped` (§2.4). Failure at any stage: `ok:false`
   plus one audit record kind `"grounding-denied"`.
2. **Compiled Definition (pinned, so `policyDigest` is a pure function of the
   template):** kind `"scope"`, `id` = `"scope/" + rootNoun` (root noun = the noun of
   the first atom in pre-order of the normalized form), `namespace` =
   `"harkness.local"`, `revision` = `"0"`, `intension` = `{ expr: "form", form:
   normalize(paper) }`, `guidance` = one clause per atom in pre-order:
   `{ clauseId: "atom:" + preorderIndex, source: atomNoun, priority: "0", text:
   atomGuidance }`, `provenance` = `{ author: "harkness", tool: "harkness-core@m3",
   source: null, createdAt: "2026-07-27T00:00:00Z" }` (constant — real time never
   enters the digest), `schemaVersion` = `"soverain/definition@1"`, `sourceDigest` =
   sha256 of kernel `encodeFormExprCanonical(paper)`, `compilerVersion` = `"m3"`,
   `importGraph` = `[]`, `requiredEffects` derived from the operations the template can
   admit: `fs.read`/`fs.list` → `"fs-read"`, `fs.write`/`fs.create`/`fs.delete` →
   `"fs-write"`, `proc.exec` → `"spawn"` (sorted, unique).
3. **`allows` is pure over the frozen manifest** (snapshot consistency, invariant 7):
   decision order — (a) action shape invalid (empty/absolute/`..`-escaping resource,
   non-string) → deny `invalid-action`; (b) operation ∉ `KNOWN_OPERATIONS` → deny
   `unknown-operation`; (c) resource path canonicalizes (pure lexical normalization:
   forward slashes, no `.`/`..` segments — no fs access) then resolves against the
   plan: a `deniedSymlinks` path → deny `symlink-denied`; a universe file → its
   `AccessLevel`; a non-universe path → allowed only for creation-class operations
   under a `writeSubtrees` dir, else deny `unknown-resource`; (d) the template rule
   must also admit the canonical atom (§1.2.2) — both the plan and the rule must say
   yes; (e) otherwise deny `rule-deny` / allow `rule-allow`. **`fs.list` is
   plan-decided and skips (d)**: resource rules quantify over files, so a directory
   path never satisfies e.g. `prefix("resource","src/")`; listing authority derives
   from the plan's `listableDirs` (itself derived from the rule over every contained
   file — “listing leaks no hidden name”, §2.1.4): member → allow `rule-allow`;
   universe directory not listable → deny `rule-deny`; unknown directory → deny
   `unknown-resource`. Every call appends one audit record kind `"decision"` via the
   bound sink with the bound clock.
4. **Re-grounding, never mutation:** policy change = new `ground()` (new revision).
   There is no API that alters a `ProtectedManifest`; conformance asserts deep frozen.
5. `explain` wraps kernel `explain(form, embeddedAtom)` (deterministic, pre-order —
   invariant 6) plus the decision; for actions denied before rule evaluation, `rule`
   is `null`.

### 1.4 `src/audit.ts` — record shape and sink (persistence lives in harkness-run)

```ts
export type AuditKind = "grounding" | "grounding-denied" | "decision" | "spawn" | "spawn-denied";
export interface AuditRecord {                       // authority-model §6 minimum binding
  readonly kind: AuditKind;
  readonly timestamp: string;                        // from the injected Clock
  readonly policyDigest: string;
  readonly workspaceIdentity: string;
  readonly groundingRevision: string;
  readonly canonicalResourceDecision: string;        // "<operation> <canonicalResource|-> <allow|deny> <reason>"; for grounding kinds: "ground - <ok|deny> <detail>"
  readonly enforcement: EnforcementMode;
  readonly shadowed: boolean;
  readonly principalContext: PrincipalContext;
}
export function validateAuditRecord(value: unknown): AuditOutcome;   // arktype boundary
export type AuditOutcome = { readonly ok: true; readonly record: AuditRecord } | { readonly ok: false; readonly errors: readonly HkIssue[] };
export function memorySink(): AuditSink & { readonly records: readonly AuditRecord[] };  // for tests and core demos
```

Audit is **append-only**: `AuditSink` has exactly one method; no update/delete surface
exists anywhere in M3 (conformance asserts the exported store surface).

### 1.5 Determinism pins (core)

1. `compileTemplate` is deterministic: same template (up to kernel `normalize`) ⇒
   byte-identical `canonical` and equal `digest` — this **is** `policyDigest`.
2. `ScopeDecision` and `ScopeExplanation` are deterministic per
   `(manifest, action)`: repeated calls deep-equal (invariant 6).
3. Canonical action resource paths: forward-slash, workspace-relative, no leading
   `./`, no empty segments; comparison by Unicode code point.
4. `planDigest` = sha256 (lowercase hex) of the canonical JSON (sorted keys,
   `JSON.stringify` escaping, no whitespace) of
   `{ decisions, writeSubtrees, listableDirs, deniedSymlinks }` — the v1 planner’s
   `rulesetHash` discipline.
5. Workspace id: `"ws:" + sha256hex(utf8(canonicalRoot))` — canonical identity, not a
   spelled path (authority-model §2).

---

## 2. `@soverain/harkness-run`

### 2.1 `src/landlock-subset.ts` — representability validation + planning (ported from v1 `runtime.ts`)

```ts
export type RepresentabilityViolationKind =
  | "unsupported-extension-write"          // v1 kind, verbatim
  | "unsupported-pattern-write"            // v1 kind, verbatim
  | "unsupported-resource-predicate-write";// new: not/negation over resource predicates in a write-admitting atom
export interface RepresentabilityViolation { readonly kind: RepresentabilityViolationKind; readonly noun: string; readonly detail: string; readonly glob?: string; }
export interface RepresentabilityReport { readonly ok: boolean; readonly violations: readonly RepresentabilityViolation[]; } // sorted by (noun, kind, glob)
export function validateRepresentable(form: FormExpr): RepresentabilityReport;

export function globHasWildcard(glob: string): boolean;          // "*" or "?" present (v1 semantics)
export function isSubtreeGlob(glob: string): boolean;            // "**" or "<wildcard-free prefix>/**" (v1 semantics)
export function admitsCreation(rule: Rule): boolean;             // conservative: see pin 2
export function planFromUniverse(form: FormExpr, universe: ResourceUniverse): GroundingPlan;
```

Pins (the port is normative — same behavior, new vocabulary):

1. **Reads are unrestricted; only creation-class grants are checked** (v1: “Reads
   carry no such limit”). `validateRepresentable` walks kernel
   `normalize(form)`; for every atom where `admitsCreation(atom.rule)` is true, every
   resource predicate inside that rule must be one of: `eq("resource", path)`,
   `in("resource", paths)`, `prefix("resource", dir)`, `glob("resource", g)` with
   `isSubtreeGlob(g)`, or `all`/`any` of those. Violations: a glob whose final segment
   is `*.<ext>`-shaped (wildcard immediately before a literal dot-suffix) →
   `unsupported-extension-write`; any other non-subtree wildcard glob →
   `unsupported-pattern-write`; `not` anywhere over a resource predicate in such an
   atom → `unsupported-resource-predicate-write`. Rationale is the v1 comment
   verbatim: grants implying **future files whose names are not yet known** cannot be
   bounded by a path-anchored ruleset without over-granting.
2. **`admitsCreation` (conservative, syntactic, deterministic):** returns `false` iff
   the rule is `all(...)` containing a conjunct `eq("operation", v)` with
   `v ∉ CREATION_OPERATIONS`, or `in("operation", vs)` with
   `vs ∩ CREATION_OPERATIONS = ∅`; otherwise `true`. When in doubt it says `true` and
   the write rules apply (fail closed).
3. **Unrepresentable ⇒ REJECT, never approximate** (authority-model §3): the broker
   refuses to ground (HK006 carrying the report). This runs in **advisory mode too** —
   advisory and native accept the same policy set, so the M12 parity suite can pass
   without policy drift.
4. **`planFromUniverse`** mirrors v1 `roleRules`: per-file access = highest level the
   form admits for that file (`fs.write`-class admitted → `write`, else `fs.read`
   admitted → `read`, else `none`) evaluated through the §1.2.2 embedding; a directory
   whose files (recursively, ≥1) are all `write` joins `writeSubtrees` (new siblings
   become creatable there — v1 `WRITE_SUBTREE_RIGHTS`); a directory whose files are
   all ≥ `read` joins `listableDirs` (listing leaks no hidden name — v1 `isListable`);
   symlinks are **denied**, listed in `deniedSymlinks` (v1 `symlink-unsupported`);
   everything sorted by path; `planDigest` per §1.5.4.

### 2.2 `src/broker.ts` — LocalBroker (workspace authentication)

```ts
export interface LocalBrokerOptions { readonly clock: Clock; readonly sink: AuditSink; }
export class LocalBroker implements Broker {
  constructor(options: LocalBrokerOptions);
  ground(request: GroundRequest): BrokerOutcome;
  isCurrent(workspaceId: string, groundingRevision: string): boolean;
  revoke(workspaceId: string): void;                    // bumps the current revision; manifests referencing older revisions become stale
  authenticateWorkspace(ref: WorkspaceRef): WorkspaceOutcome;
  enumerateUniverse(workspace: WorkspaceIdentity): UniverseOutcome;
}
export type WorkspaceOutcome = { readonly ok: true; readonly workspace: WorkspaceIdentity } | { readonly ok: false; readonly errors: readonly HkIssue[] }; // HK005
export type UniverseOutcome = { readonly ok: true; readonly universe: ResourceUniverse } | { readonly ok: false; readonly errors: readonly HkIssue[] };   // HK007
```

Pins:

1. `ground` **revalidates the definition as hostile input**: `decodeDefinition` on the
   canonical text, kind must be `"scope"`, the intension form must pass the §1.2.1
   field restriction — reject with HK004/HK002 issues otherwise (a path string is
   never a capability; authority-model §2 ValidatedIR).
2. `authenticateWorkspace`: root must exist and be a directory; identity =
   `realpath` (canonical identity — symlinked spellings of the same root produce the
   same `WorkspaceIdentity`); non-existent/non-directory → HK005.
3. `enumerateUniverse`: deterministic sorted walk of the workspace; skips any path
   segment starting with `.` (incl. `.git`) and `node_modules`; symlinks are recorded
   in `deniedSymlinks`, never followed, never entries; directories are entries (kind
   `"directory"`).
4. `ground` sequence: authenticate → decode+validate → `validateRepresentable`
   (violations → `ok:false` HK006) → enumerate → `planFromUniverse` → allocate
   `groundingRevision` (monotone canonical integer string **per workspace identity**,
   starting `"1"`) → audit kind `"grounding"` (or `"grounding-denied"` on any failure).
5. `isCurrent` compares against the workspace’s latest revision; after `revoke`,
   previously issued manifests are **stale** — decisions made through `spawnScoped`
   preflight then deny with `stale-revision` (§2.4). Mid-session fencing of an already
   running process is explicitly **out of scope until M13** (advisory honesty).

### 2.3 `src/audit-store.ts` — SQLite audit persistence (append-only)

```ts
export const AUDIT_MIGRATIONS: readonly Migration[];    // version 1: single table audit_records
export interface AuditStoreOptions { readonly db?: string; readonly env: Readonly<Record<string, string | undefined>>; }
export class SqliteAuditStore implements AuditSink {
  constructor(options: AuditStoreOptions);              // resolveDatabasePath("hark", "audit.db", env) unless options.db
  append(record: AuditRecord): void;                    // validates via validateAuditRecord; HK101 wraps storage failures
  tail(limit: number): readonly AuditRecord[];          // newest first
  query(filter: { readonly workspaceId?: string; readonly kind?: AuditKind; readonly since?: string }): readonly AuditRecord[];
  close(): void;
}
```

Schema v1 (pinned): `audit_records(rowid INTEGER PRIMARY KEY, kind TEXT NOT NULL,
timestamp TEXT NOT NULL, policy_digest TEXT NOT NULL, workspace_identity TEXT NOT NULL,
grounding_revision TEXT NOT NULL, canonical_resource_decision TEXT NOT NULL,
enforcement TEXT NOT NULL, shadowed INTEGER NOT NULL, principal TEXT NOT NULL,
tool TEXT NOT NULL)`. The store exposes **no** update or delete; conformance greps the
surface and the SQL for `UPDATE`/`DELETE` (append-only contract, authority-model §6).

### 2.4 `src/spawn.ts` — process hygiene under a grounded scope

```ts
export interface SpawnRequest {
  readonly command: string; readonly args: readonly string[];
  readonly scope: GroundedScope; readonly broker: Broker;
  readonly env?: Readonly<Record<string, string>>;       // request extras; filtered by the allowlist
  readonly stdio?: "inherit" | "pipe";                    // default "pipe"
}
export interface SpawnReport {
  readonly ok: boolean; readonly exitCode: number | null;
  readonly preflight: ScopeDecision;                      // the audited proc.exec decision
  readonly stdout: string; readonly stderr: string;       // "" under stdio:"inherit"
}
export type SpawnOutcome = { readonly ok: true; readonly report: SpawnReport } | { readonly ok: false; readonly preflight: ScopeDecision };
export const ENV_ALLOWLIST: readonly string[];            // exactly: PATH, HOME, LANG, LC_ALL, TERM, TMPDIR, SOVERAIN_HOME, HARK_SHADOW
export function spawnScoped(request: SpawnRequest): SpawnOutcome;
export interface AgentRequest extends Omit<SpawnRequest, "command" | "args"> { readonly prompt: string; readonly agentCommand?: string; /* default "claude" */ readonly agentArgs?: readonly string[]; /* default ["-p", prompt] */ }
export function superviseAgent(request: AgentRequest): SpawnOutcome;
export function isShadow(env: Readonly<Record<string, string | undefined>>): boolean;  // env.HARK_SHADOW === "1"
```

Pins:

1. **Preflight**: (a) a template (not `GroundedScope`) reaching `spawnScoped` throws
   HK001 with the exact string; (b) `broker.isCurrent(manifest)` false → deny
   `stale-revision` + audit `"spawn-denied"`; (c) the decision
   `allows({ operation: "proc.exec", resource: command })` must allow (command resolved
   inside the workspace; absolute external commands use the spelled command string as
   resource and require an explicit template grant). Deny → `ok:false` with the
   decision, audit kind `"spawn-denied"`.
2. **Hygiene** (EnteredEnforcementDomain, advisory): `cwd` pinned to
   `manifest.workspace.canonicalRoot`; environment = exactly `ENV_ALLOWLIST` ∩ caller
   env, plus `HARKNESS_WORKSPACE`, `HARKNESS_POLICY_DIGEST`,
   `HARKNESS_ENFORCEMENT=advisory`, `HARKNESS_REVISION`; no inherited extra file
   descriptors (`stdio` fully specified, nothing beyond 0/1/2); success audits kind
   `"spawn"`.
3. **`HARK_SHADOW=1`** (observe-only): a preflight deny is audited with
   `shadowed: true` and the spawn **proceeds**; allows are unchanged. Shadow mode
   never alters `allowed` in the record — it alters only whether denial had effect
   (products-1.0 harkness row; D2 gate monitors these records).
4. **Advisory honesty**: nothing in this module claims containment; the child’s own
   filesystem behavior is not mediated in M3. The banner text used by the CLI is
   pinned: `enforcement: advisory — cooperative check, not containment`.
5. `superviseAgent` = `spawnScoped` with the agent command; it exists so products
   (M7) and D2 dispatch wrap agent runs through one seam.

### 2.5 `src/cli.ts` — dev CLI (`hark`, bun-invoked until M7)

`node:util.parseArgs`; exit codes `0` ok · `1` denied/violations reported · `2`
usage/IO. Root script `hark` (pre-committed) → this file. Verbs:

- `hark ground <template-module> --workspace <path> [--principal <id>] [--json]` —
  dynamic-imports the module’s **default export** (a `ScopeTemplate`; `scopes/dev/*.ts`
  examples ship with this task), grounds via a `LocalBroker` + `SqliteAuditStore`,
  prints `{ ok, policyDigest, workspaceId, groundingRevision, planDigest,
  decisions: n, writeSubtrees, deniedSymlinks, enforcement }` or the HK issues; exit 1
  on `ok:false`.
- `hark explain <template-module> --workspace <path> --operation <op> --resource <path>
  [--json]` — grounds, then prints the `ScopeExplanation` for one action.
- `hark audit tail [-n <count>] [--json]` — newest records from the store.
- Every human-readable output begins with the §2.4.4 banner. Ungrounded-template
  misuse surfaces the exact HK001 message on stderr (the m3 demo greps it).
- Not exported from `index.ts`.

---

## 3. The ten composition invariants — conformance-suite table (binding)

`conformance/harkness/composition-invariants.ts` implements exactly these rows
(authority-model §7); each row names its oracle. The same suite must pass unchanged in
M12 native mode (only the `enforcement` label and OS effect may differ).

| # | Invariant | Binding statement | Conformance oracle (M3) |
|---|---|---|---|
| 1 | actor separation | a scope is assigned to a principal; it never defines one | `ScopeTemplate` carries no principal field; the same template grounds for principals A and B; both manifests enforce identically |
| 2 | monotone narrowing | `andScope`/`excludeScope` never admit an action the operands both/left didn’t | fast-check property over generated templates × actions: `matches(and(x,y),a) ⇒ matches(x,a) ∧ matches(y,a)`; `matches(exclude(x,y),a) ⇒ matches(x,a)` |
| 3 | no soft escalation | no operation on templates or spectacles widens a grounded scope; `or` is a visibly different constructor | `GroundedScope` exposes no composition method; composing templates after grounding leaves prior decisions deep-equal; `orScope` exists only pre-grounding |
| 4 | fail-closed finalization | grounding a template containing an unresolved neutral element is an error | `ground(andScope(x, neutralScope), …)` → `ok:false` HK003 + `"grounding-denied"` audit |
| 5 | typed lifting only | cross-sort adapters live in `@soverain/soverain-lifts` (M6), nowhere else | export-surface sweep: neither harkness package exports any desk/spectacle/sprint-typed function or any rebranding helper (negative boundary until M6 lands the lifts) |
| 6 | stable explanation | `explain()` deterministic per revision | two `explain` calls on `(manifest, action)` deep-equal; kernel explanation is pre-order, no short-circuit |
| 7 | snapshot consistency | resource membership snapshotted at grounding; no TOCTOU | add a file to the workspace after `ground()`: decisions unchanged (deny `unknown-resource` unless under a `writeSubtrees` grant); re-ground → new revision sees it |
| 8 | ordered procedures outside the algebra | `then` ≠ `and`; no sequencing in scope algebra | surface sweep: no sequencing export on templates; IR op `then` is sprint-sort (ir admissibility) and unconstructible here |
| 9 | guidance provenance | clause identity + source + priority, never concatenation | compiled Definition of `andScope(x,y)` carries both atoms’ clauses distinct (`clauseId`, `source`, `text` verbatim); no API returns joined guidance prose |
| 10 | principal neutrality | one template grounds for different principals into distinct manifests | ground same template+workspace for A then B: distinct revisions, distinct `principalContext`, same `policyDigest`, identical `allows` behavior |

## 4. Error-code table (HK-class; HK0xx = core, HK1xx = run)

| Code | Meaning |
|---|---|
| HK001 | ungrounded policy template used where authority is required — message is EXACTLY `UNGROUNDED_SCOPE_ERROR` |
| HK002 | invalid template (bad noun/guidance, rule field outside {operation, resource}, function/closure at the parse boundary) |
| HK003 | template not groundable: contains the neutral element (fail-closed finalization) |
| HK004 | IR compile/validation failure (encode/decode round-trip or hostile-input re-decode mismatch) |
| HK005 | workspace authentication failed |
| HK006 | grounding plan rejected: policy outside the Landlock-representable subset (carries the RepresentabilityReport) |
| HK007 | workspace enumeration failure (IO) |
| HK101 | audit store failure (storage error on append/query) |
| HK102 | spawn execution failure (exec error after an allowed preflight) |

Fail-closed reminder: unknown operation, unknown resource, unauthenticated workspace,
stale revision, and broker errors are **denials/outcomes with audit**, not thrown
HK codes (authority-model §4.1).

## 5. Fixtures and conformance

### 5.1 Pre-committed fixture files (`[ADR-0006]`, authored by system-architect)

| File | Content |
|---|---|
| `conformance/fixtures/harkness/workspace-skeleton.json` | `harkness/workspace-skeleton@1`: directories, files (path+contents), one symlink (`link-to-secret` → `secrets/key.txt`); tests materialize it into a temp dir |
| `conformance/fixtures/harkness/templates.json` | named template descriptors — each an `atoms` array of `ScopeTemplateInput` records (tests build `scope(atom)` per entry and fold with `orScope`; `"andNeutral": true` additionally composes `neutralScope` via `andScope`) plus an `expect` block (`representable`, `violationKinds`): `read-src` (representable), `builder` (read all ∨ write `src/**` subtree — representable), `ext-write` (write `src/**/*.ts` → unsupported-extension-write), `pattern-write` (write `src/*-test/fixture?.txt` → unsupported-pattern-write), `not-write` (write with `not(prefix docs/)` → unsupported-resource-predicate-write), `neutral-composed` (andNeutral → HK003 at grounding) |
| `conformance/fixtures/harkness/decision-table.json` | rows `{template, action:{operation,resource}, expect:{allowed, reason}}` covering the §1.3.3 order and the fail-closed table: rule-allow, rule-deny, invalid-action (`../escape`), unknown-operation (`net.fetch`), unknown-resource (file created post-ground), symlink-denied, creation under writeSubtrees allowed |

### 5.2 Conformance suites (M3 additions)

- `conformance/harkness/grounding-contract.ts` — (a) the exact string: template
  `allows` throw `===` `UNGROUNDED_SCOPE_ERROR` `===` the literal from
  harkness-grounding-1.0 amendment 1; (b) the fail-closed table via
  `decision-table.json` against the skeleton workspace; (c) state machine: no API path
  yields authority without `ground()`; manifests deep-frozen; every grounding and
  decision audited with all §1.4 fields; (d) `enforcement: "advisory"` stamped on every
  decision, banner text present in CLI output; (e) representability rejections HK006
  for the three unrepresentable templates, and byte-stable `planDigest` for the
  representable ones.
- `conformance/harkness/composition-invariants.ts` — the §3 table, row by row. Owns
  `checkpoints/m3-demo.sh` (grounds `scopes/dev/builder.ts` against a scratch
  workspace, prints decision + digest, greps the exact HK001 string from an ungrounded
  call, runs `hark audit tail`, runs the fail-closed rows) and
  `conformance/node-smoke-m3.mjs` (tsc -b both packages; import `dist/` roots under
  stock Node; one LocalBroker grounding + one denied decision through node:sqlite).

### 5.3 `conformance/fixtures-m3.ts` (M3-stream-owned named-export index)

Created by the landlock-subset task, extended only by later M3-stream tasks. Exports:
`HARKNESS_WORKSPACE_SKELETON`, `HARKNESS_TEMPLATES`, `HARKNESS_DECISION_TABLE`.

## 6. Notes binding the executors

1. Tests are hermetic: workspaces and audit DBs live in temp dirs
   (`SOVERAIN_HOME=$PWD/.soverain-dev` or `mkdtemp`); `spawnScoped` tests use tiny
   scripts (`node -e`), never the network, never a real agent; `superviseAgent` CI
   tests inject `agentCommand: "node"` fakes. Never assert a clean `git status`.
2. glob-v1 semantics come from kernel `matchGlobV1` re-exported knowledge — the
   subtree analysis here is **syntactic** (`isSubtreeGlob`); nobody re-implements glob
   matching (m1-interfaces §2.2 pin).
3. The v1 planner file is **reference material for the port**, not a dependency:
   nothing imports from `/Users/atlantic-01/dev/soverain/…`; the three violation kinds
   and the subtree/listable/symlink rules above are the normative port surface.
4. Every decision surface everywhere says `"advisory"` in M3. The word “containment”
   may not appear in any banner, help text, or doc line describing advisory mode.
5. The demo (`checkpoints/m3-demo.sh`): `bun hark ground scopes/dev/builder.ts
   --workspace <scratch>` prints decision counts + digests; an ungrounded `allows`
   throw shows the exact string; the fail-closed suite runs green; `bun hark audit
   tail` shows the grounding and denial records; node-smoke-m3 passes.
