# m5-interfaces — the pre-committed Wave-C M5 public-interface contract

> **Status:** binding for all M5 TaskRequests · ADR-0012 · 2026-08-15 (system-architect).
> Package (NEW): `@soverain/memore-core` at `packages/memore-core`. Normative sources:
> `specs/normative/products-1.0.md` (memore row — spectacles `{never, guarantee,
> guidance, modify}`, situation pairing, intersection composition with clause identity),
> `specs/normative/kernel-1.0.md` §3 (FormAtom/FormExpr), §5.4 (Note = the necessary core
> of Spectacle), §6 (necessity by construction: `Spectacle { note: Note }`),
> `specs/normative/definition-protocol-1.0.md` §1 (the Definition record), §2 (kind
> `spectacle`), §3 (`meet`, `govern`), §4 (canonical encoding + digest), §5 (prohibitions),
> `specs/normative/authority-model-1.0.md` §4.2 (composition can only narrow), §4.3
> (**guidance may never grant**), §7 (invariants 2, 3, 5, 9),
> `specs/normative/CONFLICTS.md` #9 (five nominal sorts; explicit adapters only), #12
> (harkness is `scope/ground/workspace`), and `README.md` §Memore (the authoring shapes).
> Consumed frozen: `specs/contracts/m1-interfaces.md` §2 (kernel) + §3 (ir),
> `m2-interfaces.md` §1 (`@soverain/soverain-sqlite`).
> Where this file names a signature, schema object, pinned string, SQL statement, or
> encoding rule, it is final: executors implement it verbatim. Changing anything here =
> contract change (new ADR + conformance update, architecture.md §5).

## 0. Ground rules

### 0.1 Package, dependencies, ADR tag

| Home | Dependencies | Dev dependencies | tsconfig references |
|---|---|---|---|
| `packages/memore-core` (`@soverain/memore-core`) | `arktype` `^2.2.0`, `@soverain/soverain-kernel` `*`, `@soverain/soverain-ir` `*`, `@soverain/soverain-sqlite` `*` | — (root-level `@types/bun`, `@types/node`, `fast-check`, `typescript`) | `../soverain-kernel`, `../soverain-ir`, `../soverain-sqlite` |

**Zero new npm dependencies in M5** — the plan's standing choice holds; there is no
`m5-dependency-entries.json` and no `dependency-registry.json` edit for this milestone.
Recorded declines (each rejected against an existing capability): `execa` /
`cross-spawn` (the shim's one spawn site is `node:child_process.spawnSync`, the m4
`systemGitRunner` precedent), `better-sqlite3` / `node-sqlite3-wasm` (the dual seam
`@soverain/soverain-sqlite` is law, ADR-0003 §2), `zod` / `valibot` (one validation
library per class — arktype), `uuid` / `nanoid` (every memore identity is a content
digest; a random id would break content-addressing), `handlebars` / `mustache` (guidance
is never rendered to a string by this package — §1.2.6).

**The ADR number is assumed.** ADR-0011 was consumed by the renown program close
(architecture.md §2.7), so the Wave-C interfaces ADR is expected to be **ADR-0012**.
If it lands under a different number, exactly two sites in this file change — the header
line above and the guarded-path tag in §0.5 — and nothing else. (Sibling mirrors are
named wherever a value appears twice; see §5.4.)

### 0.2 The must-not-depend law (the M5 boundary test)

`memore-core` **never** imports `@soverain/harkness-core`, `@soverain/harkness-run`,
`@soverain/writ-core`, `@soverain/renown-*`, or any `products/*` (architecture.md §1
must-not-depend row: *memore-core → any `harkness-*`*). A spectacle's `guarantee` is an
**IR reference**, not a live scope object; a spectacle's `never` is a **kernel rule**,
not a harkness template. Turning either into harkness authority is `@soverain/
soverain-lifts`' named, directional, revision-bound job (authority-model §7 invariant 5).
Conformance enforces this three ways (§5.2.3): a `package.json` dependency sweep, a
`src/**` import grep, and an export-surface sweep for authority vocabulary
(`allows`, `ground`, `grant`, `permit`, `workspace`, `enforce`).

### 0.3 Purity and IO

| Module | Permitted IO |
|---|---|
| `src/types.ts`, `src/compose.ts`, `src/tree.ts`, `src/ir.ts` | **none** — no fs, env, clock, spawn, network. `node:crypto` is permitted as pure computation (m3 §0 precedent). |
| `src/store.ts` | `@soverain/soverain-sqlite` only (which owns the fs/env contact). No direct `node:fs`. |
| `src/shim.ts` | the **sole** `node:child_process` site in the package (`systemCommandRunner`); nothing else in `src/**` may import it. |
| `src/cli.ts` | `node:fs` (reading input JSON), `node:util` (`parseArgs`), `node:process`. |

Time never enters memore-core: there is no `Clock` seam and no timestamp field on any
memore record. Provenance timestamps are supplied by the caller at IR compile time
(§1.4) and are the caller's problem, not memore's.

### 0.4 Error style, and the recorded IR-envelope gap

m1 §0 error style applies verbatim: hostile-input and operational boundaries return
discriminated outcomes; programmer misuse throws `MemoreError` with a stable `MmCode`
(§4). No `neverthrow`.

**Recorded gap (raised, not silently resolved).** `definition-protocol-1.0` §1 freezes the
Definition envelope and §4 makes decoding reject unknown fields, so the *roles* of a
spectacle's handling — which referenced definition is a `never` versus a `guarantee`, and
the `modify` obligations at all — **cannot ride the envelope**. Two smells were rejected:
encoding roles into `guidance` clauses (the abuse architecture.md discrepancy #7 already
named) and inventing an envelope field (a frozen-document change, and the Rust contract's
golden vectors). The adopted resolution, pinned in §1.4:

1. `memore-core` keeps its **own** canonical record `memore/spectacle@1` (§1.2.7). That
   record — not the Definition — is memore's identity.
2. `compileSpectacle` projects a spectacle to a `Definition<"spectacle">` whose
   `intension` carries the **situation only** (the half an IR consumer can honestly
   evaluate) and whose `importGraph` carries the definition-kind guarantees.
3. `Definition.sourceDigest` is set to `spectacleDigest(s)` — the field
   definition-protocol §1 defines as *"digest of the authoring source that produced this
   record"*. This is what makes Definition identity **total**: two spectacles differing
   only in `modify`, only in `never`, or only in a sealed guarantee compile to Definitions
   with different `sourceDigest` and therefore different `digestDefinition`. §5.2.2 pins
   exactly those three vectors.

The residual, stated honestly and not papered over: an IR consumer that reads only the
envelope sees the situation and the guarantee refs, and must ask memore for the rest.
Revisit if and when a Rust-side spectacle consumer exists (≥ M12).

### 0.5 Single-writer rules

