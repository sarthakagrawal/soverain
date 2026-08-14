# r4-interfaces — the pre-committed Wave-R4 integration + program-close contract

> **Status: DRAFT (pipelined authoring during the R3 epoch — new-file-only law).**
> Becomes binding for all R4 TaskRequests when committed at R4 entry together with
> ADR-0011 (`adr/0011-renown-program-close.md`, flipped to accepted in the same
> commit) and architecture.md §2.7 (folded from `specs/contracts/r4-dag-draft.md`).
> · ADR-0011 · 2026-08-14 (system-architect, authored during the R3 epoch — the
> R3-during-R2 pipelining precedent).
> Packages: **none** (R4 creates no packages, no products, and no npm dependencies).
> Homes: `conformance/renown-e2e/` (all executable work), `conformance/fixtures/
> renown-e2e/` (corpus + frozen expectation), `renown/docs/` (published documents +
> the audit-publication artifact), `checkpoints/renown-demo.sh`.
> Normative sources: `renown/renown-implementation-plan.md` §1 (versioned identity)
> **§1.3 (the audit publication rule — this wave's spine)** + §3 Phase 6,
> `specs/normative/renown-spec-1.0.md` §13.3 (misconceptions),
> `specs/contracts/m1-interfaces.md` + `m2-interfaces.md` + `r1-interfaces.md` +
> `r2-interfaces.md` + `r3-interfaces.md` (ALL frozen, ALL consumed — R4 consumes
> only envelopes and drives only public verbs; it amends nothing).
> Where this file names a signature, schema object, pinned string, step id, claim
> id, or encoding rule, it is final: executors implement it verbatim. Changing
> anything here = contract change (new ADR + conformance update, architecture.md §5).

## 0. Ground rules

### 0.1 No new packages, no new dependencies, no source edits

1. **Zero new npm dependencies in R4** (the plan's standing choice holds to the end;
   no `dependency-registry.json` fragment exists for this wave). Zero new workspace
   members: the root manifests, every `packages/**`, and every `products/**` file
   are untouched by all 3 tasks — **R4 writes no package or product source at all**,
   a stronger law than R2/R3's. A defect discovered in package code during R4 is a
   remediation dispatch under that surface's own contract + ADR, never a silent fix
   riding an R4 task.
2. New directories created by tasks (no scaffolds needed, none pre-committed):
   `conformance/renown-e2e/` (task #1), `renown/docs/` (task #2).
3. The wave consumes, frozen and unchanged: the m1/m2 surfaces, the r1 §2 envelope
   set (C2), the r2 §7.8 seventeen-envelope set, and the r3 §6 set (frozen at R3
   close — an entry condition, §0.6). R4 talks to the program exclusively through
   the frozen router (`renown <verb> … --json`) and the two stdio servers spawned
   per r3 §1.5/§3.1 — subprocesses and envelopes, never library imports of
   package internals beyond the sanctioned test conveniences in §1.5.

### 0.2 Inherited ground rules

m1 §0 error style, m2 §0 purity and fail-closed, and the r2 §0.2 hermeticity law
apply verbatim: temp `SOVERAIN_HOME`, temp corpus roots staged outside the repo
tree, temp git repos built programmatically (never the host repo), never touch
`~/.renown`, never assert a clean `git status` (golden non-churn is a GATE ritual,
§7 — not a suite assertion). `RENOWN_JUDGE` is **never set** by any R4 suite,
harness, or demo step (r2 §2.4.2: CI never spawns a model; the demo's judge step
uses the recorded provider with the §5.1 fixtures). Suites and the demo are
strictly read-only over the repo except `dist/` (`tsc -b`) and gitignored link
paths — the r2-demo posture, kept.

### 0.3 Stability laws

1. **No R4 task edits any existing source file, suite, fixture, script, or
   manifest.** Everything R4 lands is a new file under the §0.4 ownership table.
2. **Frozen goldens untouched; intended frozen-golden changes this wave: none.**
   New frozen artifacts (all `[ADR-0011]`): the §5.1 corpus fixture inputs,
   `conformance/fixtures/renown-e2e/demo-corpus-expected.json` (computed then
   frozen by #1), `renown/docs/identity-audit.json` (computed then frozen by #3).
3. **The full R3-close suite stays green under every R4 task**, and the byte
   behavior of every existing verb, server, and demo is untouched — R4 *executes*
   the program; it never modifies it.
4. **Universal claims stay conditioned and mechanism-named** (ADR-0009
   discipline). The one claim R4 publishes — versioned identity for the demo
   corpus — is published in the conditional, measured form of
   implementation-plan §1.3, carried by the §3.2 artifact, exactly as far as the
   receipts support and not one word further.

### 0.4 Single-writer rules

| Path | Writer | Notes |
|---|---|---|
| `conformance/renown-e2e/demo-corpus.test.ts` | #1 only | the e2e suite |
| `conformance/renown-e2e/harness.ts` | #1 only | staging + normalization + receipt driver (§1.5); #2/#3 import it, never edit it |
| `conformance/fixtures/renown-e2e/demo-corpus-expected.json` | #1 only (computed-then-frozen, `[ADR-0011]`) | §1.4 |
| `renown/docs/guide.md`, `renown/docs/misconceptions.md` | #2 only | §2.1/§2.4 |
| `conformance/renown-e2e/doc-claims.ts`, `conformance/renown-e2e/doc-claims.test.ts` | #2 only | §2.5 |
| `conformance/renown-e2e/final-sweep.test.ts` | #3 only | §3.1 |
| `renown/docs/identity-audit.json` | #3 only (computed-then-frozen, `[ADR-0011]`) | §3.2 — #2's guide cites the *path and rule*, never inlines the numbers |
| `checkpoints/renown-demo.sh`, `conformance/node-smoke-r4.mjs` | #3 only | §3.4/§3.5 |

**No `fixtures-r4.ts`** (suite-local `new URL(...)` constants — the standing
addendum-6 rule). No task stages any manifest. `renown/docs/*.json` commits and
every `conformance/fixtures/**` commit cite `[ADR-0011]` (the fixtures path is
hook-guarded; the docs artifact is freeze-list-guarded by this contract, §6).

### 0.5 The delegation-link ritual — SEVEN links (deviation from r3 §0.7's six, recorded)

R4 drives the router over the **whole** program surface, including
`index --profiles code` and code-host `ast`/`compile` (§1.3) — so the ritual
gains `renown-profiles-code` (the DECISIONS 2026-08-14 clean-clone ritual already
names it; r3's six-link form covered only that wave's needs). **Every R4
TaskRequest's instructions include this ritual verbatim, run from the worktree
root before any test invocation:**

```sh
mkdir -p packages/renown-index/node_modules/@soverain
for p in renown-profiles-code renown-algebra renown-identity renown-calibrate renown-embed renown-lsp renown-mcp; do
  ln -sfn ../../../$p "packages/renown-index/node_modules/@soverain/$p"
done
```

The demo script **verifies** all seven resolve and fails with this exact block as
the remedial message when any is missing (§3.4.1) — it never creates them (the
demo's read-only law, §0.2).

### 0.6 Entry condition and the two supersessions (ADR-0011 adjudications, encoded)

R4 dispatch begins only after the R3 gate closes (three references in the root
tsconfig, `bunx tsc -b --force` green, full suite green, the r3 §6 set frozen,
`checkpoints/r3-demo.sh` green from a clean clone, C3 handoff queued). Two
approved-plan discrepancies are superseded here and recorded in ADR-0011:

1. **The program demo is `checkpoints/renown-demo.sh`** — the plan's line-130
   "r4-demo.sh" is superseded by its own line-91 verification clause and the
   completion-plan ruling (plans/renown-completion.md Phase 7). There is no
   `r4-demo.sh`; the close-out demo carries the program's name.
2. **R4's guarded-path tag is `[ADR-0011]`** — the plan's line-130/133 ADR map
   predates the 2026-08-13 consumption of ADR-0009 by the conditioned H11 claim
   (ADR-0010's numbering note: R3 = 0010, R4 = 0011).

### 0.7 The sequential-dispatch law (binding for this wave)

R4 executes as **three sequential `dispatch-task.ts` runs** — never one
orchestrate epoch — per the completion-plan Phase-8 ruling (the strict #1→#2→#3
chain plus the open dependency-dispatch hole make an epoch strictly worse here).
Each dispatch: `--auto-merge --model claude-sonnet-5 --timeout-min 60`, launched
only after the predecessor is **merged** (branch-ahead verified), full
`conformance/` is green, and the predecessor's frozen artifact is committed.
The three TaskRequest JSONs are committed to `specs/requests/r4/` BEFORE their
dispatches (DECISIONS 2026-08-14 standing practice). Every request carries the
§0.5 ritual and cites only its own contract sections in `subagent_context`.

---

## 1. The e2e demo corpus + the frozen expectation (task #1)

Implementation-plan Phase 6 made real: **one corpus, every extension, one flow.**
The corpus is a fixture; its history is staged programmatically; the deterministic
surface freezes into one expectation file; the write-time surface runs over the
same staged corpus and turns the audit's honest nulls into the program's first
*published* informed-use rate (r3's demo prints a non-null rate over the R3
fixture, r3 §5.3 — R4 is where a rate over the full-extension corpus is frozen
and published, §3.2).

### 1.1 Corpus content requirements (`conformance/fixtures/renown-e2e/corpus/`, tdd-authored, `[ADR-0011]`)

The fixture is a **no-git overlay pair** (§1.2). Content requirements (tdd
chooses the exact prose/handles/values; every requirement conformance-visible):

| Requirement | Pin |
|---|---|
| registry | one corpus-root `renown-registry.json`, `renown/registry@2`: the r2 §2.8 drift vocabulary (byte-per-§2.8, as `entities scaffold` would merge it); a `confidence` dimension (scale `probability`, encoding `unit`) and an `outcome` dimension forming the r2 §3.1 join (mirror the renown-calibrate synthetic declarations); one `salience`-style dimension for the review-queue step; one poolable dimension with `pool: "sum"` + a matching `poolPolicies` entry (reduction `sum`, named independence); one `adapters` entry naming `.renown/adapters/char-ngram.json` (manifest byte-per-r2 §4.1); ≥ 4 `entities` + ≥ 3 `propositions` |
| entity cards | one handle with a **clarify chain** (def-v1→def-v2, one class); one handle with a **narrow edit** whose drift judgment arrives via the `judge-drift` recorded judge run (its superseded version is `superseded_by`-marked with `edit(narrow)` and NO drift subtree in the fixture — the missing-drift lint fires at `audit-preflight` and clears after `judge-drift`); one handle **split** (frozen; `split-into` naming two declared successor handles with cards) — **the split card is frozen in stage-1, never in stage-2** (amendment 8, D1: exemption (a) is ancestor-or-**equal** and staging commits each overlay as ONE commit, so a split landing in the same commit as the quarantined use exempts it and drives `frozenHandleViolations` silently to 0); one `same-as[p]` edge between two handles with `p` chosen so the §1.3 expand step's threshold includes it and a second, lower-`p` control edge is excluded |
| propositions | ≥ 3 declared, with same-sequence confidence occurrences (r2 §3.1.1): two resolved-binary (outcomes 0 and 1 represented), one unresolved; enough samples that `calibrate` produces ≥ 2 non-empty bins with at least one `belowFloor` under the default `--min-bin-n` |
| docs | markdown docs carrying: ≥ 8 level-0 occurrences of declared handles (the audit denominator); one **post-freeze unpinned** use of the split handle in stage-2 (the quarantine vector — exactly one `frozen-handle-use` error) and one **pinned** `(def-vN)` use on a **non-frozen** handle (survives) — **amendment 8, D2:** a pin exempts nothing while git is present (`exemptNoGit` is gated on `git === null`), so a pinned post-freeze use of the *frozen* handle would be a SECOND violation, not a survivor; ≥ 1 raw use with a `binds` judgment on its card clearing one backlog entry; a `judge(...)` meta-tag doctrine on confidence occurrences (the `--group-by` vector); one occurrence each of a planted near-pair (separator-variant names, char-ngram distance ≤ 0.4) plus control atoms |
| code host | one annotated `.ts.rn` (or `.ts`) source under `src/` with ≥ 1 sequence + tag in comments — the R1 surface appears in the flow (steps 01/03/04); it must index clean under `--profiles code` |
| adopt vector | `conformance/fixtures/renown-e2e/adopt/collisions.md` — OUTSIDE the corpus overlays (a literal `{<` would fail the corpus parse): ≥ 1 `open-digraph` collision in prose; step 05 runs on a temp copy |
| judge fixtures | `conformance/fixtures/renown-e2e/judge/*.json` — recorded-provider fixtures (r2 §2.4.1 keying) for the `judge-drift` step's `edit-drift` run and the card's `binds` judgment; **keyed against the final corpus bytes** — any later corpus edit re-keys them (regeneration = new ADR, the r2 §6.1 rule) |
| indexability | every corpus doc indexes `ok` (the quarantined and raw uses are identity-level findings, not parse failures) — step 01 exits 0 |
| rate bounds | the §1.5 driver informs a strict subset of handle occurrences: the frozen informed-use rate satisfies 0 < rate < 1 (a degenerate 0 or 1 would gut the honesty demonstration; self-checked before freeze, §1.6) |

### 1.2 Staged history (the binding mechanism)

`corpus/stage-1/**` and `corpus/stage-2/**` are overlay directories.
`stageCorpus` (§1.5) creates a temp root, copies stage-1, `git init` + commits
(`stage-1`), overlay-copies stage-2 (adds + overwrites), commits (`stage-2`).
Stage-1 holds the pre-edit cards and the pre-freeze docs (including the use of
the split handle that history exonerates) **and the frozen split card itself**;
stage-2 holds the edited cards (**narrow only** — amendment 8, D1) and the later
docs (including the one quarantined use). This
gives real `basis: "history"` bindings, a genuine pre-freeze/post-freeze
distinction (r2 §2.2's freeze rule), and a worktree-basis vector if a doc is
left uncommitted (none is, in v1 — recorded fence). Committer identity/date are
pinned by the harness (`RENOWN E2E <e2e@soverain.invalid>`, epoch-fixed dates)
so history is byte-reproducible.

### 1.3 The step catalog (pinned ids, order = execution order, one staged corpus per run)

Representative invocations; exact argv are suite constants. **Amendment 9
corrects two that would mislead:** step 01's root is **positional**
(`index <c> --profiles code --json`; `index --root <c>` exits 2 with the usage
block), and step 15's `calibrate` **requires `--root <c>`** to locate the
registry — without it the dimension is unlicensed and the step exits **2** with
`RC002`, not the pinned 1. **Amendment 10 (D9) extends that correction to steps
16, 17 and 18:** `pool` and both `report` forms default `root` to
`process.cwd()` and `datasetDir` to `join(root, ".renown", "dataset")`
([pool.ts:290](packages/renown-calibrate/src/pool.ts:290),
[reports.ts:674](packages/renown-calibrate/src/reports.ts:674)), so with
`runRouter`'s cwd pinned to the repo root (amendment 9) they would silently read
**the repository** instead of the staged corpus. All three now carry
`--root <c>` and `--dataset <tmp>/dataset`. Every step runs
through the frozen router against the staged root + a temp `SOVERAIN_HOME`;
`<exit>` is asserted; the stdout envelope (where listed) is normalized (§1.4)
and recorded under the step id.

| # | step id | drives | exit | envelope |
|---|---|---|---|---|
| 01 | `index` | `index --root <c> --profiles code --json` | 0 | m2 §2.5 index JSON |
| 02 | `query-written` | `query --written '^<handle>' --json` | 0 | m2 §2.5 query JSON |
| 03 | `ast-code` | `ast src/<file>.ts.rn --json` | 0 | `renown-ast/1` |
| 04 | `compile-map` | `compile src/<file>.ts.rn --json` | 0 | `renown-compile/1` (identity map — G12 live) |
| 05 | `adopt-scan` | `adopt <tmp>/collisions.md --json` | 1 | `renown-adopt/1` |
| 06 | `export` | `export --out <tmp>/dataset --json` | 0 | `renown-export/1` |
| 07 | `algebra-monotone` | a `scope(…) & written(…)` expression | 0 | `renown-algebra-result/1`, fragment `monotone` |
| 08 | `algebra-terminal` | an `all() \ scope(…)` expression | 0 | `renown-algebra-result/1`, fragment `terminal` |
| 09 | `entities-list` | `entities list --json` | 0 | `renown-entities-list/1` |
| 10 | `entities-refresh` | `entities refresh --json` | 0 | `renown-entities-refresh/1` (writes `.renown/lock.json` — the lock-active resolution path is live for the drive and idempotent, r2 §2.5) |
| 11 | `entities-report` | `entities report --json` | 0 | `renown-entities-report/1` (`bindingBasis: "git"`) |
| 12 | `audit-preflight` | `entities audit --json` (no receipts yet) | 1 | `renown-entities-audit/1`: `receipts: null`, `informedUseRate: null`, the pinned note, `missing-drift` ≥ 1, `frozenHandleViolations` = 1 |
| 13 | `judge-drift` | `judge <handle> --kind edit-drift --provider recorded --fixtures <dir> --write` | 0 | `renown-judge/1`, `accepted: true`, `written: true` |
| 14 | `reindex` | `index --root <c> --profiles code --json` | 0 | m2 index JSON (`parsed` ≥ 1 — the judged card re-indexes) |
| 15 | `calibrate` | `calibrate --dimension confidence --outcome outcome --dataset <tmp>/dataset --group-by judge --json` | 1 | `renown-calibrate/1` (belowFloor + unresolved warnings; doctrine lint populated) |
| 16 | `report-segments` | `entities report --json` → file → `report calibration --segments <file> --root <c> --dataset <tmp>/dataset …` | 1 | `renown-report/1`, `segmentation: "identity-class"` |
| 17 | `pool` | `pool --policy <name> --root <c> --dataset <tmp>/dataset --json` | 0 | `renown-pool/1` (multiset alongside, independence named) |
| 18 | `review-queue` | `report review-queue --confidence-dimension confidence --salience-dimension <d> --root <c> --dataset <tmp>/dataset --json` | 0 | `renown-report/1` |
| 19 | `similar-hybrid` | **suite form (amendment 10, D7):** step 07's envelope written to a temp file, then `similar --filter <file> '<text>' --json`. The pipe form is **undriveable through `runRouter`**, which spawns with stdin closed: `readFilterSource("-")` is `readFileSync(0)` ([similar.ts:508](packages/renown-embed/src/similar.ts:508)) and measurement shows both closed stdin and `/dev/null` yield `filtered: 0, results: []` — exit 0 with `filtered` non-null and the step proving **nothing**. `--filter <file>` differs only in `readFileSync(spec)` vs `readFileSync(0)` and shares the identical `parseFilterIds` path, so composition is proven non-vacuously. The true pipe form stays in `checkpoints/renown-demo.sh` §3.4 step 3, where a real shell pipe exists — proven once, where it can be | 0 | `renown-similar/1` (`filtered` **non-zero**, adapter stamped) |
| 20 | `near-atoms` | `similar --near-atoms --json` | 1 | `renown-near-atoms/1` (the planted pair, control pair absent) |
| 21 | `expand` | `query --written '^<handle>' --expand-same-as <p> --json` | 0 | `renown-identity-query/1` (one itemized expansion; control edge excluded) |
| — | *(drive: §1.5 receipt generation — both channels; not an expected.json step)* | | | |
| 22 | `audit-informed` | `entities audit --json` | 1 | `renown-entities-audit/1`: `receipts.files` = 2, `informedUseRate` non-null with 0 < rate < 1, span join grain, `rawUses.count` strictly below `audit-preflight`'s, the binds-judged entry absent from the backlog |

The two audit steps bracket the drive; their pinned delta is §1.6(f).
`entities scaffold` is deliberately absent from the catalog (every declared
handle is carded by construction; the scaffold surface is r2-demo's coverage).
Step 15's dataset is the step-06 export (pre-judge — the judge writes cards,
not propositions; recorded so nobody "fixes" the ordering).

### 1.4 `conformance/fixtures/renown-e2e/demo-corpus-expected.json` — schema, normalization, freeze governance

**Envelope `renown-e2e-expected/1` (FROZEN at R4 close):**

```jsonc
{ "schema": "renown-e2e-expected/1",
  "catalog": ["index", "query-written", /* …the §1.3 ids in order… */ "audit-informed"],
  "steps": { "<step id>": { "exitCode": 0, "envelope": { /* normalized */ } } } }
```

Pins:

1. **Normalization rule (the ONLY transformations, applied by `normalizeEnvelope`
   — §1.5):** (a) every occurrence, in any string value, of the staged corpus
   root in **all three** of its spellings → the literal `<corpusRoot>`: the
   realpath (macOS renders `/tmp/x` as `/private/tmp/x`), the as-spawned
   spelling, and — **amendment 9** — the **router-cwd-relative** spelling
   `path.relative(<router cwd>, root)`. The third is not optional bookkeeping:
   `ast`/`compile` render `document.path` relative to the process cwd, so the
   emitted bytes carry a `../` run whose LENGTH depends on how deep the repo is
   checked out (verified: `../../../../tmp/…` from the repo root vs
   `../../../tmp/…` one level up). Freezing that spelling would put a
   checkout-depth-dependent string in `demo-corpus-expected.json` and fail the
   §7 clean-clone gate on any machine whose clone sits at a different depth —
   the program's recurring clean-clone inversion class. `runRouter` therefore
   pins its cwd to the repo root so the relative spelling is deterministic.
   Likewise every occurrence of the
   temp `SOVERAIN_HOME` → `<home>`; of any other `<tmp>` path the step created
   (dataset dir, segments file) → `<tmp>`; (b) the value of every key named
   `generatedAt` or `servedAt` → `"<timestamp>"`. **Nothing else** — no sorting
   (orderings are contract-pinned upstream; a reorder is a real regression), no
   float rounding (r2 §7 pins summation orders; bytes are deterministic — a
   platform float divergence is an upstream defect to report, never a normalizer
   patch), no key dropping.
2. Serialization: `JSON.stringify(value, null, 2) + "\n"`; `steps` keys in
   catalog order; envelope objects verbatim as emitted post-normalization.
3. **Freeze governance (the r2 §6.2.1 oracle-expected pattern):** when the file
   is absent, the suite computes all steps, runs the §1.6 self-checks, writes the
   file, and passes with a logged `froze` note — the executor commits it
   `[ADR-0011]` in the same gated commit. When present, every step byte-compares.
   Regenerating a committed expectation afterward = a new ADR (architecture.md
   §5); the R4 gate diffs a fresh regeneration against the committed bytes (§7).

### 1.5 `conformance/renown-e2e/harness.ts` — staging, normalization, receipt driver (single writer: #1)

```ts
export interface StagedCorpus { readonly root: string; readonly home: string;
  readonly commits: { readonly stage1: string; readonly stage2: string }; }
export function stageCorpus(): Promise<StagedCorpus>;              // §1.2, temp dirs, pinned committer/dates
export function runRouter(args: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<{ exitCode: number; stdout: string; stderr: string }>;
  // structural redeclaration of the r3 §0.6 seam shape (bun→src / node→dist entry; stdin closed; env passthrough)
export function normalizeEnvelope(value: unknown, staged: StagedCorpus, extraTmp: readonly string[]): unknown;   // §1.4.1
export function driveReceipts(staged: StagedCorpus): Promise<{ lsp: number; mcp: number }>;
export function validateReceiptLineStrict(line: string): { ok: true } | { ok: false; reason: string };
  // the r3 §5.2 writer-strictness profile: r2 §2.7 shape AND grammar-valid handle,
  // ISO-8601 UTC servedAt, 64-char lowercase-hex contextSha256
```

`driveReceipts` pins (the write-time surface, r3 precedents):

1. **LSP leg** — spawn `[process.execPath, "packages/renown-lsp/src/server.ts"]`
   with the r3 §1.5 Content-Length transport, `clientInfo.name: "e2e"` (writer
   `"lsp:e2e"`); initialize on the staged root → didOpen a corpus doc →
   completion at the site of an **existing** handle occurrence (the textEdit
   replace-run makes the receipt span equal the indexed occurrence span — the
   span-grain join vector) → `workspace/executeCommand renown.recordReceipt`
   with the item's args → await the `renown/receipt` notification → shutdown.
   Result: ≥ 1 line in `.renown/receipts/lsp.jsonl`.
2. **MCP leg** — spawn `[process.execPath, "packages/renown-mcp/src/server.ts"]`
   (NDJSON framing, r3 §3.1), `clientInfo.name: "e2e"`; initialize → `check` over
   the bytes of a corpus doc containing ≥ 2 resolvable handles with `path`
   supplied → assert the `renown-mcp-serve/1` rejection (the serving) → retry
   passes → one proactive `definition` call. Result: ≥ 3 lines in
   `.renown/receipts/mcp.jsonl`.
3. Every line either channel produced is re-validated with
   `validateReceiptLineStrict`; the returned counts are the **strict** counts and
   must equal the `audit-informed` step's `receipts.records` (zero malformed in a
   toolchain-only corpus — the A2 permissive-reader/strict-writer cross-check
   from the R2 gate RECORD, made a standing e2e assertion).
4. Direct server spawn is deliberate (r3 §1.5/§5.2.2 precedent); the router
   `lsp`/`mcp` launcher rows are r3-demo's coverage, not re-proven here.

CLI mode (`import.meta.main`, for the demo script): `bun conformance/renown-e2e/
harness.ts stage` prints a staged root + home as JSON;
`… drive <root> <home>` runs `driveReceipts` and prints `{"lsp":n,"mcp":n}`.
Stray argv → usage on stderr, exit 2.

### 1.6 Self-checks before freezing (pinned; a freeze without them is invalid)

(a) the step set computed equals the §1.3 catalog exactly — no missing, no extra;
(b) `audit-informed`'s `informedUseRate` recomputes as informed/total from the
strict receipt lines the drive just wrote, and 0 < rate < 1; (c) the
`near-atoms` envelope contains the planted pair and not the control pair;
(d) `calibrate` reports `propositions.declared` equal to the registry's declared
count; (e) the `expand` envelope itemizes exactly one expansion; (f) the pinned
delta between the two audits is exactly: the `receipts` block (null → counts),
`informedUseRate` (null → the rate), `rawUses` (reduced by the informed
occurrences), and the `missing-drift` finding (present at preflight, cleared by
the judged edit of steps 13–14), plus the three keys **amendment 8 (D5)** adds to
the permitted delta: a `stale-lock` **warning** for the judged handle, present only
at `audit-informed` (the lock is written by step 10's `refresh` alone; step 13's
`judge --write` changes the card bytes and no second refresh follows, so
`cardSha256` mismatches after the judgment and not before — a true report of the
corpus's real state, not a defect to design around); `note` (receipts-null only);
and `receiptJoins` (receipts-non-null only). `frozenHandleViolations` and every
other finding identical.

---

## 2. The published documents + the doc-claims mechanism (task #2)

Documentation that can drift from behavior is a liability the program does not
accept: **every normative claim in the published docs is machine-checked against
the shipped CLI.** The plan's "user guide + envelope/API reference + misconception
doc" lands as two documents (the reference is guide §12) plus the checker.

### 2.1 `renown/docs/guide.md` — required structure (H2 sections, order pinned; prose unpinned)

1. What Renown is · 2. Install + first run (the clean-clone ritual incl. the
seven links, §0.5) · 3. Annotating documents (sequences, rags, modifiers; hosts:
markdown/text/ts-js/python) · 4. The registry (@2 kinds, conjunctive merge,
RN006) · 5. Indexing, querying, and the dataset (index/query/ast/adopt/compile/
export) · 6. The query algebra (two layers, honest negation, fragments, the SQL
oracle) · 7. Versioned identity (cards, lock, edit kinds, binding, judge — the
claim stated in implementation-plan §1's conditional form) · 8. The write-time
surface (LSP, VS Code, MCP, receipts, serve-before-accept) · 9. Calibration and
pooling · 10. Similarity and near-atoms (the separation law) · 11. **The identity
audit and the published numbers** (cites `renown/docs/identity-audit.json` by
path and states the §1.3 publication rule + C5-queued status; inlines NO
numbers — the artifact is #3's, §0.4) · 12. Envelope and exit-code reference
(one table row per public envelope `schema` string of the m2/r1/r2/r3/r4 freeze
lists, with owning verb and exit-code law) · 13. Claims appendix (§2.2).

### 2.2 The claim marker grammar (pinned)

A machine-checked claim is a sentence ending with the inline marker
`(claim <ID>)`, extracted with the pinned pattern
`/\(claim ([A-Z]+(?:-[A-Z0-9]+)*-[0-9]+)\)/g`. IDs: `C-<AREA>-<n>` in the guide,
`M-<n>` in the misconception doc. Section 13 is a table `| ID | Section | Claim |`
listing every marker in both documents; a marker absent from the table, or a
table row without a marker, fails the §2.5 coverage law.

### 2.3 The pinned claim floor (every ID below MUST appear and pass; the guide may add more)

| ID | Claim (meaning pinned; wording free) | Anchor |
|---|---|---|
| C-CLI-1 | exit-code law: 0 ok · 1 findings · 2 usage/environment, program-wide | r2 §5 |
| C-CLI-2 | unknown verb → usage listing all seventeen verbs, exit 2 | r1 §2.1.7 |
| C-CLI-3 | every **envelope-bearing** `--json` result carries a versioned `schema` string, and that set is exactly the r1/r2/r3/r4 freeze lists; the m1/m2 core shapes (`check`, `strip`, `index`, `query`) predate the convention and are pinned **unversioned** (**amendment 10, D6** — measured: `query --json` → `{ok,kind,matches,coverage,corpus}`, `check --json` → `{ok,diagnostics}`, `index --json` → `{ok,report,failedDocuments}`, none carrying `schema`. The former wording — "every `--json` result" — was false against the shipped CLI and no honest checker could pass it) | r1 §2.5 |
| C-CLI-4 | the guide's §12 envelope table names every frozen `schema` string of the r1/r2/r3/r4 freeze lists, one row each (**amendment 10**: closes the R4-entry hole — §2.5.1's bijection binds claim markers and the §13 appendix only, so a missing envelope row would drift silently; §2.3 permits ids beyond the floor and this one is **required**) | §2.1.12 |
| C-CORE-1 | a clean file strips byte-identically (G10) | r1 §5.2.2 |
| C-CORE-2 | values are never rescaled: `90` under percent ≠ `0.9`; RN006 fires instead | r1 §5.2.2 G14 |
| C-CORE-3 | code hosts never lose lines: compile's map is the identity (G12) | r1 §2.4 |
| C-ALG-1 | sequence-level absence is spelled `all() \ x`; no bare set negation exists | r2 §1.1 |
| C-ALG-2 | every algebra result reports its fragment classification | r2 §1.3.1 |
| C-ALG-3 | the algebra admits no similarity/embedding/judge construct | r2 §1.5 |
| C-ID-1 | clarify edits keep one identity class; non-clarify edits separate classes | r2 §2.1.4 |
| C-ID-2 | a non-clarify edit without a drift annotation fails lint (`missing-drift`) | r2 §2.2 |
| C-ID-3 | split/merge freezes the handle; new unpinned uses are quarantined | r2 §2.2 |
| C-ID-4 | an audit with no receipts reports null rate + the pinned note, never 0 | r2 §2.5 |
| C-ID-5 | informed = receipt-matched, and the audit names its join grain | r2 §2.5 |
| C-JUDGE-1 | out-of-vocabulary judge output is rejected; the card is untouched; exit 1 | r2 §2.4.4 |
| C-JUDGE-2 | CI never invokes a model: recorded provider default, `RENOWN_JUDGE` interlock | r2 §2.4.2 |
| C-CAL-1 | a wrong 0/1 prediction makes logLoss null + counted, never clamped | r2 §3.1 |
| C-CAL-2 | pooling refuses undeclared policies (RC003) and never crosses propositions | r2 §3.2 |
| C-EMB-1 | every similarity result is stamped with the adapter identity | r2 §4.3.5 |
| C-EMB-2 | the near-atom report is a lint: pairs found → exit 1 | r2 §4.3.6 |
| C-LSP-1 | completion serves the active definition; acceptance writes a validated receipt | r3 §1.2–1.3 |
| C-MCP-1 | serve-before-accept: the first use rejects with the definition attached; the retry passes; receipts logged | r3 §3.3 |
| C-AUD-1 | the published rate equals informed/total over well-formed receipts — proven by task #2's checker over a live drive. **Amendment 10, D8:** the claim's second half (the publication artifact reproduces under regeneration) is **not** task #2's to prove — `renown/docs/identity-audit.json` is #3's artifact (§0.4) and #2 is dispatched and gated before #3 exists, so a #2-side reproduction check could only pass vacuously. That half is discharged by `final-sweep`'s §3.3(a) always-on assertion. The two suites partition the claim; nothing goes unproven | §3.2–§3.3 |

### 2.4 `renown/docs/misconceptions.md`

The nine renown-spec §13.3 bullets, in spec order, as `M-1`…`M-9`. Each entry:
the misconception verbatim (quoted from §13.3), why it is wrong, and a
demonstration paragraph ending `(claim M-n)` whose checker **executes the naive
expectation and shows the actual behavior** (e.g. M-1: a `written` query on a
meta-only name matches no sequence while `meta(...)`/`scope` finds the carrier;
M-8: no core verb computes or accepts an embedding — the similarity surface is
a separate stamped verb and C-ALG-3's rejection holds). A misconception entry
whose demonstration cannot be expressed against the shipped surface is a
contract defect to raise, never a claim to soften silently.

### 2.5 `conformance/renown-e2e/doc-claims.ts` + `doc-claims.test.ts` — the execution contract

```ts
export interface ClaimContext { readonly repoRoot: string; stage(): Promise<StagedCorpus>;   // harness re-export
  readonly runRouter: typeof runRouter; readonly env: Readonly<Record<string, string | undefined>>; }
export interface ClaimResult { readonly id: string; readonly pass: boolean; readonly detail: string; }
export interface ClaimCheck { readonly id: string; run(ctx: ClaimContext): Promise<ClaimResult>; }
export const CLAIMS: readonly ClaimCheck[];                         // the registry; ids unique
export function extractClaimIds(markdown: string): readonly string[];  // the §2.2 pattern, document order
export function runClaims(ids: readonly string[], ctx: ClaimContext): Promise<readonly ClaimResult[]>;
```

Pins:

1. **The coverage law (a bijection, asserted by the suite):**
   `extractClaimIds(guide.md) ∪ extractClaimIds(misconceptions.md)` equals
   `{ c.id | c ∈ CLAIMS }`, no duplicates on either side, and the §2.1.13
   appendix table lists exactly the same set. Every claim in the published docs
   is executed; every checker checks a published claim; the §2.3 floor is a
   subset.
2. **Execution is hermetic and subprocess-shaped:** checkers drive the frozen
   router (and, for C-LSP-1/C-MCP-1, `harness.driveReceipts` over a fresh staged
   corpus) — never package internals. Each checker's failure message begins
   `claim <ID>: ` (the pinned prefix — a failing doc claim is findable from CI
   output alone).
3. Checkers assert behavior, not bytes of the docs: prose can be reworded freely;
   the marker + meaning are what bind.
4. `doc-claims.test.ts` (the CI entry): the coverage test, then the claims in
   batches per area (§5.2.2's counts). It imports `harness.ts` and touches
   nothing under `renown/docs/` except reading the two markdown files.

---

## 3. The final sweep, the audit publication, and the program demo (task #3)

### 3.1 `conformance/renown-e2e/final-sweep.test.ts` — the program-wide seeded re-run

Two tiers. The **always-on tier** re-executes every seeded generative suite in
the program at its committed CI depth, as child processes
(`[process.execPath, "test", <file>]`, env additions only, stdout captured,
bounded tail surfaced on failure); the **deep tier** — env-gated behind
`RENOWN_SWEEP_DEEP=1`, the wave's one new env flag — re-runs them at their deep
depths by fanning out the child flags below. The demo runs the sweep deep
(§3.4); default `bun test` runs the always-on tier (seconds, not minutes).

| # | child suite | seeds (pinned, consumed verbatim from the committed files) | deep flag fanned out |
|---|---|---|---|
| 1 | `conformance/renown/fuzz-grammar.test.ts` | `conformance/fixtures/renown/fuzz-seeds.json` — seeds `[20260812, 424243, 971131]`, ci 1000 → deep 100000 | `RENOWN_FUZZ_DEEP=1` |
| 2 | `conformance/renown-profiles/ts-scanner-oracle.test.ts` | `ORACLE_SEED = 20260813` plus `RENOWN_ORACLE_SEED` overrides `424242` and `271828` (the three DECISIONS-verified seeds; `TRIAGE_SEED_424242` stays pinned inside the suite) — three child runs | `RENOWN_ORACLE_DEEP=1` (deep = **flags, never fails**, on grammar-rejected input — the 602b618 semantics; the sweep asserts exit 0 and logs the triage-flag count) |
| 3 | `conformance/renown-algebra/oracle.test.ts` | `conformance/fixtures/renown-algebra/expr-seeds.json` — seeds `[11, 23, 37, 53, 71]`, 200 cases each | none exists — the standard matrix is the deep run (recorded honestly) |
| 4 | `conformance/renown/roundtrip-properties.test.ts` (G13/G14) | its committed fast-check seeds | none — re-run as committed |
| 5 | `conformance/renown-mcp/transcripts.test.ts` | `conformance/fixtures/renown-mcp/session-seeds.json` (values are R3-committed; this contract cites the file, never literals) | `RENOWN_MCP_DEEP=1` |

The sweep never mutates seed files, never adds ad-hoc seeds, and never sets
`RENOWN_JUDGE`. A child failure fails the sweep with the child's identity and
tail in the assertion.

### 3.2 `renown/docs/identity-audit.json` — the audit publication (**the §1.3 rule, operationalized**)

**Envelope `renown-audit-publication/1` (FROZEN at R4 close, `[ADR-0011]`;
computed then frozen by #3 on first green run):**

```jsonc
{ "schema": "renown-audit-publication/1",
  "corpus": "conformance/fixtures/renown-e2e/corpus (staged per r4 §1.2)",
  "generator": "conformance/renown-e2e/final-sweep.test.ts",
  "audit": { /* the audit-informed step's renown-entities-audit/1 envelope,
               verbatim (it is timestamp-free by construction); normalized
               per §1.4.1 */ },
  "channels": { "lsp": 1, "mcp": 3 },        // STRICT line counts per §1.5.3
  "claim": {
    "statement": "Versioned identity holds for this corpus as measured: strict within (handle, identity-class, informed use) at informed-use rate <rate>; graded, provenance-carrying, and never pooled across class boundaries; residuals per renown-implementation-plan §1.3.",
    "scope": "demo-corpus",
    "informedUseRate": 0.0,                  // copied from audit.informedUseRate; the frozen number
    "strictWithin": "(handle, identity-class, informed use)",
    "residuals": ["display-is-not-comprehension", "world-drift", "raw-uses", "measured-not-assumed"] },
  "unsupported": [ /* { "metric": "...", "value": null, "reason": "..." } — every
                      published metric whose input the receipts/corpus do not
                      support; expected empty for the demo corpus */ ],
  "repoCorpus": { "informedUseRate": null,
    "reason": "no receipts exist for the repository's own corpus; repo-level entities/ adoption is out of scope (D-gate decision pending) — the strong claim is NOT asserted for it" },
  "review": { "checkpoint": "C5", "status": "queued" } }
```

**The three mechanical laws of "exactly as far as receipts support":**

1. **Provenance closure.** Every number in the artifact is either a field of the
   frozen `audit-informed` `renown-entities-audit/1` envelope or a strict
   receipt-line count per §1.5.3 — no metric exists that the frozen audit
   surface does not compute. (`claim.informedUseRate` is a byte-copy of `audit.informedUseRate`;
   `<rate>` in the statement is its decimal rendering.)
2. **Null with reason.** Any metric whose supporting input is absent publishes
   `null` plus a machine-readable `reason` (the `unsupported` ledger and the
   pinned `repoCorpus` block — the r2 §2.5 honest-residual pattern lifted to the
   publication). Nothing is ever defaulted to 0 (ADR-0010's 0-of-0 ruling
   cannot arise here: §1.1 requires occurrences by construction).
3. **Reproducibility.** The artifact must byte-reproduce under regeneration
   (§3.3); the numbers cannot drift from the behavior that produced them without
   an ADR.

C4's pattern governs review: the artifact ships with `review.status: "queued"`;
C5's human sign-off is delivered via the R4 handoff doc (`renown/HANDOFF.md`)
and a C5-driven change to the published claim = a new ADR.

### 3.3 Regeneration equalities (final-sweep assertions, always-on tier)

(a) a fresh run that **replays the §1.3 catalog through `audit-informed`** —
**amendment 12**: at minimum every step that mutates identity state (01 `index`,
10 `entities refresh`, 13 `judge --write`, 14 `reindex`, the §1.5 receipt drive,
then the audit), **not** the shorthand "stage → drive → audit" this clause used
to say. That shorthand omitted step 13, so the regenerated audit still carried
`missing-drift` and never acquired the `stale-lock` warning, while the
expectation's `audit-informed` — taken at the END of the full catalog — carried
the opposite pair. The two clauses were mutually unsatisfiable: (b) below
requires byte-equality with a full-catalog audit, and §3.2 already pins the
artifact's `audit` object to "the `audit-informed` **step**'s envelope,
verbatim". Measured: publication `[missing-drift(error), frozen-handle-use]` vs
expectation `[stale-lock(warning), frozen-handle-use]`. The publication must be
the audit the catalog actually produces — anything shorter publishes a number
the demo never demonstrates. Normalized and wrapped per §3.2, it
byte-equals the committed `renown/docs/identity-audit.json` (absent → §1.4.3
freeze semantics: self-check, write, `[ADR-0011]` commit); (b) the artifact's
`audit` object byte-equals `demo-corpus-expected.json`'s `audit-informed` step
envelope (the two frozen artifacts can never disagree); (c) `channels` equals
the fresh drive's strict counts AND `audit.receipts.records` (§1.5.3); (d) the
`unsupported` ledger is empty for the demo corpus and `repoCorpus.informedUseRate`
is null with the pinned reason.

### 3.4 `checkpoints/renown-demo.sh` — the program demo (content law)

House form (r2-demo prologue: `set -euo pipefail`, `fail()`, tool checks,
`renown()` = `bun run --silent packages/renown-index/src/cli.ts`), strictly
read-only over the repo except `dist/`; temp homes/corpora via `mktemp -d`.
Pinned content, in order:

1. **Wiring:** verify the seven §0.5 links resolve (fail with the ritual block as
   the message when missing — never create); verify the §5.1 fixture files and
   both frozen artifacts exist non-empty; `bunx tsc -b` over the seven renown
   packages (profiles-code, algebra, identity, calibrate, embed, lsp, mcp).
2. **Stage** the corpus (`bun conformance/renown-e2e/harness.ts stage`) and print
   the two commit shas.
3. **Drive the catalog** — every §1.3 step in order against the staged root,
   echoing one `✓` line per step with its pinned exit code asserted (`set +e`
   capture for the expected-nonzero steps, the r2-demo pattern), including the
   audit-preflight null note printed verbatim.
4. **Write `.renown/near-atoms.json`** from the `near-atoms` step's output into
   the staged corpus (the r2 §0.3 row — the LSP hint surface's input exists in
   the flow).
5. **Drive receipts** (`… harness.ts drive`) and print the per-channel counts.
6. **Audit, informed:** run the `audit-informed` step, print the informed-use
   rate line, and diff the regenerated publication wrapper against the committed
   `renown/docs/identity-audit.json` (byte-equal or fail).
7. **The deep sweep:** `RENOWN_SWEEP_DEEP=1 bun test
   conformance/renown-e2e/final-sweep.test.ts` (deep is the demo's default; the
   recorded iteration escape hatch `RENOWN_DEMO_SHALLOW=1` skips only the deep
   tier and is never used at a gate).
8. **Docs claims:** `bun test conformance/renown-e2e/doc-claims.test.ts` (the
   published docs are re-proven in the same breath as the demo).
9. **node-smoke:** `node conformance/node-smoke-r4.mjs` (§3.5).
10. `echo "RENOWN CHECK-IN: PASS"` — the pinned final line, exit 0.

### 3.5 `conformance/node-smoke-r4.mjs`

Stock Node, no TS imports, hand-rolled structural checks: (a) parse
`renown/docs/identity-audit.json` — `schema` pinned, `claim.informedUseRate` a
number in (0,1), `channels.lsp ≥ 1`, `channels.mcp ≥ 1`,
`review.checkpoint === "C5"`, `repoCorpus.informedUseRate === null`; (b) parse
`conformance/fixtures/renown-e2e/demo-corpus-expected.json` — `schema` pinned,
`catalog` exactly the §1.3 id list, every catalog id present in `steps`; (c) one
router op under Node dist: `node packages/renown-index/dist/cli.js` with no verb
→ exit 2 and the seventeen-verb usage on stderr (r1 §2.1.7). Exit 0/1.

---

## 4. Error and exit-code law (no new tools ⇒ no new classes)

1. **No new error classes, no new RN/RX/RA/RI/RC/RE/RL/RM codes, no new
   envelopes beyond §6's two.** R4's surfaces are a suite set, a docs checker, a
   shell demo, and a node smoke.
2. Expected-nonzero child exits (`adopt-scan`, `audit-preflight`, `calibrate`,
   `report-segments`, `near-atoms`, `audit-informed` — all exit 1) are
   **asserted** exactly, never tolerated as ranges; every other child exit is
   asserted 0.
3. The demo fails via `fail()` naming the step id; the sweep's child failures
   carry the child suite path + bounded output tail; doc-claim failures carry the
   pinned `claim <ID>: ` prefix (§2.5.2); `harness.ts` CLI misuse → usage on
   stderr, exit 2 (house law).
4. Suites assert on parsed envelopes and exit codes — never on stderr prose
   (which stays unpinned) except where a byte-pinned line exists upstream (the
   audit note, the not-installed lines, the usage verb list).

## 5. Fixtures and suite obligations

### 5.1 Pre-committed fixture inputs (`[ADR-0011]`, tdd-authored at pre-dispatch)

The architect writes md/json only; `.rn`/`.ts`/card/doc sources are tdd-authored
(ADR-0007 §5.1 precedent). Committed before dispatch #1: the §1.1 corpus
(`corpus/stage-1/**`, `corpus/stage-2/**` — registry, cards, docs, the annotated
code host, `.renown/adapters/char-ngram.json`), `adopt/collisions.md`, and
`judge/*.json` (recorded fixtures keyed against the final corpus bytes — an
edit to any card re-keys them; regeneration = new ADR), plus
`judge/binds-contexts.json` (**amendment 8, D4**): the `--contexts` payload for
the `raw-use-binds` run. Without it the judgment is undriveable, not merely
thin — §2.4.4 validation requires the output to name one of the **supplied**
occurrence ids, and `--contexts` defaults to `[]`, so the constraint is
unsatisfiable when the file is absent. Computed-then-frozen by
tasks (`[ADR-0011]`): `demo-corpus-expected.json` (#1, §1.4),
`renown/docs/identity-audit.json` (#3, §3.2). No other R4 fixture exists; no
seed file is added (the sweep consumes the committed ones, §3.1).

### 5.2 Suite obligations (~35 tests; tdd finalizes counts, `number_of_tests` mechanically verified)

**§5.2.1 `conformance/renown-e2e/demo-corpus.test.ts`** (#1, 2st, ~13t) —
st1 (~9t): staging determinism (two pinned commits, byte-stable history);
steps 01–21 in catalog order (grouped: index+code-host 2t, algebra 2t,
identity/lock/lint/judge 2t, calibrate/pool/report 2t, similar/near-atoms/expand
1t); expected-file freeze/compare integrity + `normalizeEnvelope` unit vectors
(2t). st2 (~4t): LSP receipt leg (line strict-valid, span = occurrence span);
MCP serve-loop legs (rejection = the serving; retry passes; definition receipt);
the `audit-informed` step (non-null rate, join grain, the §1.6(f) delta); a
receipts-free staged copy still reports the honest nulls (the r2 §2.5
regression pinned e2e).

**§5.2.2 `conformance/renown-e2e/doc-claims.test.ts`** (#2, 2st, ~13t) —
st1 (~7t): coverage bijection over guide.md; floor batches C-CLI (1t), C-CORE
(1t), C-ALG (1t), C-ID (2t), C-JUDGE (1t). st2 (~6t): coverage extended over
misconceptions.md + appendix-table equality; C-CAL (1t); C-EMB (1t); C-LSP +
C-MCP via `driveReceipts` (2t); M-1…M-9 demonstrations (1t batch).

**§5.2.3 `conformance/renown-e2e/final-sweep.test.ts`** (#3, 2st, ~9t) —
st1 (~5t): the five §3.1 child re-runs (oracle counts as one test over three
seed runs). st2 (~4t): regeneration ≡ committed artifact; artifact.audit ≡
expected `audit-informed`; strict-count equalities (§3.3c); null-with-reason
ledger law (§3.3d). The demo script and node-smoke are gate-executed, not
bun-test-executed; #3's gated commit includes both, executable bit set.

## 6. Freeze list (freezes at R4 close — the program's last freeze)

New, frozen by this contract `[ADR-0011]`: `renown-e2e-expected/1` (schema + the
committed bytes), `renown-audit-publication/1` (schema + the committed bytes),
the §1.3 step catalog ids + order, the §2.2 claim-marker grammar + the §2.3
floor ids, `RENOWN_SWEEP_DEEP` + the §3.1 child-flag fan-out, the
`checkpoints/renown-demo.sh` step law + its final `RENOWN CHECK-IN: PASS` line,
the §3.5 node-smoke checks, and the §5.1 fixture inputs. Consumed frozen,
unchanged: every m1/m2/r1 (C2), r2 (§7.8), and r3 (§6) envelope, method, and
artifact. **At R4 close the program's whole envelope corpus is closed**: any
later change to any frozen surface anywhere in the renown program = a new ADR
under architecture.md §5 — there is no next wave to absorb it.

## 7. Task → contract-section map (3 tasks; DAG in architecture.md §2.7)

| # | task.file | depends on | Contract § | Owns / freezes | Size |
|---|---|---|---|---|---|
| 1 | `conformance/renown-e2e/demo-corpus.test.ts` | — | §1, §5.2.1 | `harness.ts`; freezes `conformance/fixtures/renown-e2e/demo-corpus-expected.json` `[ADR-0011]` | 2st, ~13t |
| 2 | `conformance/renown-e2e/doc-claims.ts` | #1 merged | §2, §5.2.2 | `renown/docs/guide.md`, `renown/docs/misconceptions.md`, `doc-claims.test.ts` | 2st, ~13t |
| 3 | `conformance/renown-e2e/final-sweep.test.ts` | #2 merged | §3, §4, §5.2.3, §6 | `checkpoints/renown-demo.sh`, `conformance/node-smoke-r4.mjs`; freezes `renown/docs/identity-audit.json` `[ADR-0011]` | 2st, ~9t |

Strictly serial: three sequential `dispatch-task.ts` runs per §0.7 (sequencing
is orchestrator-enforced between requests — each dispatch waits for the
predecessor's merge + full conformance + frozen-artifact commit; the request
JSONs need no cross-request `depends_on_tasks`). Executors implement signatures
and pins verbatim; each task's `subagent_context` = its contract sections + the
normative sections named there — nothing else — plus the §0.5 ritual in the
instructions block.
