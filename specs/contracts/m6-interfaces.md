# m6-interfaces — the pre-committed Wave-C M6 public-interface contract

> **Status:** binding for all M6 TaskRequests · ADR-0012 · 2026-08-15 (system-architect).
> Package (NEW): `@soverain/sprint-core` at `packages/sprint-core`. Normative sources:
> `specs/normative/products-1.0.md` (**sprint row — CONFLICTS #6: the build-spec heading
> "Spectacles" is corrected to Sprint; "spectacle" is exclusively Memore's unit**; the
> Print product row: runs logged to a DB that future agents mine, **improvement is
> proposal-only, never auto-promoted**), `specs/normative/CONFLICTS.md` #6 and #9,
> `specs/normative/kernel-1.0.md` §5.5 (Print = the necessary core of Sprint: "which
> WorkAtoms are valid single Sprint transitions"; tissue = judgement about what makes the
> transition acceptable), §6 (`Sprint { print: Print; execute?; next }`), §7 (no ordering
> in the algebra), `specs/normative/definition-protocol-1.0.md` §1–§3 (`then` :
> sprint × sprint lives outside the commutative algebra; kind `sprint`), §5
> (prohibitions), `specs/normative/authority-model-1.0.md` §1 ("Sprint executes — and
> nothing becomes authority except through `ground()`"), §6 (audit honesty), §7
> (invariants 5, 6, 8), and `README.md` §Sprint (spine as a content-addressed pinned
> evaluator; tissue interpreted by the ambient judge; `next` as a linked list).
> Consumed frozen: `specs/contracts/m1-interfaces.md` §2 (kernel) + §3 (ir),
> `m2-interfaces.md` §1 (`@soverain/soverain-sqlite`).
> Where this file names a signature, schema object, pinned string, SQL statement, marker,
> or encoding rule, it is final: executors implement it verbatim. Changing anything here =
> contract change (new ADR + conformance update, architecture.md §5).

## 0. Ground rules

### 0.1 Package, dependencies, ADR tag

| Home | Dependencies | Dev dependencies | tsconfig references |
|---|---|---|---|
| `packages/sprint-core` (`@soverain/sprint-core`) | `arktype` `^2.2.0`, `@soverain/soverain-kernel` `*`, `@soverain/soverain-ir` `*`, `@soverain/soverain-sqlite` `*` | — (root-level `@types/bun`, `@types/node`, `fast-check`, `typescript`) | `../soverain-kernel`, `../soverain-ir`, `../soverain-sqlite` |

**Zero new npm dependencies in M6** — no `m6-dependency-entries.json`, no
`dependency-registry.json` edit. Recorded declines: `execa` / `cross-spawn` (the one spawn
site is `node:child_process.spawnSync`, the m4 `systemGitRunner` precedent — and injecting
a `Spawner` is the contract anyway), `better-sqlite3` (the dual seam is law, ADR-0003 §2),
`@anthropic-ai/sdk` / any model SDK (the Judge is an injected seam; the only shipped
provider that touches a model shells a CLI behind an interlock — r2 §2.4 precedent),
`zod` / `valibot` (one validation library — arktype), `uuid` / `nanoid` (a run id is a
content digest, §1.2 pin 2), `p-queue` / `async` (execution is synchronous, §1.6 pin 7),
`diff` / `jsondiffpatch` (a proposal carries text and a rationale, never a computed patch —
`sprint-core` must not look like it can apply one).

**The ADR number is assumed.** ADR-0011 was consumed by the renown program close
(architecture.md §2.7), so the Wave-C interfaces ADR is expected to be **ADR-0012**. If it
lands under a different number, exactly two sites change — this header and the
guarded-path tag in §0.5 (§5.4's mirror register).

### 0.2 The must-not-depend law and the two injection seams

`sprint-core` **never** imports `@soverain/harkness-core`, `@soverain/harkness-run`,
`@soverain/writ-core`, `@soverain/memore-core`, `@soverain/renown-*`, a future
`@soverain/soverain-llm`, or any `products/*` (architecture.md §1: *sprint-core →
harkness-run or soverain-llm* is a must-not-depend edge). Both seams are **interfaces
declared here and implemented upstream**; dependency arrows never flow toward
implementations:

- **`Spawner`** (§1.4). `sprint-core` ships `systemSpawner` (plain `spawnSync`) and
  `recordedSpawner` (fixtures). A `kind: "scoped"` spawner backed by harkness-run's
  `spawnScoped` is constructed by the **Print product (M11)** and injected; sprint-core
  never constructs one and carries no authority vocabulary.
- **`Judge`** (§1.3). `sprint-core` ships `recordedJudge` (the CI default) and
  `commandJudge` (subprocess, **interlocked**). A multi-adapter provenance package
  (`@soverain/soverain-llm`) may later implement `Judge` and be injected; §2 records why
  it is not in M6.

Conformance enforces the boundary three ways (§5.2.3): a `package.json` dependency sweep,
a `src/**` import grep, and an export-surface sweep for authority vocabulary
(`allows`, `ground`, `grant`, `permit`, `enforce`, `scope`).

### 0.3 Purity, IO, and the CI-never-spawns-a-model law

| Module | Permitted IO |
|---|---|
| `src/types.ts`, `src/manifest.ts` | **none** — no fs, env, spawn, network. `node:crypto` permitted as pure computation. Time enters only through the injected `Clock`. |
| `src/judge.ts` | `node:child_process` **only inside `commandJudge`**, and only behind the §1.3 interlock. |
| `src/spawner.ts` | `node:child_process` **only inside `systemSpawner`**. |
| `src/store.ts` | `@soverain/soverain-sqlite` only. No direct `node:fs`. |
| `src/run.ts` | **none directly** — every effect flows through the injected `Spawner`, `Judge`, `Clock`, `RunStore`, and `readArtifact`. |
| `src/cli.ts` | `node:fs`, `node:util` (`parseArgs`), `node:process`. |

**`SPRINT_JUDGE` is never set by any suite, fixture, harness, or demo step.** CI never
spawns a model (the `RENOWN_JUDGE` discipline, r2 §2.4.2, carried forward verbatim under a
package-local name). The only two `node:child_process` import sites in the package are
`systemSpawner` and `commandJudge`; §5.2.3 greps for exactly that.

### 0.4 Error style, and two recorded envelope/shape gaps

m1 §0 error style applies verbatim: hostile-input and operational boundaries return
discriminated outcomes; programmer misuse throws `SprintError` with a stable `SpCode`
(§4). No `neverthrow`.

**Gap 1 — the IR envelope records references, not the op that produced them.**
`definition-protocol-1.0` §3 defines `then` : sprint × sprint, and §1 freezes
`importGraph` as `DefinitionRef[]`. A compiled step Definition can therefore record *that*
it references its successor, not *that the reference is a `then` edge*. Resolution (§1.2
pin 6): the chain order lives in `sprint-core`'s own canonical record
`sprint/definition@1`, whose digest is carried into every compiled step Definition's
`sourceDigest`; `importGraph` is used as the reproducibility key only. Identical to the
gap m5 §0.4 records for spectacle roles — one finding, one resolution shape, raised once.

**Gap 2 — a run manifest is not an IR Definition.** `definition-protocol-1.0` §2 makes the
`process` kind three objects (`ProcessDefinition` / `ProcessRun` / `ProcessResult`) whose
`ProcessBody` requires five revision-bound refs (`goal`, `substrate`, `criteria`, `method`,
`scope`). M6 has no desk, no scope, and no spectacle ref to bind, so a run manifest cannot
be a well-formed `process` record. Resolution: `sprint/run-manifest@1` is a
**sprint-core-local** frozen record (§1.2); `ProcessRun`/`ProcessResult` are deferred to
M11 (Print), where a real scope and desk exist. Recorded, not silently skipped.

### 0.5 Single-writer rules

| Path | Writer | Notes |
|---|---|---|
| `packages/sprint-core/package.json`, `tsconfig.json` | pre-committed scaffold; task #1 is the manifest owner (expected: no edits) | §0.1 deps |
| `packages/sprint-core/src/index.ts` | **task #7 only** (`cli.ts` — the stream's last package task), `[ADR-0012]` | m4 precedent |
| `packages/sprint-core/prompts/tissue-judgment.md` | **task #3 only** | the reviewable prompt artifact (§1.3 pin 5); a **C-checkpoint handoff item** |
| `packages/sprint-core/src/<module>.ts` | exactly one task each (§6 map) | — |
| `conformance/sprint/manifest-freeze.test.ts` | task #8 only | the wave fan-in |
| `checkpoints/m6-demo.sh`, `conformance/node-smoke-m6.mjs` | task #8 only | the stream's only multi-file task |
| `conformance/fixtures/sprint/**`, `examples/hello/**`, `examples/hello.sprint.json` | pre-committed at pre-dispatch, `[ADR-0012]` | §5.1 — no task writes a fixture |

**No `fixtures-m6.ts`** — suite-local `new URL(...)` constants (architecture.md §4
addendum 6). No M6 task edits any existing source file, any existing suite,
`conformance/fixtures.ts`, the root `tsconfig.json`, or any frozen golden. The root
`package.json` gains one `sprint` script, pre-committed at pre-dispatch (dangling until
task #7 merges — Wave-B precedent).

### 0.6 Hermeticity

Temp `SOVERAIN_HOME` (`mkdtemp` outside the repo tree) or `db: ":memory:"` for every store
test; temp workspaces staged outside the repo tree; **never** `~/.sprint`; never assert a
clean `git status`; never the network. Every `--json` surface carries a versioned `schema`
string. Exit codes follow the house law **0 ok · 1 findings (a run that did not pass) ·
2 usage or environment**. Every timestamp field (`frozenAt`, `startedAt`, `endedAt`,
`provenance.at`) is **excluded from every determinism assertion** (r2 §7.3 discipline).

### 0.7 No computed golden is frozen in M6

Determinism is proven by comparing **two live computations**, never against a stored hex
literal — the R4 lesson that a frozen artifact's regeneration path must be the path that
produced it, sidestepped by freezing only inputs. The one exception is unavoidable and is
handled explicitly: a chain fixture pins its spine artifacts by digest, so the fixture JSON
and the example JSON both carry a hex that must match the artifact bytes. Those are
**inputs authored together by tdd-developer** (§5.1), and their two occurrence sites are
named in §5.4.

---

## 1. `@soverain/sprint-core`

### 1.1 `src/types.ts` — sprint `{spine, tissue, next}`, the boundary validator, the error class

```ts
// Re-exported kernel/ir types (type-only; the sanctioned surface for consumers):
export type { Print, FormAtom, FormExpr, Rule, CompoundNoun, WorkAtom, Explanation }
  from "@soverain/soverain-kernel";
export type { DefinitionRef, Sha256Hex, IsoUtcTimestamp, IntString, DefinitionId,
  Provenance, Definition, EffectTag, GuidanceClause } from "@soverain/soverain-ir";

export const SPRINT_SCHEMA: "sprint/definition@1";
export const MAX_CHAIN_LENGTH: 64;

/** A pinned evaluator: a content-addressed deterministic artifact (README §Sprint). */
export interface Spine {
  readonly kind: "script";        // closed union of one in v1; "model" is a recorded fence (§2.4)
  readonly artifact: string;      // workspace-relative, forward slashes, no leading "/", no ".." segment
  readonly digest: Sha256Hex;     // sha256 of the artifact bytes — the pin that keeps the hard half hard
  readonly args: readonly string[];
}

export interface SprintStep {
  readonly noun: CompoundNoun;   // unique within the chain
  readonly print: Print;         // kernel-1.0 §5.5: which WorkAtoms are valid transitions — the DETERMINISTIC gate
  readonly spine: Spine;
  readonly tissue: string;       // non-empty natural-language judgement criteria — the SOFT half
}

export interface SprintChain {
  readonly schema: "sprint/definition@1";
  readonly noun: CompoundNoun;
  readonly steps: readonly SprintStep[];   // authored order IS the `next` order; length 1..MAX_CHAIN_LENGTH
}

export interface SprintStepInput {
  readonly noun: string;
  readonly spine: { readonly artifact: string; readonly digest: string; readonly args?: readonly string[] };
  readonly tissue: string;
  readonly print?: Rule;         // default: eq("operation", "sprint.step") — the always-admissible gate is NOT the default (pin 4)
  readonly guidance?: string;    // FormAtom guidance for the Print; default: the tissue's first line
}
export function sprintStep(input: SprintStepInput): SprintStep;                       // SP001
export function sprintChain(noun: string, steps: readonly SprintStep[]): SprintChain; // SP001/SP002
export function parseSprintChain(value: unknown): SprintChainOutcome;                 // arktype boundary; rejects functions
export function canonicalChain(chain: SprintChain): string;   // sprint/definition@1 canonical JSON, single line
export function chainDigest(chain: SprintChain): Sha256Hex;   // sha256(utf8(canonicalChain))
export function nextOf(chain: SprintChain, ordinal: number): SprintStep | null;   // the `next` pointer, made total

export type SprintChainOutcome =
  | { readonly ok: true; readonly chain: SprintChain }
  | { readonly ok: false; readonly errors: readonly SpIssue[] };

export interface SpIssue { readonly code: SpCode; readonly path: readonly (string | number)[]; readonly message: string; }
export class SprintError extends Error { readonly code: SpCode; }
export type SpCode =
  | "SP001" | "SP002" | "SP003" | "SP004" | "SP005" | "SP006" | "SP007" | "SP008" | "SP009"
  | "SP101" | "SP102" | "SP103";

export interface Clock { now(): IsoUtcTimestamp; }   // "YYYY-MM-DDTHH:MM:SSZ" exactly
```

Pins:

1. **`next` is an ordered array, not a recursive object** (recorded deviation from
   README §Sprint's `next: Sprint | null`). Rationale: a self-referential object cannot be
   canonically encoded without cycle handling, cannot be arktype-validated without
   recursion-depth games, and would let a hostile JSON recurse the parser off the stack.
   A linked list and an ordered array are the same structure; `nextOf(chain, i)` restores
   the pointer view and is total (`null` past the end). `then` remains outside the
   commutative algebra (kernel-1.0 §7, definition-protocol §3) — there is **no** `and`,
   `or`, `meet`, or `join` over chains anywhere in this package, and §5.2.3 sweeps for it.
2. **Artifact paths are fenced:** workspace-relative, forward slashes, no leading `/`, no
   `.` or `..` segment, no empty segment, non-empty. SP001 otherwise. A spine artifact can
   never address outside the run workspace by spelling.
3. **`MAX_CHAIN_LENGTH = 64`; duplicate step nouns are SP002.** Both fences are checked by
   `sprintChain` and again by `parseSprintChain` (hostile input arrives as JSON).
4. **The default Print is not vacuous.** An omitted `print` becomes
   `atom{ noun: step.noun + "-transition", rule: eq("operation", "sprint.step"),
   guidance }` — true for a well-formed step atom, false for anything else. It is **not**
   `always`: a gate that cannot fail is a gate that proves nothing, and §3 G1's witness
   depends on the default gate being a real predicate over the §1.4 embedding.
5. **Canonical encoding `sprint/definition@1` (pinned bytes):** UTF-8 JSON, single line,
   keys sorted by code point at every level, `JSON.stringify` escaping, no insignificant
   whitespace. Each step encodes as `{"noun":…,"print":<encodeFormExprCanonical>,
   "spine":{"args":[…],"artifact":…,"digest":…,"kind":…},"tissue":…}`; the chain as
   `{"noun":…,"schema":…,"steps":[…]}`. Kernel serializers are spliced in, never
   re-implemented (m4 §9 rule 2).
6. `parseSprintChain` rejects unknown fields, functions/closures/class instances at any
   depth (definition-protocol §5 prohibition 1), re-validates every `print` through kernel
   `parseFormExpr`, and compares the canonical re-encode — a record that does not
   round-trip is `ok:false`, never a silently repaired value.

### 1.2 `src/manifest.ts` — the frozen run manifest (nothing executes before freeze)

```ts
export const RUN_MANIFEST_SCHEMA: "sprint/run-manifest@1";

export interface JudgeBinding {
  readonly provider: "recorded" | "command";
  readonly promptVersion: string;      // PROMPT_VERSION (§1.3)
  readonly promptDigest: Sha256Hex;    // sha256 of prompts/tissue-judgment.md bytes
}
export interface SpawnerBinding {
  readonly kind: "system" | "recorded" | "scoped";
  readonly enforcement: "none" | "advisory" | "native";   // a LABEL the caller supplies — sprint-core enforces nothing
}
export interface ManifestStep {
  readonly ordinal: number;            // 0-based, contiguous
  readonly noun: CompoundNoun;
  readonly spineArtifact: string;
  readonly spineDigest: Sha256Hex;
  readonly printDigest: Sha256Hex;     // digestDefinition(compileStepDefinition(step, …)) — "digest via soverain-ir"
  readonly tissueDigest: Sha256Hex;    // sha256(utf8(tissue))
}
export interface RunManifestDraft {
  readonly schema: "sprint/run-manifest@1";
  readonly chainNoun: CompoundNoun;
  readonly chainDigest: Sha256Hex;
  readonly steps: readonly ManifestStep[];
  readonly workspace: string;          // absolute, normalized spelling — carries NO authority (authority-model §2)
  readonly inputDigest: Sha256Hex;     // sha256 of the canonical JSON of { label, params }
  readonly judge: JudgeBinding;
  readonly spawner: SpawnerBinding;
}
export interface RunManifest extends RunManifestDraft {
  readonly digest: Sha256Hex;          // pin 1 — EXCLUDES digest, runId, frozenAt
  readonly runId: string;              // "run:" + digest
  readonly frozenAt: IsoUtcTimestamp;  // from the injected Clock; EXCLUDED from the digest
}

export interface DraftOptions {
  readonly workspace: string; readonly judge: JudgeBinding; readonly spawner: SpawnerBinding;
  readonly label?: string; readonly params?: Readonly<Record<string, string>>;
  readonly irOptions: CompileOptions;
}
export interface CompileOptions {
  readonly namespace: string; readonly revision: string;
  readonly provenance: Provenance; readonly compilerVersion: string;
}

export function draftManifest(chain: SprintChain, options: DraftOptions): RunManifestDraft;
export function manifestDigest(draft: RunManifestDraft): Sha256Hex;
export function freezeManifest(draft: RunManifestDraft, clock: Clock): RunManifest;   // deep Object.freeze
export function verifyManifest(value: unknown): ManifestOutcome;   // shape + FROZENNESS + digest recompute
export function stepDefinitionId(chain: SprintChain, ordinal: number): DefinitionId;
export function compileStepDefinition(chain: SprintChain, ordinal: number,
  options: CompileOptions): Definition<"sprint">;                  // SP008 on round-trip failure
export function compileChainDefinitions(chain: SprintChain,
  options: CompileOptions): readonly Definition<"sprint">[];       // reverse order: successor first

export type ManifestOutcome =
  | { readonly ok: true; readonly manifest: RunManifest }
  | { readonly ok: false; readonly errors: readonly SpIssue[] };
```

Pins:

1. **`manifestDigest` is a pure function of chain + workspace + inputs + bindings.** It is
   sha256 of the canonical JSON of the **draft fields only**; `digest`, `runId`, and
   `frozenAt` are excluded. No clock, no randomness, no environment. Two `draftManifest`
   calls seconds apart produce identical digests — asserted directly, not by inspection.
2. **`runId = "run:" + digest`, and that makes resume free.** Starting a run whose `runId`
   already exists in the log **is a resume** (§1.5 pin 4), not a second run. Recorded
   trade-off: re-running the same chain over the same workspace with the same inputs is
   deliberately a resume; a genuinely new run varies `options.label`, which enters
   `inputDigest`. Content-addressing is chosen over a random id because resumability then
   needs no extra state.
3. **`freezeManifest` deep-freezes** the whole object graph (nested objects and arrays,
   recursively). `verifyManifest` returns `ok:false` with **SP003** when any reachable node
   is not `Object.isFrozen`, and with **SP004** when `manifestDigest(draft-projection)`
   differs from the recorded `digest`. Both codes need their own vector: a structurally
   identical but unfrozen object (SP003) and a frozen object with one field edited before
   freezing (SP004). SP004 is what catches a forged-but-frozen manifest — freezing alone
   is not integrity.
4. **Nothing executes before freeze.** `startRun` (§1.6) accepts only a value that passes
   `verifyManifest`. The conformance vector passes a `RunManifestDraft` and asserts SP003
   **and** that a counting `Spawner` recorded `calls === 0` — the "manifest frozen before
   any execution" acceptance criterion, made observable rather than asserted by reading.
5. **`compileStepDefinition` (the ir leg, pinned field by field):** `id` =
   `stepDefinitionId(chain, ordinal)` = `"sprint/" + chain.noun + "/" + zeroPad4(ordinal)`;
   `namespace`, `revision`, `provenance`, `compilerVersion` from `options`;
   `kind` = `"sprint"`; `intension` = `{ expr: "form", form: normalize(step.print) }`
   (the admission predicate for one transition — exactly kernel-1.0 §5.5);
   `guidance` = one clause `{ clauseId: "tissue#0000", source: step.noun, priority: "0",
   text: step.tissue }`; `schemaVersion` = ir `SCHEMA_VERSION`;
   `sourceDigest` = **`chainDigest(chain)`** (this is what makes the compiled record's
   identity total over the spine, the args, and the chain position — the m5 §0.4 pin 3
   move, reused); `importGraph` = `[refOf(successor definition)]` when a successor exists,
   else `[]`; `requiredEffects` = `["spawn"]` (a spine is executed).
   Round-trip discipline: `decodeDefinition(encodeCanonical(d))` must be `ok:true` and
   deep-equal `d`, else SP008.
6. **The `then` edge is a reference, not an op marker** (§0.4 gap 1). `compileChainDefinitions`
   emits in reverse order so each step can reference its already-digested successor;
   chain order itself is recovered from `sprint/definition@1`, never from `importGraph`.
7. `SpawnerBinding.enforcement` is a **recorded label only**. `sprint-core` never checks
   it, never branches on it, and never claims containment (authority-model §3's honesty
   rule). The word "containment" appears nowhere in `packages/sprint-core/**`.

### 1.3 `src/judge.ts` — the injected Judge, and "judgment is never authority"

```ts
export type Verdict = "pass" | "fail" | "abstain";
export const PROMPT_VERSION: "sprint-tissue@1";
export const JUDGE_INTERLOCK_ENV: "SPRINT_JUDGE";
export const JUDGE_COMMAND_ENV: "SPRINT_JUDGE_COMMAND";     // default command: "claude"
export const STDOUT_EXCERPT_BYTES: 4096;

export interface JudgeRequest {
  readonly chainNoun: CompoundNoun; readonly stepNoun: CompoundNoun; readonly ordinal: number;
  readonly tissue: string;
  readonly evidence: readonly string[];       // sorted, deduped — from collectEvidence (§1.4)
  readonly exitCode: number | null; readonly signal: string | null; readonly timedOut: boolean;
  readonly stdoutDigest: Sha256Hex; readonly stderrDigest: Sha256Hex;
  readonly stdoutExcerpt: string;             // the LAST STDOUT_EXCERPT_BYTES bytes, cut at a UTF-8 boundary
  readonly promptVersion: string;
}
export interface JudgmentProvenance {
  readonly adapter: string;            // "recorded" | "command"
  readonly modelId: string;            // "none" for recorded; the resolved command for "command"
  readonly promptDigest: Sha256Hex; readonly promptVersion: string;
  readonly temperature: string;        // CANONICAL DECIMAL STRING (CONFLICTS #2) — no floats anywhere
  readonly at: IsoUtcTimestamp;
}
export interface Judgment {
  readonly verdict: Verdict;
  readonly rationale: string;
  readonly reason: JudgmentReason;     // why this verdict was produced — pin 2
  readonly provenance: JudgmentProvenance;
}
export type JudgmentReason = "judged" | "no-fixture" | "invalid-output" | "provider-error";

export interface Judge { readonly id: string; judge(request: JudgeRequest): Judgment; }
export function canonicalRequestKey(request: JudgeRequest): Sha256Hex;   // sha256 of canonical JSON, single line

export interface RecordedJudgment { readonly key: Sha256Hex; readonly verdict: Verdict; readonly rationale: string; }
export function recordedJudge(fixtures: readonly RecordedJudgment[], clock: Clock,
  promptDigest: Sha256Hex): Judge;                                        // id "recorded"
export interface CommandJudgeOptions {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly spawner: Spawner; readonly clock: Clock;
  readonly promptDigest: Sha256Hex; readonly promptText: string;
}
export function commandJudge(options: CommandJudgeOptions): Judge;        // id "command"; SP006 unless interlocked
export function judgeFromEnv(env: Readonly<Record<string, string | undefined>>,
  options: JudgeFromEnvOptions): Judge;
export function renderJudgePrompt(template: string, request: JudgeRequest): string;
export function validateJudgment(value: unknown): JudgmentOutcome;        // arktype boundary
export const PROPOSAL_MARKER: "SPRINT-PROPOSAL: ";
export function collectProposals(rationale: string): readonly string[];   // marker-anchored, in order
```

Pins:

1. **Recorded is the CI default.** `judgeFromEnv` returns `recordedJudge` unless
   `env[JUDGE_INTERLOCK_ENV] === "command"`. `recordedJudge` resolves by
   `canonicalRequestKey`.
2. **A missing fixture is `abstain`, never `pass`, and never silent.** `recordedJudge`
   with no matching key returns `{ verdict: "abstain", reason: "no-fixture",
   rationale: "no recorded judgment for this request", provenance: { adapter: "recorded",
   modelId: "none", … } }`. It does **not** throw (a run must halt resumably, not crash)
   and it does **not** pass. `reason` is persisted in the run log (§1.5), so the abstain is
   visible in `sprint show` — this is the deliberate difference from r2 §2.4 pin 1, where a
   missing fixture is RI006; sprint runs are resumable and a hard error would destroy that.
   Recorded, with the rationale, so a reviewer sees the divergence is intentional.
3. **The command provider is interlocked and never spawns without it.** `commandJudge`
   throws SP006 **before** touching the spawner unless `env[JUDGE_INTERLOCK_ENV] ===
   "command"`. The conformance vector uses a counting spawner and asserts `calls === 0`.
   When interlocked, it spawns `env[JUDGE_COMMAND_ENV] ?? "claude"` with
   `["-p", renderJudgePrompt(promptText, request)]` **through the injected `Spawner`** —
   so even the model path is testable with `recordedSpawner` and never reaches the network
   in a suite.
4. **Invalid output can never produce a pass.** The command provider expects stdout to
   contain exactly one JSON object `{ "verdict": "pass"|"fail"|"abstain", "rationale":
   string }`; anything else (non-JSON, extra keys, unknown verdict, non-zero exit, timeout)
   yields `{ verdict: "abstain", reason: "invalid-output" }` and the SP007 issue is carried
   in the run log's `judge_reason`. **There is no code path from malformed judge output to
   `verdict: "pass"`** — §3 G5 is the property that pins it.
5. **The prompt is a reviewable artifact:** `packages/sprint-core/prompts/
   tissue-judgment.md`, authored by task #3, with pinned required sections — the tissue
   verbatim; the evidence list verbatim; the exit/signal/timeout facts; the output-format
   instruction (*"emit exactly one JSON object with keys verdict and rationale, and nothing
   else"*); the refusal instruction (*"emit verdict abstain when the evidence does not
   settle the question"*); the proposal instruction (*"to suggest a spine improvement,
   begin a line of the rationale with `SPRINT-PROPOSAL: `"*). Its exact prose is a
   **C-checkpoint handoff item** (human review, the r2 §2.4 C4 precedent), not frozen by
   this contract. `promptDigest` = sha256 of its bytes and rides into
   `JudgeBinding.promptDigest`, so a prompt edit changes every manifest digest — visible,
   never silent.
6. **`temperature` is a canonical decimal string** (CONFLICTS #2). No JSON number appears
   anywhere in `JudgmentProvenance`.
7. **Judgment is a value, never a capability.** `judge.ts` exports nothing that mutates a
   chain, a spine, a manifest, or a store; `Judgment` carries no path, no command, and no
   rule. §5.2.3 sweeps the export surface against the pinned forbidden-name list of §1.5
   pin 2.

### 1.4 `src/spawner.ts` — the injected Spawner, evidence, and the step embedding

```ts
export interface SpawnRequest {
  readonly command: string; readonly args: readonly string[]; readonly cwd: string;
  readonly env: Readonly<Record<string, string>>; readonly timeoutMs: number;
}
export interface SpawnResult {
  readonly exitCode: number | null; readonly signal: string | null;
  readonly stdout: string; readonly stderr: string; readonly timedOut: boolean;
}
export interface Spawner { readonly kind: "system" | "recorded" | "scoped"; spawn(request: SpawnRequest): SpawnResult; }

export const systemSpawner: Spawner;                                    // spawnSync — one of the package's two child_process sites
export interface RecordedSpawn { readonly key: Sha256Hex; readonly result: SpawnResult; }
export function recordedSpawner(fixtures: readonly RecordedSpawn[]): Spawner;   // kind "recorded"
export function spawnKey(request: SpawnRequest): Sha256Hex;             // sha256 of canonical JSON minus `env`

export const SPRINT_ENV_ALLOWLIST: readonly string[];  // exactly: PATH, HOME, LANG, LC_ALL, TERM, TMPDIR, SOVERAIN_HOME
export const DEFAULT_STEP_TIMEOUT_MS: 60000;
export const EVIDENCE_MARKER: "SPRINT-EVIDENCE: ";

export interface EvidenceReport { readonly tags: readonly string[]; readonly ignored: number; }
export function collectEvidence(stdout: string): EvidenceReport;        // sorted, deduped, grammar-checked

export interface StepAtomContext {
  readonly runId: string; readonly chainNoun: CompoundNoun; readonly ordinal: number;
  readonly step: SprintStep; readonly result: SpawnResult; readonly evidence: readonly string[];
}
export function stepAtom(context: StepAtomContext): WorkAtom;           // the pinned embedding, pin 3
export function stepEnv(context: StepEnvContext): Readonly<Record<string, string>>;
export function verifySpineDigest(artifactBytes: Uint8Array, spine: Spine): boolean;
export function spineCommand(spine: Spine, workspace: string): SpawnRequest;  // pin 5
```

Pins:

1. **`systemSpawner`** = `spawnSync(command, args, { cwd, env, encoding: "utf8",
   timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 })`, `stdio` fully specified, nothing
   beyond 0/1/2, **no inherited environment** — the env passed is the whole environment.
   A timeout yields `{ timedOut: true, exitCode: null, signal: "SIGTERM" }`. Spawn failure
   is SP102.
2. **The child environment is exactly** (`SPRINT_ENV_ALLOWLIST` ∩ caller env) plus
   `SPRINT_RUN_ID`, `SPRINT_CHAIN`, `SPRINT_STEP`, `SPRINT_ORDINAL`, `SPRINT_WORKSPACE`.
   `cwd` is pinned to `manifest.workspace`. `SPRINT_JUDGE` is **never** forwarded to a
   spine (a spine must not be able to flip the interlock).
3. **The step WorkAtom embedding (pinned — the Print gate is evaluated against exactly
   this):**
   ```
   { id: runId + "#" + zeroPad4(ordinal), process: "sprint:" + chainNoun,
     resource: step.spine.artifact, operation: "sprint.step", method: step.noun,
     before: null, after: sha256hex(utf8(stdout + "\u0000" + stderr)),
     labels: { "exit:" + (exitCode ?? "null"), "signal:" + (signal ?? "none"),
               "timedout:" + timedOut },
     evidence: the set of collectEvidence(stdout).tags }
   ```
4. **Evidence is marker-derived only.** `collectEvidence` scans `stdout` line by line
   (`\n`-split, one trailing `\r` trimmed) for lines that are exactly
   `EVIDENCE_MARKER + <tag>`; `<tag>` must match the kernel's `compoundNounPattern` or the
   line is **ignored** and counted in `ignored` (hostile-input honesty, never an error).
   **Exit status is NOT evidence** — it rides `labels`. This is deliberate: if `exit-zero`
   were an evidence tag, an assertion that "the evidence set is non-empty" would be
   satisfied by every successful spawn, and the gate would prove nothing. Suites assert
   evidence as an **exact set** (§3 G1).
5. **`spineCommand`** resolves the artifact under the workspace and returns
   `{ command: process.execPath, args: [<resolved artifact>, ...spine.args], cwd:
   workspace, env: <stepEnv>, timeoutMs }`. Spines are Node modules in v1 (the `kind:
   "script"` union member); a spine in another language is a recorded fence (§2.4).
6. **`verifySpineDigest`** compares sha256 of the artifact bytes against `spine.digest`.
   §1.6 pin 1 runs it for **every** step before the **first** spawn (SP005), so a drifted
   artifact halts the run rather than half-executing it. Witness: counting spawner,
   `calls === 0`.
7. `spawnKey` **excludes `env`** so recorded fixtures survive a `TMPDIR` or workspace-path
   change; the workspace path is carried into the key through `cwd` being excluded too —
   the key covers `{ command basename, args tail relative to workspace, timeoutMs }`.
   Pinned precisely: `canonical JSON of { args: <args with the workspace prefix stripped
   and forward-slashed>, command: <basename of command>, timeoutMs }`. Without this, every
   recorded fixture would break on a different machine.

### 1.5 `src/store.ts` — the run log, and the no-auto-promotion law

```ts
export const RUN_MIGRATIONS: readonly Migration[];   // version 1 only
export interface StoreOptions { readonly db?: string; readonly env: Readonly<Record<string, string | undefined>>; }

export type RunStatus = "running" | "passed" | "failed" | "blocked";
export type StepStatus = "pending" | "passed" | "failed" | "blocked" | "skipped";

export interface RunRecord {
  readonly runId: string; readonly chainNoun: CompoundNoun; readonly chainDigest: Sha256Hex;
  readonly manifest: string;            // canonicalManifest(manifest) — the frozen bytes
  readonly status: RunStatus; readonly startedAt: IsoUtcTimestamp; readonly endedAt: IsoUtcTimestamp | null;
}
export interface StepRecord {
  readonly runId: string; readonly ordinal: number; readonly noun: CompoundNoun;
  readonly spineDigest: Sha256Hex; readonly status: StepStatus;
  readonly gate: boolean; readonly exitCode: number | null; readonly signal: string | null;
  readonly timedOut: boolean; readonly stdoutDigest: Sha256Hex | null; readonly stderrDigest: Sha256Hex | null;
  readonly evidence: readonly string[]; readonly ignoredEvidence: number;
  readonly judgeVerdict: Verdict | null; readonly judgeReason: JudgmentReason | null;
  readonly judgment: string | null;     // canonical JSON of the Judgment, or null when the judge was not invoked
  readonly startedAt: IsoUtcTimestamp; readonly endedAt: IsoUtcTimestamp | null;
}
export interface ProposalRecord {
  readonly proposalId: string;          // sha256 of canonical JSON of { ordinal, runId, text }
  readonly runId: string; readonly ordinal: number;
  readonly kind: "spine-improvement";
  readonly currentSpineDigest: Sha256Hex;
  readonly text: string; readonly rationale: string;
  readonly status: "proposed";          // the ONLY value this package ever writes
  readonly createdAt: IsoUtcTimestamp;
}

export class RunStore {
  constructor(options: StoreOptions);       // resolveDatabasePath("sprint", "runs.db", env) unless options.db
  openRun(manifest: RunManifest, clock: Clock): { readonly resumed: boolean; readonly record: RunRecord };
  readRun(runId: string): RunRecord | null;
  readSteps(runId: string): readonly StepRecord[];      // ordered by ordinal
  recordStep(record: StepRecord): void;                 // terminal ordinals are immutable — pin 3
  closeRun(runId: string, status: RunStatus, clock: Clock): void;
  recordProposal(input: ProposalInput, clock: Clock): string;
  listProposals(filter?: { readonly runId?: string }): readonly ProposalRecord[];  // sorted by (runId, ordinal, proposalId)
  listRuns(limit: number): readonly RunRecord[];        // newest first by startedAt then runId
  close(): void;
}
```

Schema v1 (pinned SQL; `user_version` 1):

```sql
CREATE TABLE runs (
  run_id TEXT PRIMARY KEY, chain_noun TEXT NOT NULL, chain_digest TEXT NOT NULL,
  manifest TEXT NOT NULL, status TEXT NOT NULL, started_at TEXT NOT NULL, ended_at TEXT);
CREATE TABLE run_steps (
  run_id TEXT NOT NULL REFERENCES runs(run_id), ordinal INTEGER NOT NULL, noun TEXT NOT NULL,
  spine_digest TEXT NOT NULL, status TEXT NOT NULL, gate INTEGER NOT NULL,
  exit_code INTEGER, signal TEXT, timed_out INTEGER NOT NULL,
  stdout_digest TEXT, stderr_digest TEXT, evidence TEXT NOT NULL, ignored_evidence INTEGER NOT NULL,
  judge_verdict TEXT, judge_reason TEXT, judgment TEXT,
  started_at TEXT NOT NULL, ended_at TEXT, PRIMARY KEY (run_id, ordinal));
CREATE TABLE proposals (
  proposal_id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(run_id), ordinal INTEGER NOT NULL,
  kind TEXT NOT NULL, current_spine_digest TEXT NOT NULL, text TEXT NOT NULL, rationale TEXT NOT NULL,
  status TEXT NOT NULL, created_at TEXT NOT NULL);
```

Pins:

1. **There is no sprint-definition table.** Chains live in files; the log records
   `chain_digest` only. Nothing in the database can be promoted *into* — the no-auto-promotion
   law holds by construction before it holds by policy.
2. **No auto-promotion, structurally.** `proposals.status` is written **only** as
   `"proposed"`; `src/**` contains no `UPDATE proposals`, no `DELETE FROM proposals`, and
   the package exports nothing named in the pinned forbidden list
   `["promote", "promoteProposal", "applyProposal", "acceptProposal", "updateSpine",
   "writeSpine", "rewriteChain", "mutateChain", "patchSpine"]`. §5.2.3 greps the SQL and
   sweeps the surface against that exact list.
3. **A terminal step record is immutable.** `recordStep` inserts, or replaces **only** a
   row whose stored status is `"pending"`. Replacing a `passed`/`failed`/`blocked`/
   `"skipped"` row throws SP101 — a resume must never rewrite history. Witness: attempt an
   overwrite of a `passed` row, assert the throw **and** that `readSteps` is byte-identical
   afterwards.
4. **`openRun` is the resume seam.** An existing `runId` returns `resumed: true` with the
   stored record, and the stored `manifest` string must byte-match
   `canonicalManifest(manifest)` — a mismatch is **SP009** (the manifest changed under a
   resume; fail closed). A new `runId` inserts with status `"running"`.
5. `listRuns(limit)` is newest first by `(started_at DESC, run_id DESC)` — a total order
   even when two runs share a second.
6. All sqlite failures surface as SP101 wrapping the `SqliteError`; `SQ004` (database
   written by newer code) propagates as SP101 fail-closed, never as a repair.

### 1.6 `src/run.ts` — the executor: gate, judge, chain, resume, proposals

```ts
export interface RunDeps {
  readonly spawner: Spawner; readonly judge: Judge; readonly clock: Clock; readonly store: RunStore;
  readonly readArtifact: (workspaceRelativePath: string) => Uint8Array;   // injected IO — run.ts touches no fs
  readonly timeoutMs?: number;                                            // default DEFAULT_STEP_TIMEOUT_MS
}
export interface RunOptions { readonly resume?: boolean; }

export interface StepOutcome {
  readonly ordinal: number; readonly noun: CompoundNoun; readonly status: StepStatus;
  readonly gate: boolean; readonly evidence: readonly string[]; readonly ignoredEvidence: number;
  readonly exitCode: number | null; readonly judgment: Judgment | null; readonly reused: boolean;
}
export interface RunReport {
  readonly ok: boolean; readonly schema: "sprint-run/1";
  readonly runId: string; readonly status: RunStatus; readonly resumed: boolean;
  readonly steps: readonly StepOutcome[];       // one per chain step, always length === chain.steps.length
  readonly proposals: readonly string[];        // proposalIds recorded this invocation, in order
}

export function startRun(chain: SprintChain, manifest: RunManifest, deps: RunDeps,
  options?: RunOptions): RunReport;
export function stepVerdict(gate: boolean, judgment: Judgment | null): StepStatus;   // the §1.6.2 table, exported
export function evaluateGate(step: SprintStep, atom: WorkAtom): boolean;             // evaluateForm(step.print, atom)
export function explainGate(step: SprintStep, atom: WorkAtom): Explanation;          // kernel explain, deterministic
```

Pins:

1. **Preflight, in this order, before the first spawn** (each failure witnessed by a
   counting spawner at `calls === 0`):
   (a) `verifyManifest(manifest)` → SP003 (not frozen) / SP004 (digest mismatch);
   (b) `chainDigest(chain) === manifest.chainDigest` → SP009 otherwise;
   (c) `verifySpineDigest(deps.readArtifact(step.spine.artifact), step.spine)` for
   **every** step → SP005 on the first mismatch, naming the ordinal.
2. **The verdict table (§1.6.2 — exhaustive, exported as `stepVerdict`, and the heart of
   "judgment is never authority"):**

   | `gate` | `judgment.verdict` | step status | judge invoked? |
   |---|---|---|---|
   | `false` | — (`judgment` is `null`) | `failed` | **no** |
   | `true` | `pass` | `passed` | yes |
   | `true` | `fail` | `failed` | yes |
   | `true` | `abstain` | `blocked` | yes |

   The deterministic gate runs first and alone decides failure; the judge is asked only
   when the gate passed, and its verdict can only **subtract** (`pass` → no change,
   `fail`/`abstain` → a worse status). There is no input to `stepVerdict` that returns
   `"passed"` when `gate === false` — §3 G4 is the property that pins it, and the
   `judge.calls === 0` observable is what makes row 1 non-vacuous.
3. **Chain semantics.** Steps execute in `chain.steps` order. The first non-`passed` step
   stops execution; every later step is recorded `"skipped"`; the run status is that step's
   status (`failed` or `blocked`). **No automatic rollback** (the m4 §5 pin 3 posture): the
   log plus the runId make manual repair mechanical. `RunReport.steps` always has one entry
   per chain step so a consumer never has to infer the skipped tail.
4. **Resume.** With `options.resume` (or whenever `openRun` reports `resumed: true`),
   execution begins at the **first ordinal whose stored status is not `"passed"`**;
   `passed` ordinals are replayed into the report with `reused: true` and are **never
   re-spawned and never re-judged**. Witness: a spawner call counter across an interrupted
   run and its resume must total **exactly 1** for a step that passed in the first run.
   One rule covers every prior status — `failed` and `blocked` both resume at the same
   boundary (a fix or a fixture may have landed since).
5. **Proposals are recorded, never applied.** For each line of a judgment's `rationale`
   matching `PROPOSAL_MARKER + <text>`, `startRun` records one `ProposalRecord` with
   `kind: "spine-improvement"`, `currentSpineDigest` = that step's spine digest,
   `status: "proposed"`. The chain value, the manifest, and the artifact bytes are
   untouched — the conformance vector asserts all three (`chainDigest` equal,
   `manifestDigest` equal, sha256 of the artifact equal) **alongside**
   `listProposals(runId).length === 1` and `proposals[0].status === "proposed"`. Four legs,
   because "no mutation happened" is otherwise satisfiable by a run that did nothing.
6. **`run.ts` performs no IO of its own.** Every effect is a call on `deps`. This is what
   makes the resume property (§3 G6) testable without killing a process: a `recordedSpawner`
   that throws on its *k*-th call is a faithful interruption.
7. **`startRun` is synchronous** (`spawnSync` + synchronous sqlite), matching m4's
   `GitRunner`. Recorded choice: it keeps the CLI, the store transaction boundaries, and
   the interruption semantics simple, and there is no concurrency in a linked list.

### 1.7 `src/cli.ts` — the `sprint` dev CLI (+ writes `src/index.ts` `[ADR-0012]`)

`node:util.parseArgs` + `node:fs`. Exit codes: `0` run passed / ok · `1` run not passed
(`failed` or `blocked`) or findings reported · `2` usage or environment. Root script
`sprint` (pre-committed) → this file. Not exported from `index.ts`.

| Verb | Argv (normative — the demo and suites use these exactly) | Envelope |
|---|---|---|
| `sprint manifest <chain.json> --workspace <path> [--label <s>] [--json]` | `sprint manifest examples/hello.sprint.json --workspace "$WS" --json` | `sprint-manifest/1` |
| `sprint run <chain.json> --workspace <path> [--label <s>] [--resume] [--judge-fixtures <dir>] [--json]` | `sprint run examples/hello.sprint.json --workspace "$WS" --json` | `sprint-run/1` |
| `sprint runs [--last <n>] [--json]` | `sprint runs --last 1 --json` | `sprint-runs/1` |
| `sprint show <runId> [--json]` | `sprint show "run:<64-hex>" --json` | `sprint-show/1` |
| `sprint proposals [--run <runId>] [--json]` | `sprint proposals --json` | `sprint-proposals/1` |

Pins:

1. Every `--json` object is `{ ok: boolean, schema: "<name>", … }`. `sprint manifest`
   prints the frozen manifest verbatim plus its digest and **never runs anything** — it is
   the demo's "frozen before execution" leg.
2. `--judge-fixtures` defaults to `<workspace>/.sprint/judgments`; the directory is read as
   one JSON file per `RecordedJudgment` (`<key>.json`), missing directory → an empty fixture
   set (which means every step abstains — honest, and exactly what the demo's resume leg
   exercises). The judge is always `judgeFromEnv(process.env, …)`; the CLI never selects
   the command provider itself.
3. The spawner is `systemSpawner`; `SpawnerBinding` is recorded as
   `{ kind: "system", enforcement: "none" }` — the CLI does not pretend to enforce.
4. `sprint run` exits `0` only when the run status is `"passed"`; `failed` and `blocked`
   both exit `1` (findings), and usage/IO/preflight errors exit `2`.
5. **`src/index.ts`** (this task, `[ADR-0012]`) re-exports, flat, everything declared in
   §1.1–§1.6 and nothing else. Deliberately absent, and part of the contract: no chain
   algebra (`and`/`or`/`meet`/`join` over sprints), no promotion surface (§1.5 pin 2's
   list), no authority vocabulary, no lift, and no mutator over a frozen `RunManifest`.

---

## 2. What M6 deliberately does not build

Recorded fences, so no executor invents them and no reviewer expects them:

1. **`@soverain/soverain-llm` is not in M6.** dev_plan groups it with this milestone, but
   nothing in M6's acceptance needs a multi-adapter, provenance-freezing LLM package:
   `Judge` is an interface, `recordedJudge` makes CI hermetic, and `commandJudge` covers
   the one live path behind an interlock. Building the adapter matrix here would be
   speculative and would put a second judge implementation in the program before Mesmer
   (M10) has a second caller. **Decision to confirm at the Wave-C ADR:** `soverain-llm`
   moves to M10 entry, where `mesmer distill` is its first real consumer. Raised, not
   silently dropped.
2. **`@soverain/soverain-lifts` is not in M6.** It depends on kernel, ir, harkness-core,
   writ-core, memore-core **and** sprint-core, so it is a Wave-C **fan-in**, not a member
   of either parallel stream — putting it in M6 would couple M5 and M6 and destroy the
   wave's parallelism. It needs its own contract section and its own dispatch after both
   streams merge. m5 §1.1 pin 2, m5 §1.6 pin 1, and §1.1 pin 1 here exist precisely so
   that fan-in needs no rework in either package. Raised for the Wave-C ADR.
3. **No `ProcessDefinition` / `ProcessRun` / `ProcessResult`** (§0.4 gap 2) — deferred to
   M11 (Print), which has a scope and a desk to bind.
4. **`Spine.kind` is `"script"` only.** README §Sprint's "a model frozen together with its
   decoding parameters" is a recorded v1 fence: a `kind: "model"` spine would need the
   provenance machinery of item 1. Adding a union member is a contract change.
5. **sprint-core enforces nothing.** `enforcement` is a label (§1.2 pin 7). Running a spine
   under a grounded harkness scope is the Print product's job (M11), through an injected
   `kind: "scoped"` spawner.
6. **No deviation mining, no spine rewriting, no proposal review workflow.** M6 records
   proposals; dev_plan §5 puts deviation mining behind ≥ 3 months of Print run data.

---

## 3. The M6 invariants — conformance-suite table (binding)

`conformance/sprint/manifest-freeze.test.ts` implements exactly these rows. Every row names
its oracle **and its non-vacuity witness** — the observable that makes the row fail if the
implementation degenerates into its own failure mode.

| # | Invariant | Binding statement | Oracle + non-vacuity witness |
|---|---|---|---|
| G1 | evidence is real | `collectEvidence` returns exactly the marker-derived tags; exit status is not evidence | the `hello` spine's stdout yields **exactly** `["greeted"]` (exact set, not "non-empty"); a stdout with a malformed tag yields `tags: []` **and** `ignored === 1` |
| G2 | frozen before execution | `startRun` rejects a non-frozen manifest (SP003) and a digest-mismatched one (SP004) | both vectors, each asserting the counting spawner's `calls === 0`; the SP003 vector passes a structurally identical **unfrozen** draft, so freezing alone cannot satisfy it |
| G3 | manifest digest is clock-free | two `draftManifest` calls over identical inputs, seconds apart, produce identical digests; changing `label` changes the digest | both legs; the second leg is what stops a constant-digest bug from passing |
| G4 | judgment can only subtract | `stepVerdict(false, j)` is `"failed"` for **every** judgment `j`; `"passed"` requires `gate === true` **and** `verdict === "pass"` | fast-check over generated judgments (all three verdicts, arbitrary rationale/provenance) — a property, not four enumerated rows; the four table rows are regression pins on top |
| G5 | malformed judgment never passes | a command-judge whose stdout is non-JSON / wrong-keyed / unknown-verdict yields `abstain` with `reason: "invalid-output"`, and the step is `blocked` | four recorded-spawner stdout vectors; each asserts `status === "blocked"` **and** `judgeVerdict === "abstain"` (status alone is satisfiable by a spawn failure) |
| G6 | resumability | interrupting after step *k* and resuming yields the same final per-step statuses as an uninterrupted run, and each step is spawned exactly once across both invocations | fast-check over interruption points *k* ∈ [0, len): a `recordedSpawner` that throws on its *k*-th call; assert per-ordinal spawn counts are **all exactly 1** and `reused` is true for exactly the first *k* |
| G7 | history is immutable | `recordStep` over a terminal ordinal throws SP101 and leaves the row byte-identical | both legs; the byte-identity leg is what catches a silent no-op |
| G8 | manifest drift under resume | resuming a runId whose stored manifest bytes differ is SP009 | one vector changing `label`… **no** — `label` changes the runId; the vector edits the stored `manifest` column directly, which is the only way the condition can arise, and asserts the run does not proceed (spawner `calls === 0`) |
| G9 | no auto-promotion | a judgment carrying `SPRINT-PROPOSAL: ` records exactly one `"proposed"` row and mutates nothing | four legs: proposal count `=== 1`, `status === "proposed"`, `chainDigest` unchanged, artifact sha256 unchanged |
| G10 | CI never spawns a model | `commandJudge` without `SPRINT_JUDGE=command` throws SP006 **before** the spawner is touched | counting spawner `calls === 0`; plus a grep proving `SPRINT_JUDGE` is set nowhere under `conformance/**`, `checkpoints/**`, or `packages/sprint-core/**` |
| G11 | spine pin is load-bearing | a chain whose artifact bytes do not hash to `spine.digest` halts with SP005 before any spawn | mutate one byte of a staged copy of the `hello` spine in a temp workspace; assert SP005, the named ordinal, and spawner `calls === 0` |
| G12 | boundary and honesty | no harkness/writ/memore/renown/llm dependency or import; no authority vocabulary; no chain algebra; no promotion surface; the word "containment" absent | the §5.2.3 sweeps, each a separate assertion so a single failure names its own cause |

## 4. Error / exit-code law (SP-class; SP0xx pure, SP1xx IO)

| Code | Meaning |
|---|---|
| SP001 | invalid sprint definition (bad noun, empty tissue, bad artifact path, non-hex spine digest, empty step list) |
| SP002 | invalid chain shape (length > `MAX_CHAIN_LENGTH`, duplicate step noun) |
| SP003 | manifest not frozen where a frozen manifest is required |
| SP004 | manifest digest mismatch (recomputed ≠ recorded — the tamper fence) |
| SP005 | spine digest mismatch (artifact bytes ≠ the pin) — raised before the first spawn |
| SP006 | judge provider unavailable (`command` provider without `SPRINT_JUDGE=command`) |
| SP007 | judge output rejected by validation — **reported, never applied**; the step abstains |
| SP008 | IR compile failure (encode/decode round-trip mismatch) |
| SP009 | invalid run request (chain digest ≠ manifest's; manifest drift under resume; unresolvable workspace) |
| SP101 | run-store failure (sqlite error, terminal-step overwrite, `SQ004` fail-closed) |
| SP102 | spawn execution failure (runner error) |
| SP103 | artifact read failure (`readArtifact` threw or returned nothing) |

Fail-closed reminder: a failed gate, a `fail`/`abstain` judgment, a blocked run, and a
skipped tail are **outcomes**, not thrown codes. Exit codes: `0` run passed · `1` run not
passed / findings · `2` usage or environment.

## 5. Fixtures and conformance

### 5.1 Pre-committed fixture inputs (`[ADR-0012]`, committed before the first M6 dispatch)

The architect writes md/json only; the three `.mjs` spine artifacts are **tdd-authored**
(the r2/r3 §5.1 precedent), and tdd-developer computes their sha256 digests and writes them
into the two JSON sites named in §5.4 — the artifacts and their pins are authored together
in one commit, never separately.

| File | Content |
|---|---|
| `examples/hello/greet.mjs` *(tdd)* | writes `SPRINT-EVIDENCE: greeted` to stdout and exits 0; also writes one line that is a near-miss marker (`SPRINT-EVIDENCE: Greeted`, capital G) so `ignored === 1` is observable in the demo |
| `examples/hello/verify.mjs` *(tdd)* | writes `SPRINT-EVIDENCE: verified`, exits 0 |
| `examples/hello.sprint.json` | the two-step `sprint/definition@1` chain (`greet` → `verify`), each step's `print` requiring its own evidence tag (`has("evidence","greeted")` / `has("evidence","verified")`) — so the gate is genuinely falsifiable |
| `conformance/fixtures/sprint/chains.json` | named `sprint/definition@1` records: **`hello`** (a copy of the example, same digests); **`single`** (one step); **`gate-fails`** (a step whose print requires an evidence tag the spine never emits — the G4 row-1 witness); **`too-long`** (65 steps → SP002); **`dup-noun`** (SP002); **`bad-artifact`** (`../escape/spine.mjs` → SP001); **`drifted-spine`** (a wrong digest → SP005/G11) |
| `conformance/fixtures/sprint/recorded-spawns.json` | `RecordedSpawn` entries keyed by `spawnKey`: clean-exit-with-evidence, clean-exit-without-evidence, malformed-marker (the G1 `ignored` vector), non-zero exit, timeout (`timedOut: true`, `exitCode: null`) |
| `conformance/fixtures/sprint/recorded-judgments.json` | `RecordedJudgment` entries: `pass`, `fail`, `abstain`, one `pass` whose rationale carries a `SPRINT-PROPOSAL: ` line (G9), and — for the command-judge path — four raw stdout strings (non-JSON, extra key, unknown verdict, empty) used by the G5 vectors |
| `conformance/fixtures/sprint/verdict-table.json` | the four §1.6.2 rows as `{ gate, verdict, expect }` — regression pins on top of the G4 property, never a substitute for it |

### 5.2 Conformance suites

**5.2.1 Per-module package suites** (`packages/sprint-core/test/*.test.ts`, one per task,
authored by tdd-developer and mirrored byte-exact in each task's `test_content`): the
signature-level behavior of §1.1–§1.7, driven from `conformance/fixtures/sprint/**` via
suite-local `new URL(...)` constants, with `recordedSpawner` + `recordedJudge` everywhere
except the two designated real-spawn tests of §5.2.2.

**5.2.2 The two real-process legs** (in the spawner task's suite): (a) `systemSpawner`
against `node -e "process.stdout.write('SPRINT-EVIDENCE: greeted\n')"` in a temp workspace
— asserts the exact evidence set and `exitCode === 0`; (b) the **one slow test** in the
package: a `50 ms` timeout against `node -e "setTimeout(()=>{}, 5000)"`, asserting
`timedOut === true` **and** `exitCode === null` (either alone is satisfiable by an
unrelated spawn failure). Both are marked slow and both are hermetic.

**5.2.3 `conformance/sprint/manifest-freeze.test.ts`** (the wave fan-in): the §3 table row
by row; the §0.2 boundary sweeps as **separate assertions** — (a) `package.json`
`dependencies` contains no `@soverain/harkness-*`, `@soverain/writ-core`,
`@soverain/memore-core`, `@soverain/renown-*`, `@soverain/soverain-llm`; (b) `grep` over
`packages/sprint-core/src/**` finds no such import and no `node:child_process` import
outside `src/spawner.ts` and `src/judge.ts`; (c) the root export surface matches §1.7 pin 5
exactly, contains no authority vocabulary (`allows|ground|grant|permit|enforce`), no chain
algebra export (`and|or|meet|join|exclude` over chains), and none of §1.5 pin 2's forbidden
names; (d) `grep` over `src/**` finds no `UPDATE proposals` and no `DELETE FROM proposals`;
(e) `SPRINT_JUDGE` is set nowhere under `conformance/**`, `checkpoints/**`, or
`packages/sprint-core/**`; (f) the word "containment" appears nowhere in the package. Owns
`checkpoints/m6-demo.sh` and `conformance/node-smoke-m6.mjs`.

### 5.3 `checkpoints/m6-demo.sh` + `conformance/node-smoke-m6.mjs`

The demo runs under a temp `SOVERAIN_HOME` and a temp workspace (`mktemp -d`) staged from
`examples/hello/`, and touches nothing in the repo:

1. `bun sprint manifest examples/hello.sprint.json --workspace "$WS" --json` — prints the
   **frozen** manifest and its digest; run **twice** and assert the two digests are equal
   (§0.7: determinism by two live computations, never against a stored hex). Nothing has
   executed yet, and the demo says so.
2. `bun sprint run examples/hello.sprint.json --workspace "$WS" --json` with **no** judge
   fixtures → step 0's gate passes on `evidence: ["greeted"]` (and the demo prints
   `ignoredEvidence: 1` from the near-miss marker), the judge abstains with
   `reason: "no-fixture"`, the step is **`blocked`**, step 1 is **`skipped`**, and the exit
   code is `1`. The honest halt is demonstrated before the happy path.
3. Copy the two recorded judgments into `"$WS"/.sprint/judgments`; re-run **with
   `--resume`** → the run passes, exit `0`, and the demo prints step 0's `reused` flag and
   the fact that its `startedAt` in the run log is **byte-identical** to the first
   invocation's — the observable proof that a passed step was not re-executed. (Step 0 was
   `blocked`, not `passed`, in step 2, so it *is* re-executed here; the reuse proof uses the
   second invocation versus a third `--resume` invocation, which changes nothing.)
4. `bun sprint runs --last 1 --json` and `bun sprint show "$RUN_ID" --json` — the run log
   with per-step gate, evidence, judge verdict and reason.
5. `bun sprint proposals --json` → exactly one `"proposed"` row from the fixture
   judgment's `SPRINT-PROPOSAL: ` line; the demo then prints `sha256` of
   `examples/hello/greet.mjs` before and after and asserts they are equal — **no
   auto-promotion, shown, not claimed.**

Recorded environment assumption: `node` resolves on `PATH` (repo floor Node ≥ 24).

`conformance/node-smoke-m6.mjs`: `bunx tsc -b packages/sprint-core`; import the `dist/`
root under stock Node; two pure ops with **no pinned hex literal** (§0.7) —
`chainDigest(parseSprintChain(<the hello record>).chain)` is stable across two calls and
differs after one `tissue` byte changes; and `stepVerdict(false, <a pass judgment>) ===
"failed"` (the one-line statement of "judgment is never authority").

### 5.4 Sibling mirrors (the inversion-bomb register)

Values that appear in more than one place. A change to any one of them must be made at
**every** listed site in the same commit; nothing else in the wave duplicates a value.

| Value | Sites |
|---|---|
| The Wave-C ADR number | this file's header; §0.5's guarded-path tag |
| `sha256(examples/hello/greet.mjs)` | `examples/hello.sprint.json`; `conformance/fixtures/sprint/chains.json` entry `hello` (and, as the deliberately *wrong* value, entry `drifted-spine`) |
| `sha256(examples/hello/verify.mjs)` | the same two files, entry `hello` |
| `EVIDENCE_MARKER` | `src/spawner.ts`; §1.4 pin 4; `examples/hello/*.mjs`; the G1 row |
| `PROPOSAL_MARKER` | `src/judge.ts`; §1.3 pin 5's prompt instruction; `recorded-judgments.json`; the G9 row |
| `JUDGE_INTERLOCK_ENV` (`SPRINT_JUDGE`) | `src/judge.ts`; §0.3; the G10 grep |
| The §1.6.2 verdict table | `src/run.ts` (`stepVerdict`); §3 G4; `verdict-table.json` |
| Exact-set assertions over the fixture corpus | **only** `verdict-table.json` and each suite's named-entry lookups. No suite asserts a count over a whole fixture file; adding a fixture entry therefore inverts **zero** sites |

## 6. Task → contract-section map (8 tasks; strictly sequential within the stream)

| # | task.file | depends_on | Contract § | Shared-file writes | Size |
|---|---|---|---|---|---|
| 1 | `packages/sprint-core/src/types.ts` | — (M6 manifest owner; expected: none) | §1.1, §4 | — | 3st, 22t |
| 2 | `packages/sprint-core/src/manifest.ts` | #1 | §1.2, §0.4, §3 G2/G3 | — | 4st, 28t |
| 3 | `packages/sprint-core/src/judge.ts` | #1 | §1.3, §3 G5/G10 | authors `packages/sprint-core/prompts/tissue-judgment.md` (C-checkpoint artifact) | 3st, 24t |
| 4 | `packages/sprint-core/src/spawner.ts` | #1 | §1.4, §3 G1/G11, §5.2.2 | — | 3st, 24t |
| 5 | `packages/sprint-core/src/store.ts` | #2 | §1.5, §3 G7/G8/G9 | — | 3st, 26t |
| 6 | `packages/sprint-core/src/run.ts` | #3, #4, #5 | §1.6, §3 G4/G6 | — | 4st, 34t |
| 7 | `packages/sprint-core/src/cli.ts` | #6 | §1.7 | `sprint-core/src/index.ts` `[ADR-0012]` | 3st, 22t |
| 8 | `conformance/sprint/manifest-freeze.test.ts` | #7 | §3, §5.2.3, §5.3 | owns `checkpoints/m6-demo.sh`, `conformance/node-smoke-m6.mjs` | 3st, 28t |

**26 subtasks, ~208 tests** (tdd-developer finalizes; `number_of_tests` must equal the
mechanically verified suite totals — standing rule). One module boundary per task; one
commit per subtask, in order. Tasks #3 and #4 depend only on #1 and are file-disjoint, so
they **may** be scheduled in parallel with #2; the table lists the conservative
serialization, which is the standing within-stream rule. Each task's `subagent_context` =
its contract sections plus only the `specs/normative/*` sections named there — nothing
else, no full-repo context.