| Path | Writer | Notes |
|---|---|---|
| `packages/memore-core/package.json`, `tsconfig.json` | pre-committed scaffold; task #1 is the manifest owner (expected: no edits) | §0.1 deps |
| `packages/memore-core/src/index.ts` | **task #7 only** (`cli.ts` — the stream's last package task), `[ADR-0012]` | m4 precedent |
| `packages/memore-core/src/<module>.ts` | exactly one task each (§6 map) | — |
| `conformance/memore/precedence-laws.test.ts` | task #8 only | the wave fan-in |
| `checkpoints/m5-demo.sh`, `conformance/node-smoke-m5.mjs` | task #8 only | the stream's only multi-file task |
| `conformance/fixtures/memore/**` | pre-committed at pre-dispatch, `[ADR-0012]` | §5.1 — no task writes a fixture |

**No `fixtures-m5.ts`** — suites use suite-local `new URL(...)` fixture constants
(architecture.md §4 addendum 6, standing since R2). No M5 task edits any existing source
file, any existing suite, `conformance/fixtures.ts`, the root `tsconfig.json`, or any
frozen golden. The root `package.json` gains one `memore` script, pre-committed at
pre-dispatch (dangling until task #7 merges — the Wave-B precedent, harmless).

### 0.6 Hermeticity

Temp `SOVERAIN_HOME` (`mkdtemp` outside the repo tree) or `db: ":memory:"` for every
store test; **never** `~/.memore`; never assert a clean `git status`; the shim's real-spawn
tests use `node -e` and never the network, never a real `git`. Every `--json` surface
carries a versioned `schema` string. Exit codes follow the house law **0 ok · 1 findings
(deny / conflicts reported) · 2 usage or environment**.

### 0.7 No computed golden is frozen in M5

Determinism is proven by comparing **two live computations**, never against a stored hex
literal. Rationale: the R4 lesson that a frozen artifact's regeneration path must be the
path that produced it — M5 sidesteps it by freezing only *inputs*. The only frozen bytes
this milestone adds are the §5.1 fixture inputs. `conformance/node-smoke-m5.mjs`
therefore asserts a **relation** between digests, never a literal (§5.3).

---

## 1. `@soverain/memore-core`

### 1.1 `src/types.ts` — the spectacle record, the boundary validator, the error class

```ts
// Re-exported kernel/ir types (type-only; the sanctioned surface for consumers):
export type { Note, FormExpr, FormAtom, Rule, CompoundNoun, WorkAtom, Explanation }
  from "@soverain/soverain-kernel";
export type { DefinitionRef, GuidanceClause, Sha256Hex, IntString, DefinitionId,
  RevisionId, NamespaceId, Provenance, Definition, EffectTag } from "@soverain/soverain-ir";

export const SPECTACLE_SCHEMA: "memore/spectacle@1";
export const TREE_SCHEMA: "memore/tree@1";

/** The harkness-liftable rule field subset (m3 §1.2 pin 1), pinned WITHOUT importing harkness. */
export const LIFTABLE_NEVER_FIELDS: readonly ["operation", "resource"];

/** A `never` is one FormAtom-shaped exclusion clause: it keeps its own name and prose. */
export interface NeverClause {
  readonly noun: CompoundNoun;   // kernel compound-noun grammar
  readonly rule: Rule;           // may reference ONLY LIFTABLE_NEVER_FIELDS (MM002 otherwise)
  readonly guidance: string;     // non-empty — why this exclusion exists
}

/** The hard requirement memore CARRIES and never evaluates (§1.2.5 pin 4). */
export type GuaranteeRef =
  | { readonly kind: "definition"; readonly ref: DefinitionRef }             // revision-bound IR reference
  | { readonly kind: "sealed"; readonly artifact: string; readonly digest: Sha256Hex }; // content-pinned script

/** Closed union; adding a member is a contract change (new ADR). */
export type ModifyObligation =
  | { readonly kind: "renown-annotation"; readonly rag: string };  // BARE rag name, v0.9 grammar, no leading "^"

export interface Handling {
  readonly never: readonly NeverClause[];        // sorted by noun; deduped
  readonly guarantee: readonly GuaranteeRef[];   // sorted by guaranteeKey; deduped
  readonly guidance: readonly GuidanceClause[];  // canonical order §1.2.3; deduped
  readonly modify: readonly ModifyObligation[];  // sorted by canonical JSON; deduped
}

export interface Spectacle {
  readonly schema: "memore/spectacle@1";
  readonly sources: readonly CompoundNoun[];   // sorted, deduped; authored = [noun]; neutral = []
  readonly situation: Note;                    // kernel-1.0 §6: a Spectacle requires a Note
  readonly handling: Handling;
}

export interface SpectacleInput {
  readonly noun: string;
  readonly situation?: Rule;                                       // default: `always`
  readonly guidance?: string | readonly string[];                  // clause texts, authored order
  readonly priority?: string;                                      // IntString, default "0"
  readonly never?: NeverClauseInput | readonly NeverClauseInput[];
  readonly guarantee?: GuaranteeRef | readonly GuaranteeRef[];
  readonly modify?: ModifyObligation | readonly ModifyObligation[];
}
export interface NeverClauseInput { readonly noun?: string; readonly rule: Rule; readonly guidance: string; }

export function spectacle(input: SpectacleInput): Spectacle;         // MM001–MM005 on violations
export function parseSpectacle(value: unknown): SpectacleOutcome;    // arktype boundary; rejects functions
export function guaranteeKey(g: GuaranteeRef): string;               // canonical JSON of the ref, single line
export function sealedGuarantee(artifact: string, bytes: Uint8Array): GuaranteeRef; // pure: sha256 of PROVIDED bytes

export type SpectacleOutcome =
  | { readonly ok: true; readonly spectacle: Spectacle }
  | { readonly ok: false; readonly errors: readonly MmIssue[] };

export interface MmIssue { readonly code: MmCode; readonly path: readonly (string | number)[]; readonly message: string; }
export class MemoreError extends Error { readonly code: MmCode; }
export type MmCode =
  | "MM001" | "MM002" | "MM003" | "MM004" | "MM005" | "MM006" | "MM007" | "MM008"
  | "MM101" | "MM102";

export const COMMAND_PATTERN: RegExp;   // /^[a-z0-9][a-z0-9._-]*$/ — a command NAME, never a path
export interface CommandBinding { readonly command: string; readonly treeDigest: Sha256Hex; }
```

Pins:

1. **Situation defaults open.** An omitted `situation` becomes
   `atom{ noun, rule: always, guidance }` — README §Memore's "unnamed coordinates stay
   open". This is what makes intersection composition non-surprising (`tdd` names no
   files and therefore subtracts nothing).
2. **`never` rules are restricted to `LIFTABLE_NEVER_FIELDS`** (`operation`, `resource`)
   — no other scalar field, no `has`/set field, at any depth. MM002 otherwise. Rationale
   (a forward pin that prevents rework): harkness scope rules carry exactly this
   restriction (m3 §1.2 pin 1), so `soverain-lifts`' future
   `spectacleNever→scopeExclusion` is **total**, never partial. The situation half is
   deliberately unrestricted — memore is memory, not authority, and a situation grants
   nothing.
3. **Clause identity is generated, never authored free-form.** `spectacle()` emits, for
   authored guidance index *i* (0-based): `clauseId = noun + "#" + zeroPad4(i)`,
   `source = noun`, `priority = input.priority ?? "0"`, `text` verbatim. Empty text →
   MM001. `zeroPad4(i)` is `String(i).padStart(4, "0")`; index ≥ 10000 → MM001.
   A never clause with no `noun` gets `noun + "-never-" + zeroPad4(j)`.
4. **`modify` normalization.** `rag` is accepted as `"^author"` or `"author"` and stored
   **bare**; the bare form must match the kernel's `compoundNounPattern` (identical to
   renown's v0.9 `ragNamePattern`, CONFLICTS #1) or MM004. Two vectors are required: the
   caret form and the bare form must produce byte-identical spectacles.
5. **`sealedGuarantee` is pure.** It hashes the bytes it is *given*; it never reads a
   file. The CLI reads the artifact (§1.7). This is what keeps `types.ts` IO-free while
   still supporting README's `guarantee: "./conformance/run-suite.ts"` authoring shape.
6. **`parseSpectacle` is the hostile-input boundary:** arktype-validated, unknown fields
   rejected, functions/closures/class instances rejected at any depth
   (definition-protocol §5 prohibition 1), rules re-validated through kernel `parseRule`
   (never re-implemented), and the §1.2.7 canonical re-encode compared — a record that
   does not round-trip is `ok:false`, never a silently repaired value.
7. **`COMMAND_PATTERN` forbids path separators.** A shim binds a command *name*; binding
   `/usr/bin/git` or `../evil` is MM006. Fail-closed by grammar.

### 1.2 `src/compose.ts` — intersection, the precedence ladder, digest

```ts
export const NEUTRAL_SITUATION_NOUN: CompoundNoun;      // exactly "neutral-memory"
export const neutralSpectacle: Spectacle;               // sources: [], situation: always-atom, empty handling
export function isNeutral(s: Spectacle): boolean;       // deep-equals neutralSpectacle

export function meet(x: Spectacle, y: Spectacle): Spectacle;               // definition-protocol §3 `meet`
export function meetAll(spectacles: readonly Spectacle[]): Spectacle;      // fold left; [] → neutralSpectacle

export type ConflictKind = "clause-identity" | "never-identity" | "sealed-artifact-digest";
export interface MemoreConflict {
  readonly kind: ConflictKind;
  readonly key: string;        // the colliding clauseId / never noun / sealed artifact path
  readonly left: string;       // canonical JSON of the left-hand value
  readonly right: string;      // canonical JSON of the right-hand value
}
export function conflicts(x: Spectacle, y: Spectacle): readonly MemoreConflict[]; // NEVER throws; sorted by (kind, key)

export function canonicalSpectacle(s: Spectacle): string;   // memore/spectacle@1 canonical JSON, single line
export function spectacleDigest(s: Spectacle): Sha256Hex;   // sha256(utf8(canonicalSpectacle(s))), lowercase hex
export function renderGuidance(s: Spectacle): readonly GuidanceClause[];  // canonical order — NEVER a joined string

export type Verdict = "forbidden" | "obligated" | "guided" | "inapplicable";
export interface Consultation {
  readonly verdict: Verdict;
  readonly applies: boolean;
  readonly excluded: readonly CompoundNoun[];        // nouns of every firing never clause, sorted
  readonly guarantees: readonly GuaranteeRef[];      // report-only, sorted
  readonly obligations: readonly ModifyObligation[]; // sorted
  readonly clauses: readonly GuidanceClause[];       // canonical order
}
export function applies(s: Spectacle, atom: WorkAtom): boolean;
export function consult(s: Spectacle, atom: WorkAtom): Consultation;
export function explainApplies(s: Spectacle, atom: WorkAtom): Explanation;  // kernel explain over the situation
export function isVacuous(s: Spectacle): boolean;                            // SOUND, not complete — pin 8
```

Pins:

1. **The unit short-circuit (pinned, load-bearing).** `meet(x, y)` first tests
   `isNeutral`: if `isNeutral(x)` return `y` verbatim, else if `isNeutral(y)` return `x`
   verbatim. Without this branch the unit law would hold only extensionally (kernel
   `normalize` cannot delete an `always`-ruled atom, only dedupe identical ones), and
   `spectacleDigest(meet(neutral, x)) !== spectacleDigest(x)`. With it, P7 (§3) holds on
   the nose, digest included.
2. **The merge (all four fields), otherwise:**
   - `situation` = kernel `and(x.situation, y.situation)` — kernel `normalize` flattens,
     dedupes by `encodeFormExprCanonical`, sorts by code point, and collapses a lone
     operand, so P4/P5/P6 (§3) hold **syntactically**, not merely extensionally.
   - `never` = union, deduped by `(noun, encodeRuleCanonical(rule), guidance)`, sorted by
     `noun` then `encodeRuleCanonical(rule)` (code point).
   - `guarantee` = union, deduped by `guaranteeKey`, sorted by `guaranteeKey`.
   - `modify` = union, deduped by canonical JSON, sorted by canonical JSON.
   - `guidance` = union, deduped by whole-clause deep equality, sorted by
     `(priority as integer ascending, source, clauseId)` — code-point order for the two
     string keys. **Lower priority binds tighter; 0 is the tightest.**
   - `sources` = union, deduped, sorted by code point.
3. **Canonical guidance order is the composite's order — authored order survives inside
   one source** because `clauseId` embeds the zero-padded authored index (§1.1 pin 3), so
   sorting by `clauseId` within a `(priority, source)` group reproduces it. This is how
   `meet` is commutative (definition-protocol §3) *and* clause order is significant
   (definition-protocol §1) at the same time — the apparent contradiction is resolved by
   canonical ordering, not by picking a side.
4. **Clause-identity collisions throw.** If `x` and `y` carry clauses with equal
   `clauseId` but any differing field, `meet` throws `MemoreError` MM005; likewise for
   never clauses sharing a `noun` with a differing rule or guidance. `conflicts(x, y)` is
   the non-throwing pre-check that reports exactly the same collisions — the CLI calls
   `conflicts` first and reports, then calls `meet`. A `sealed-artifact-digest` conflict
   (same `artifact`, different `digest`) is **reported only** and does not block `meet`:
   both refs survive in the composite (fail-closed — a changed pin narrows, never widens).
5. **The precedence ladder (binding):** `never` ≻ `guarantee` ≻ `modify` ≻ `guidance`.
   1. `never` is **additive and irremovable**: no exported function returns a spectacle
      whose never set is a proper subset of an input's.
   2. `guarantee` is additive and **never evaluated by this package**: no exported
      function takes a `GuaranteeRef` and returns a boolean, a decision, or a `Verdict`;
      no module outside `src/shim.ts` may spawn, and `shim.ts` spawns only the shimmed
      command. Executing a sealed guarantee is the runner's job (M6/M11), never memore's.
   3. `modify` is additive and **conditional on applicability**.
   4. `guidance` is additive and **inert**: composing a guidance-only spectacle leaves
      the other three fields byte-identical (authority-model §4.3 made mechanical).
6. **No joined-guidance API exists.** `renderGuidance` returns the clause array. There is
   no exported function returning a single string built from more than one clause's
   `text` (invariant 9 — guidance provenance, never concatenation). §5.2.3 sweeps the
   export surface for this.
7. **Canonical encoding `memore/spectacle@1` (pinned bytes).** UTF-8 JSON, single line,
   no insignificant whitespace, object keys sorted by code point at every level, arrays
   in the §1.2.2 significance order, `JSON.stringify` string escaping, LF-free. Top-level
   key order is therefore `handling`, `schema`, `situation`, `sources`; inside `handling`
   it is `guarantee`, `guidance`, `modify`, `never`. `situation` is spliced in as kernel
   `encodeFormExprCanonical(situation)`; each never clause's `rule` as
   `encodeRuleCanonical(rule)`. **Nobody re-implements a kernel serializer** (m4 §9
   rule 2).
8. **`consult` decision order (total, four-way, exhaustive):**
   (a) `!applies(s, atom)` → `"inapplicable"` with **all four lists empty**;
   (b) applies ∧ some never clause's rule `evaluate`s true on the atom → `"forbidden"`
   (`excluded` non-empty; guarantees/obligations/clauses are still reported — the caller
   needs them for the refusal message);
   (c) applies ∧ no never fires ∧ `modify` non-empty → `"obligated"`;
   (d) otherwise → `"guided"` (an empty clause list is legal).
   **`never` is gated by the situation.** "Absolute" describes composition (nothing
   removes a never), not evaluation — a spectacle scoped to `~/poetry` must not ban
   `eslint` everywhere. This distinction is the single most likely executor error in M5
   and is pinned here for that reason.
9. **`isVacuous` is sound, not complete** (ADR-0009 conditioned-claim form): it returns
   true iff the normalized situation is, or contains at any depth, an atom whose rule is
   `{ op: "never" }`. True ⇒ the spectacle applies to no atom. False does **not** imply
   the spectacle applies to something — deciding that needs a snapshot (kernel-1.0 §2).
   The doc comment says exactly this; no caller may treat `!isVacuous` as non-emptiness.

### 1.3 `src/tree.ts` — agent memory as a recursive tree

```ts
export const MAX_TREE_DEPTH: 32;

export interface SpectacleTree {
  readonly schema: "memore/tree@1";
  readonly node: Spectacle;
  readonly children: readonly SpectacleTree[];   // ordered by child treeDigest (code point); deduped
}
export function tree(node: Spectacle, children?: readonly SpectacleTree[]): SpectacleTree; // MM007
export function parseTree(value: unknown): TreeOutcome;      // arktype boundary; depth + duplicate fences
export function canonicalTree(t: SpectacleTree): string;     // memore/tree@1 canonical JSON, single line
export function treeDigest(t: SpectacleTree): Sha256Hex;     // Merkle: children contribute their digests only
export function treeSize(t: SpectacleTree): number;          // node count
export function treeDepth(t: SpectacleTree): number;         // 1 for a leaf

export interface TreePathNode { readonly depth: number; readonly digest: Sha256Hex; readonly spectacle: Spectacle; }
export function applicablePaths(t: SpectacleTree, atom: WorkAtom): readonly (readonly TreePathNode[])[];
export function resolve(t: SpectacleTree, atom: WorkAtom): Spectacle;
export function consultTree(t: SpectacleTree, atom: WorkAtom): Consultation;   // consult(resolve(t, atom), atom)

export type TreeOutcome =
  | { readonly ok: true; readonly tree: SpectacleTree }
  | { readonly ok: false; readonly errors: readonly MmIssue[] };
```

Pins:

1. **Descent is gated — this is what makes memory a tree rather than a bag.** A child is
   visited only when its parent's `applies` is true. If the root does not apply,
   `applicablePaths` is `[]` and `resolve` returns `neutralSpectacle`.
2. `applicablePaths` returns one path per **maximal** applicable descent, in pre-order of
   the child arrays. A node that applies but whose children do not contributes a path
   ending at itself. Paths are root-first, `depth` 0-based.
3. `resolve(t, atom)` = `meetAll` of the deduplicated union (by `spectacleDigest`) of every
   node appearing on any applicable path, folded in `(depth, digest)` order. Because
   `meet` is commutative and associative on the nose (§3 P4/P5), the fold order is
   observationally irrelevant and is pinned only for byte-reproducibility.
4. **Depth monotonicity (property).** For any atom, any applicable path, and any prefix
   *k* of it: `never`, `guarantee`, `modify`, and `guidance` of the prefix's resolution
   are subsets of the full path's. Deeper memories only narrow (authority-model §4.2
   applied to the tree).
5. **Fences:** `tree()` and `parseTree` reject a tree deeper than `MAX_TREE_DEPTH` and any
   parent holding two children with equal `treeDigest` (MM007). Cycles are unconstructible
   by shape — a child must already exist as a value — and `parseTree` is depth-bounded, so
   a hostile JSON cannot recurse the parser off the stack.
6. `treeDigest` = sha256 of the canonical JSON of
   `{ children: [<child treeDigest>…], node: <canonicalSpectacle>, schema }` — a Merkle
   digest: equal trees ⇒ equal digest, and a single leaf edit changes the root.

### 1.4 `src/ir.ts` — the Definition projection (`kind: "spectacle"`)

```ts
export interface CompileOptions {
  readonly namespace: string;          // e.g. "user", "memore.local"
  readonly revision: string;           // RevisionId grammar /^(0|[1-9][0-9]*)$/
  readonly provenance: Provenance;     // caller-supplied; memore reads no clock
  readonly compilerVersion: string;    // e.g. "memore-core@m5"
}
export function spectacleDefinitionId(s: Spectacle): DefinitionId;   // "spectacle/" + first 16 hex of spectacleDigest
export function compileSpectacle(s: Spectacle, options: CompileOptions): Definition<"spectacle">;  // MM008
export function compileTree(t: SpectacleTree, options: CompileOptions): readonly Definition<"spectacle">[]; // post-order
export function requiredEffectsOf(s: Spectacle): readonly EffectTag[];   // sorted, unique
```

Pins:

1. **The compiled record (pinned field by field, so `digestDefinition` is a pure function
   of the spectacle plus the caller's options):**
   `id` = `spectacleDefinitionId(s)`; `namespace` = `options.namespace`;
   `kind` = `"spectacle"`; `intension` = `{ expr: "form", form: normalize(s.situation) }`;
   `guidance` = `s.handling.guidance` **verbatim** in canonical order (no synthesis, no
   concatenation, no added clauses); `revision` = `options.revision`;
   `provenance` = `options.provenance`; `schemaVersion` = ir `SCHEMA_VERSION`;
   `sourceDigest` = **`spectacleDigest(s)`** (§0.4 pin 3);
   `compilerVersion` = `options.compilerVersion`;
   `importGraph` = every `guarantee` of kind `"definition"`, deduped, sorted by
   `(id, revision, digest)` code point; `requiredEffects` = `requiredEffectsOf(s)`.
2. **`requiredEffectsOf`:** `"fs-write"` when `modify` is non-empty; `"spawn"` when any
   guarantee is `kind: "sealed"`; otherwise `[]`. Sorted, unique. Nothing else — memore
   itself performs no effect.
3. **Round-trip discipline (hostile-input stance, m3 §1.3 pin 1 precedent):**
   `compileSpectacle` runs `decodeDefinition(encodeCanonical(d))` and throws MM008 unless
   the outcome is `ok:true` and the decoded record deep-equals `d`.
4. **No clock, no env.** Two `compileSpectacle` calls over the same inputs, separated in
   time, produce byte-identical canonical encodings. Conformance asserts this directly
   (not by inspection of the source).
5. `compileTree` emits one Definition per distinct node in **post-order** (children before
   parents), deduped by `spectacleDefinitionId`. Parent/child edges are *not* represented
   in the envelope (§0.4's recorded gap: `importGraph` records references but not the op
   that produced them); the tree shape lives in memore's own record and store.

### 1.5 `src/store.ts` — `spectacles.db` through the dual SQLite seam

```ts
export const MEMORE_MIGRATIONS: readonly Migration[];   // version 1 only
export interface StoreOptions { readonly db?: string; readonly env: Readonly<Record<string, string | undefined>>; }

export interface SpectacleSummary {
  readonly digest: Sha256Hex; readonly sources: readonly string[];
  readonly neverCount: number; readonly clauseCount: number; readonly guaranteeCount: number;
}

export class SpectacleStore {
  constructor(options: StoreOptions);              // resolveDatabasePath("memore", "spectacles.db", env) unless options.db
  put(s: Spectacle): Sha256Hex;                    // content-addressed; idempotent
  get(digest: Sha256Hex): Spectacle | null;        // re-verifies the digest on read (pin 3)
  list(): readonly SpectacleSummary[];             // sorted by digest
  putTree(t: SpectacleTree): Sha256Hex;            // stores every node + every edge; idempotent
  getTree(digest: Sha256Hex): SpectacleTree | null;
  bind(command: string, treeDigest: Sha256Hex): void;   // MM006 on bad grammar or unknown digest
  unbind(command: string): boolean;
  bindings(): readonly CommandBinding[];               // sorted by command
  forCommand(command: string): SpectacleTree | null;
  close(): void;
}
```

Schema v1 (pinned SQL; `user_version` 1):

```sql
CREATE TABLE spectacles (
  digest TEXT PRIMARY KEY, canonical TEXT NOT NULL, sources TEXT NOT NULL,
  never_count INTEGER NOT NULL, clause_count INTEGER NOT NULL, guarantee_count INTEGER NOT NULL);
CREATE TABLE spectacle_nodes (
  tree_digest TEXT PRIMARY KEY, spectacle_digest TEXT NOT NULL REFERENCES spectacles(digest));
CREATE TABLE spectacle_edges (
  parent_tree TEXT NOT NULL, ordinal INTEGER NOT NULL, child_tree TEXT NOT NULL,
  PRIMARY KEY (parent_tree, ordinal));
CREATE TABLE command_bindings (
  command TEXT PRIMARY KEY, tree_digest TEXT NOT NULL REFERENCES spectacle_nodes(tree_digest));
```

Pins:

1. **Content-addressed rows are immutable.** `put` is `INSERT OR IGNORE`; re-putting an
   identical spectacle leaves the row count unchanged and returns the same digest. There
   is **no** `UPDATE spectacles`, `UPDATE spectacle_nodes`, `UPDATE spectacle_edges`,
   `DELETE FROM spectacles`, or `DELETE FROM spectacle_nodes` anywhere in `src/**` —
   changing a memory means a new digest. §5.2.3 greps the SQL and the export surface.
   `command_bindings` is the single mutable table (`bind` upserts, `unbind` deletes).
2. `putTree` inserts every node's spectacle first, then the node rows, then the edges,
   inside one `db.transaction` — a partially stored tree is impossible.
3. **Read-side self-check.** `get(digest)` parses the stored `canonical` through
   `parseSpectacle` and asserts `spectacleDigest(parsed) === digest`; a mismatch is MM101
   (storage corruption), never a silently returned value.
4. `bind` requires the tree digest to resolve in `spectacle_nodes` (MM006 otherwise) —
   fail-closed; a command can never be bound to a memory the store does not hold.
5. All sqlite failures surface as MM101 wrapping the `SqliteError`; `SQ004`
   (database written by newer code) propagates as MM101 fail-closed, never as a repair.

### 1.6 `src/shim.ts` — command shims (plan pure, run injected)

```ts
export interface CommandInvocation { readonly command: string; readonly args: readonly string[]; readonly cwd: string; }
export function argvLine(invocation: CommandInvocation): string;      // [command, ...args].join(" ")
export function commandAtom(invocation: CommandInvocation): WorkAtom; // the pinned embedding, pin 1

export interface ShimPlan {
  readonly command: string;
  readonly decision: "allow" | "deny";
  readonly consultation: Consultation;
  readonly env: Readonly<Record<string, string>>;   // the child's complete environment
  readonly reason: string;                           // pinned strings, pin 4
}
export function planShim(t: SpectacleTree, invocation: CommandInvocation,
  callerEnv: Readonly<Record<string, string | undefined>>): ShimPlan;   // PURE

export interface CommandResult { readonly exitCode: number | null; readonly signal: string | null;
  readonly stdout: string; readonly stderr: string; }
export interface CommandRunner {
  run(invocation: CommandInvocation, env: Readonly<Record<string, string>>): CommandResult;
}
export const systemCommandRunner: CommandRunner;   // spawnSync — the package's ONLY child_process site
export interface ShimReport { readonly plan: ShimPlan; readonly result: CommandResult | null; }
export function runShim(t: SpectacleTree, invocation: CommandInvocation,
  runner: CommandRunner, callerEnv: Readonly<Record<string, string | undefined>>): ShimReport;

export const MEMORE_ENV_ALLOWLIST: readonly string[];  // exactly: PATH, HOME, LANG, LC_ALL, TERM, TMPDIR, SOVERAIN_HOME
export const SHIM_DENY_PREFIX: string;                 // exactly: memore: refused by never clause "
```

Pins:

1. **The command WorkAtom embedding (pinned; the shim's whole decidability rests on it):**
   ```
   { id: "cmd:" + argvLine, process: "memore-shim", resource: argvLine,
     operation: "proc.exec", method: command, before: null, after: null,
     labels: { "argv:" + i + ":" + args[i] for every i }, evidence: ∅ }
   ```
   `argvLine` joins with a single U+0020 and performs **no shell quoting**. Recorded
   ambiguity (published, not fixed): an argument containing a space makes `resource`
   ambiguous; the `labels` set carries every argument exactly, so a rule needing precision
   uses `has("labels", "argv:1:--force")`. One fixture pins both halves of this.
   `resource` carries the whole argv line — **not** just the command head — so
   `prefix("resource", "git rebase")` is expressible using only `LIFTABLE_NEVER_FIELDS`.
   **Forward pin for `soverain-lifts`:** projecting such a never onto harkness's
   `proc.exec` embedding (where `resource` is the command alone, m3 §2.4 pin 1) is
   information-losing and may only **widen the denial**; the lift declares that loss.
2. **`planShim` is pure** — it takes the caller's environment as data and returns the
   child's environment as data. It spawns nothing, reads nothing, and consults no clock.
3. **The child environment is exactly:** (`MEMORE_ENV_ALLOWLIST` ∩ `callerEnv`) plus
   `MEMORE_TREE_DIGEST` = `treeDigest(t)`;
   `MEMORE_SPECTACLES` = the resolved spectacle's `sources`, joined by `","`;
   `MEMORE_VERDICT` = the consultation verdict;
   `MEMORE_GUIDANCE` = canonical JSON **array of clause objects** (never prose, never
   joined — §1.2.6);
   `MEMORE_MODIFY` = canonical JSON array of obligations.
   Nothing else is inherited; no extra file descriptors.
4. **Decision and reason strings.** `decision` is `"deny"` iff the consultation verdict is
   `"forbidden"`, else `"allow"` (including `"inapplicable"`). On deny,
   `reason === SHIM_DENY_PREFIX + excluded[0] + "\""` — compared with `===` in
   conformance. On allow, `reason` is `""`.
5. **`runShim` never invokes the runner on a deny.** The conformance vector uses a
   counting fake runner and asserts `calls === 0` on deny and `calls === 1` on allow —
   the deny assertion is otherwise satisfiable by any failure (an empty tree, a parse
   error, a wrong command), so it is always paired with an exact
   `excluded` set and a positive allow witness over the same tree.
6. `systemCommandRunner` = `spawnSync(command, args, { cwd, env, encoding: "utf8",
   maxBuffer: 8 * 1024 * 1024 })`, `stdio` fully specified, nothing beyond 0/1/2. A spawn
   error after an allow is MM102.
7. **memore claims nothing about containment.** No banner, help line, or doc string in
   this package may describe a shim as containment or enforcement — a shim is a
   cooperative wrapper (authority-model §3's honesty rule, applied by analogy). The word
   "containment" appears nowhere in `packages/memore-core/**`.

### 1.7 `src/cli.ts` — the `memore` dev CLI (+ writes `src/index.ts` `[ADR-0012]`)

`node:util.parseArgs` + `node:fs`. Exit codes: `0` ok · `1` deny / conflicts reported ·
`2` usage or environment. Root script `memore` (pre-committed) → this file. Not exported
from `index.ts`.

**Argv splitting is done by the CLI, not by `parseArgs`** (pinned): the CLI splits its
argv on the **first** element equal to `"--"`; only the left side reaches `parseArgs`, and
the right side is the child argv **verbatim, never re-parsed**. `memore shim` and
`memore consult` require the `"--"` separator (exit 2 with a one-line usage otherwise).

| Verb | Argv (normative — the demo and suites use these exactly) | Envelope |
|---|---|---|
| `memore add <file.json> [--json]` | `memore add spectacles/git.json --json` | `memore-add/1` |
| `memore tree <file.json> [--json]` | `memore tree trees/dev.json --json` | `memore-tree/1` |
| `memore show <digest> [--json]` | `memore show <64-hex> --json` | `memore-show/1` |
| `memore ls [--json]` | `memore ls --json` | `memore-ls/1` |
| `memore meet <digestA> <digestB> [--json]` | `memore meet <64-hex> <64-hex> --json` | `memore-meet/1` |
| `memore bind <command> <tree-digest> [--json]` | `memore bind node <64-hex> --json` | `memore-bind/1` |
| `memore consult <command> -- <args…> [--json]` | `memore consult node --json -- --version` | `memore-consult/1` |
| `memore shim <command> -- <args…>` | `memore shim node -- --version` | plain passthrough; `--json` gives `memore-shim/1` |

Pins:

1. Every `--json` object is `{ ok: boolean, schema: "<name>", … }`. `memore meet` reports
   `{ ok, schema, digest, sources, clauses, never, guarantee, modify, conflicts }` and
   exits `1` when `conflicts` is non-empty (findings, not usage).
2. `memore add` accepts a `memore/spectacle@1` record **or** a `SpectacleInput`-shaped
   authoring record (discriminated by the presence of `schema`); a `guarantee` entry
   written as `{ kind: "sealed", artifact: "<path>" }` **without** a digest is sealed by
   the CLI: it reads the artifact relative to the input file's directory and calls
   `sealedGuarantee` (§1.1 pin 5). Missing file → exit 2.
3. `memore shim` exits with the child's exit code on allow (null exit code from a signal →
   exit 1), and exits `1` on deny after printing `plan.reason` to **stderr**. stdout on a
   non-`--json` allow is the child's stdout, byte-passed.
4. **`src/index.ts`** (this task, `[ADR-0012]`) re-exports, flat, everything declared in
   §1.1–§1.6 and nothing else. What is deliberately absent is part of the contract: no
   lift, no rebranding helper, no scope-typed value, no guidance-joining function, and no
   mutator over a stored spectacle.

---

## 2. What M5 deliberately does not build

Recorded fences, so no executor invents them and no reviewer expects them:

1. **`soverain-lifts` is not in M5.** Every cross-sort adapter — `spectacleNever →
   scopeExclusion`, `spectacleGuarantee → exclusion`, `deskSnapshot → resourceRule`,
   the CONFLICTS #10 hat-trick as an authenticated grant source — is a separate Wave-C
   fan-in that consumes M5's and M6's frozen surfaces. §1.1 pin 2 and §1.6 pin 1 exist
   precisely so that fan-in needs no rework here.
2. **memore never evaluates a guarantee** (§1.2.5 pin 5.2). Running a sealed artifact is
   the sprint runner's job (m6 §1.4).
3. **No `spectacle(a, b)` variadic composition function.** README §Memore's
   `spectacle(git_merge_no_breaking, commit_message)` is product-level sugar (Mesmer /
   the user's `sva` module); the core API is `spectacle(input)` to construct and
   `meet`/`meetAll` to compose. Recorded deviation from the README's spelling.
4. **No prompt rendering, no distillation, no rag retrieval.** `mesmer distill` /
   `mesmer match` are M10 (products-1.0 memore row).
5. **No `ProcessDefinition`.** The `govern` op (spectacle × process-def,
   definition-protocol §3) has no counterpart to govern until a process kind exists;
   deferred with `ProcessRun`/`ProcessResult` to M11.

---

## 3. The precedence laws — conformance-suite table (binding)

`conformance/memore/precedence-laws.test.ts` implements exactly these rows. Every row
names its oracle **and its non-vacuity witness** — the observable that makes the row fail
if the implementation degenerates. Rows P4–P7 are syntactic deep equality of the whole
`Spectacle` record (digest included), which kernel `normalize` makes achievable.

| # | Law | Binding statement | Oracle + non-vacuity witness |
|---|---|---|---|
| P1 | monotone narrowing | `never/guarantee/modify` of `meet(x,y)` equal the deduped union of the operands' | fast-check over generated spectacles: set equality **and** `never(meet).length === 2` for the pinned pair whose operands each contribute exactly one distinct clause (exactly-N, not "non-empty") |
| P2 | guidance never widens | for a guidance-only `g`, `meet(x,g).handling.{never,guarantee,modify}` is **byte-identical** to `x`'s | `canonicalSpectacle` slice comparison; witness: `x` carries ≥1 of each hard field, `g` carries 2 clauses, and the clause count is asserted to grow by exactly 2 |
| P3 | hard half is report-complete | a `sealed-artifact-digest` conflict is reported and **both** refs survive in the composite | exactly one conflict of that kind naming the artifact; `guarantee(meet).length === 2` |
| P4 | commutativity | `meet(x,y)` deep-equals `meet(y,x)`; digests equal | pair whose authored clause orders **and** priorities differ, so a naive concat implementation fails |
| P5 | associativity | `meet(meet(x,y),z)` deep-equals `meet(x,meet(y,z))` | three spectacles each contributing one distinct hard element and one clause at a distinct priority |
| P6 | idempotence | `meet(x,x)` deep-equals `x` | `x` with ≥2 clauses, ≥1 never, ≥1 guarantee, ≥1 modify — a de-dup bug in any list shows |
| P7 | unit | `meet(neutralSpectacle,x)` `===`-equals `x` by digest **and** deep equality | §1.2 pin 1's short-circuit; witness: `spectacleDigest` equality, which fails without the branch |
| P8 | clause provenance | the clause multiset of `meet(x,y)` equals the union of the operands' clause multisets, field for field | exact multiset comparison of `{clauseId, source, priority, text}`; plus a grep proving no exported function joins two clause texts |
| P9 | digest sensitivity | `spectacleDigest(meet(x,y)) === spectacleDigest(meet(y,x))` **and** `!== spectacleDigest(x)` when `y` contributes anything | both legs required; the second leg is what stops a constant-digest bug from passing |
| P10 | applicability gating | `consult` returns `"inapplicable"` with four empty lists exactly when `applies` is false | every "empty list" assertion in the suite is paired with a positive-witness atom on the **same** spectacle where the list is non-empty |
| P11 | tree depth monotonicity | prefix resolutions are subsets of full-path resolutions, field by field | fast-check over generated depth-≤4 trees; witness fixture `depth-3-gated` asserts the never set grows `0 → 1 → 2` at depths 1/2/3 |
| P12 | tree gating | a child whose parent does not apply is never on any path | fixture `sibling-disjoint`: an atom matching only the second child returns exactly one path of length 2, and `resolve` contains **neither** the first child's clause nor its never |

## 4. Error / exit-code law (MM-class; MM0xx pure, MM1xx IO)

| Code | Meaning |
|---|---|
| MM001 | invalid spectacle input (bad noun, empty guidance text, bad priority, clause index ≥ 10000, empty never guidance) |
| MM002 | `never` rule references a field outside `LIFTABLE_NEVER_FIELDS` (`operation`, `resource`) at any depth, or uses a `has`/set-field op |
| MM003 | invalid guarantee (malformed `DefinitionRef`, non-hex digest, empty artifact path, `..` in an artifact path) |
| MM004 | invalid modify obligation (rag outside the v0.9 grammar, unknown obligation kind) |
| MM005 | clause-identity collision — same `clauseId` with differing content, or same never `noun` with a differing rule/guidance |
| MM006 | invalid command binding (command outside `COMMAND_PATTERN`, or unknown tree digest) |
| MM007 | invalid spectacle tree (depth > `MAX_TREE_DEPTH`, duplicate child digest under one parent) |
| MM008 | IR compile failure (encode/decode round-trip mismatch) |
| MM101 | store failure (sqlite error, digest self-check mismatch on read, `SQ004` fail-closed) |
| MM102 | shim execution failure (runner error **after** an allowed plan) |

Fail-closed reminder: a denied shim, an inapplicable spectacle, a vacuous situation, and a
conflict report are **outcomes**, not thrown codes. Exit codes: `0` ok · `1` findings
(deny, conflicts) · `2` usage / environment.

## 5. Fixtures and conformance

### 5.1 Pre-committed fixture inputs (`[ADR-0012]`, committed before the first M5 dispatch)

The architect writes md/json only; nothing here needs another format.

| File | Content |
|---|---|
| `conformance/fixtures/memore/spectacles.json` | a named map of `SpectacleInput` records: **`git-no-rebase`** (never `prefix("resource","git rebase")`, 2 guidance clauses at priority "0"); **`commit-message`** (guidance only, 1 clause at priority "1"); **`attributed`** (modify `renown-annotation` rag `"^author"` — the caret-normalization vector); **`attributed-bare`** (identical, rag `"author"` — must produce a byte-identical spectacle); **`sealed-suite`** (sealed guarantee, artifact `conformance/run-suite.ts`, a pinned 64-hex digest); **`sealed-suite-drift`** (same artifact, different digest — the P3 conflict vector); **`def-guarantee`** (a `{kind:"definition"}` ref with pinned id/revision/digest); **`poetry`** (situation `prefix("resource","eslint")` + never + guidance — the situation-gating vector); **`vacuous`** (situation rule `never`); **`collide-a`/`collide-b`** (same `clauseId`, differing `text` — the MM005 vector); **`bad-never-field`** (never rule on `method` — the MM002 vector); **`bad-rag`** (modify rag `"Author"` — the MM004 vector) |
| `conformance/fixtures/memore/precedence-table.json` | rows `{ name, left, right, expect: { neverNouns, guaranteeKeys, modifyCanonical, clauseIds, conflicts, sources } }` covering P1–P9. **Every `expect` list is an exact set scoped to that row's two named operands — never to the whole fixture file** (§5.4) |
| `conformance/fixtures/memore/trees.json` | `memore/tree@1`-shaped records: **`depth-3-gated`** (root applies to any `node` invocation, child to `node --version`, grandchild to `node --version --json`; each level adds exactly one never and one clause — the P11 witness); **`sibling-disjoint`** (two children with disjoint situations — the P12 witness); **`duplicate-child`** (MM007 vector); **`deep-33`** (depth fence vector) |
| `conformance/fixtures/memore/consult-table.json` | rows `{ tree, invocation: { command, args }, expect: { verdict, excluded, obligationKinds, clauseIds } }` covering all four §1.2.8 verdicts, the situation-gated never (`poetry` denies only inside its situation), and the space-containing-argument ambiguity vector |

### 5.2 Conformance suites

**5.2.1 Per-module package suites** (`packages/memore-core/test/*.test.ts`, one per task,
authored by tdd-developer and mirrored byte-exact in each task's `test_content`): the
signature-level behavior of §1.1–§1.7, driven from `conformance/fixtures/memore/**` via
suite-local `new URL(...)` constants.

**5.2.2 The `sourceDigest` totality vectors** (in the ir task's suite and re-asserted in
the fan-in): three pairs of spectacles differing **only** in `modify`, only in `never`, and
only in a sealed guarantee. For each pair: `intension` bytes are **equal** (the situation
is identical — this is the leg that proves the vectors are hitting the real hazard),
`sourceDigest` differs, and `digestDefinition` differs. Without the `intension`-equality
leg the test would pass for the wrong reason.

**5.2.3 `conformance/memore/precedence-laws.test.ts`** (the wave fan-in): the §3 table row
by row; the §1.2.8 consult table; the §0.2 boundary sweep — (a) `package.json`
`dependencies` contains no `@soverain/harkness-*`, no `@soverain/writ-core`, no
`@soverain/renown-*`; (b) `grep` over `packages/memore-core/src/**` finds no such import
and no `node:child_process` import outside `src/shim.ts`; (c) the root export surface
matches §1.7 pin 4 exactly and contains no authority vocabulary
(`allows|ground|grant|permit|enforce`) and no guidance-joining function; (d) `grep` over
`src/**` finds no `UPDATE spectacles`, `UPDATE spectacle_nodes`, `UPDATE spectacle_edges`,
`DELETE FROM spectacles`, or `DELETE FROM spectacle_nodes` (§1.5 pin 1); (e) the word
"containment" appears nowhere in the package. Owns `checkpoints/m5-demo.sh` and
`conformance/node-smoke-m5.mjs`.

### 5.3 `checkpoints/m5-demo.sh` + `conformance/node-smoke-m5.mjs`

The demo runs under a temp `SOVERAIN_HOME` (`mktemp -d`) and touches nothing in the repo:

1. `bun memore add` the `git-no-rebase`, `commit-message`, and `attributed` records →
   three digests printed.
2. `bun memore meet <git-no-rebase> <commit-message> --json` → prints the composed digest,
   the clause list **in canonical order with both sources' clauseIds intact**, and an
   empty conflicts array; then the same call with the operands swapped, and the demo
   asserts the two digests are equal (P4/P9, proven by two live computations — §0.7).
3. `bun memore meet <sealed-suite> <sealed-suite-drift> --json` → exit `1` with exactly
   one `sealed-artifact-digest` conflict (the findings exit code, demonstrated).
4. `bun memore tree` the `depth-3-gated` record; `bun memore bind node <treeDigest>`.
5. **The shimmed command runs with injected guidance:**
   `bun memore shim node -- -e "process.stdout.write(process.env.MEMORE_GUIDANCE ?? '')"`
   prints the clause **JSON array** (never joined prose) and exits `0`.
6. **The shimmed command is refused:** `bun memore shim node -- --version` exits `1` and
   prints the exact `SHIM_DENY_PREFIX` line on stderr (the tree's grandchild never fires).
7. `bun memore ls --json` shows the stored memories.

Recorded environment assumption: `node` resolves on `PATH` (the repo floor is Node ≥ 24;
the existing demos already assume `bunx tsc`).

`conformance/node-smoke-m5.mjs`: `bunx tsc -b packages/memore-core`; import the `dist/`
root under stock Node; two pure ops, **no pinned hex literal** (§0.7) —
`spectacleDigest(meet(a,b)) === spectacleDigest(meet(b,a))` and
`spectacleDigest(meet(a,b)) !== spectacleDigest(a)`, over two spectacles built inline from
the §5.1 records.

### 5.4 Sibling mirrors (the inversion-bomb register)

Values that appear in more than one place. A change to any one of them must be made at
**every** listed site in the same commit; nothing else in the wave duplicates a value.

| Value | Sites |
|---|---|
| The Wave-C ADR number | this file's header; §0.5's guarded-path tag |
| `LIFTABLE_NEVER_FIELDS` | `src/types.ts`; §1.1 pin 2; the MM002 row of §4; the `bad-never-field` fixture |
| `SHIM_DENY_PREFIX` | `src/shim.ts`; §1.6 pin 4; the demo's step 6 grep |
| `MAX_TREE_DEPTH` | `src/tree.ts`; §1.3 pin 5; the `deep-33` fixture |
| The `sealed-suite` artifact digest | `spectacles.json` (twice: `sealed-suite`, and `sealed-suite-drift` as the *differing* value); `precedence-table.json`'s P3 row |
| Exact-set assertions over `spectacles.json` | **only** `precedence-table.json` and `consult-table.json`, and always scoped to named entries. No suite asserts a count over the whole file; adding a fixture entry therefore inverts **zero** sites |

## 6. Task → contract-section map (8 tasks; strictly sequential within the stream)

| # | task.file | depends_on | Contract § | Shared-file writes | Size |
|---|---|---|---|---|---|
| 1 | `packages/memore-core/src/types.ts` | — (M5 manifest owner; expected: none) | §1.1, §4 | — | 3st, 22t |
| 2 | `packages/memore-core/src/compose.ts` | #1 | §1.2, §3 P1–P10 | — | 4st, 32t |
| 3 | `packages/memore-core/src/tree.ts` | #2 | §1.3, §3 P11–P12 | — | 3st, 22t |
| 4 | `packages/memore-core/src/ir.ts` | #2 | §1.4, §0.4, §5.2.2 | — | 3st, 20t |
| 5 | `packages/memore-core/src/store.ts` | #3, #4 | §1.5 | — | 3st, 24t |
| 6 | `packages/memore-core/src/shim.ts` | #5 | §1.6 | — | 3st, 24t |
| 7 | `packages/memore-core/src/cli.ts` | #6 | §1.7 | `memore-core/src/index.ts` `[ADR-0012]` | 3st, 20t |
| 8 | `conformance/memore/precedence-laws.test.ts` | #7 | §3, §5.2.2, §5.2.3, §5.3 | owns `checkpoints/m5-demo.sh`, `conformance/node-smoke-m5.mjs` | 3st, 26t |

**25 subtasks, ~190 tests** (tdd-developer finalizes; `number_of_tests` must equal the
mechanically verified suite totals — standing rule). One module boundary per task; one
commit per subtask, in order. Tasks #3 and #4 are file-disjoint and depend only on #2, so
they **may** be scheduled in parallel; the table lists the conservative serialization,
which is the standing within-stream rule. Each task's `subagent_context` = its contract
sections plus only the `specs/normative/*` sections named there — nothing else, no
full-repo context.
