# Shore activation contract

> **Status:** proposed human-authoring contract; prose only; not yet a protected
> SOVERAIN contract and not permission for an agent to change a protected surface.
>
> **Audience:** the human owner who will authorize and personally author the
> protected contract changes, the engineers who will implement them afterward,
> and an intelligent non-developer who needs to understand why the work matters.
>
> **Purpose:** specify exactly what must be built to turn the working Shore draft
> into a canonical, auditable SOVERAIN product without weakening the stack's
> ownership, privacy, or history guarantees.

**How to read this document:** sections 1–3 explain the product in ordinary language;
4–10 specify the stack changes; 11–15 specify Shore's records, application, failures,
and migration; 16–19 specify proof, ownership, completion, and errors; 20–22 provide a
human sign-off walkthrough and glossary. A non-developer can approve intent from
sections 1–3 and 20–22, then use the intervening sections to hold implementation to that
intent.

## 1. The short version, in ordinary language

Shore is already capable of producing a useful local reading of a person. It can
read only selected material, extract exact evidence, make falsifiable claims,
record confidence, accept corrections, compare readers, and show calibration over
time.

What it cannot yet honestly say is: **“every important operation I depend on is an
official capability of the SOVERAIN stack, every public record has a ratified
meaning, and a clean installation can reproduce and verify the whole process.”**

The missing work is not another summary screen. It is the legal and engineering
foundation beneath the screen.

Five things must become true:

1. **Writ must officially know how to read old content and history.** Today Writ's
   frozen public contract can describe the current contents of a desk, but it does
   not officially expose all of the historic, exact-content reads Shore needs.
   Shore must never work around that by running Git itself.
2. **Sprint must officially know how to retry without rewriting history.** Its
   draft contract simultaneously says that failed work can be retried and that a
   finished attempt can never be replaced, while its database gives each step only
   one row. Both promises cannot be true until attempts are modeled separately.
3. **Renown must become the only writer of proposition history.** Renown can read
   and lint versioned identity cards, but it has no public operation for safely
   appending a clarification, narrowing, widening, rename, split, merge, or
   contradiction. Shore currently demonstrates this by writing Renown syntax
   itself. That is useful as a prototype and unacceptable as a permanent boundary.
4. **Shore's records must acquire one ratified meaning.** The six planned public
   records exist as draft ArkType validators, but their identity rules, event-time
   rules, generated JSON Schemas, supporting revocation/prediction records, and
   package surface are not ratified.
5. **Fleet must prove that all of the above shipped together.** A local dirty tree
   is evidence that the design can work. It is not evidence that a clean user can
   install one coherent stack revision and reproduce it.

When this contract is complete, Shore will be able to say:

> I read only the desks you granted. I can prove the exact committed bytes I saw.
> My claims cite those bytes. My scores and seal are reproducible. Your correction
> did not erase my original claim. Renown, not Shore, owns the change in meaning.
> Sprint preserved every attempt. A review file shares no evidence unless you chose
> it. Nothing here became policy, memory, or action without another explicit act.

## 2. What this solves that the current stack does not

| Current limitation | Why it matters to a person | Capability this contract adds |
|---|---|---|
| Writ's frozen M4 export set lacks historic blob, historic desk, history, staging-inspection, and exact-path commit verbs | Shore either bypasses Writ or cannot prove what it read and wrote | A sanctioned read/history/append ledger owned entirely by Writ |
| Sprint stores one terminal row per step while also promising failed/blocked retries | A retry must either overwrite history or fail | Append-only step attempts and run invocations; old outcomes remain visible |
| Renown reads identity cards but does not own a public edit transaction | Every product could invent a slightly different identity syntax | One validator, planner, encoder, and transition writer for all proposition history |
| Draft Shore validators use non-projectable ArkType `.narrow()` predicates | Runtime validation and portable JSON Schema can silently disagree | JSON-Schema-projectable ArkType declarations and byte-stable generated schemas |
| A Shore `readingId` can collide when sealed event details differ | Two different readings can fight for one immutable storage identity | A non-circular reading identity derived from the complete sealed body |
| Grant/evidence timestamps and identities mix content with events inconsistently | Replays can look like mutations; revocation can look like an edit | Explicit content identity versus append-only event identity rules |
| Trusted-reader corrections resemble canonical proposition versions | A reader's opinion can accidentally appear to rewrite the subject's identity | Resolver-specific correction proposals; only a subject-authorized transition updates Renown |
| Review bundles are digested but reader authentication is not expressed | Tamper detection can be mistaken for proof of authorship | Explicit distinction between digest integrity and optional cryptographic authorship |
| The original single-file report embeds all quotations and an internal corpus path even when the UI hides them | Sending the “report” can silently send the private corpus | Claims-only portable records and explicit excerpt-by-excerpt opt-in |
| The original page loses answers on reload and stamps answers with report-generation time | A correction can vanish or appear to have happened before it did | Immediate Writ-backed persistence, resolver isolation, and real event clocks |
| Competing predictions can be displayed but not structurally resolved later | Shore cannot distinguish “prediction failed” from “claim was edited” | An append-only prediction-outcome event linked to newly authorized evidence |
| `products/shore` advertises a schema generator that does not exist | The promised portable contracts cannot be reproduced | A real generator, check mode, six public schemas, and supporting internal schemas |
| The full repository is 1392/1393 rather than green | The draft widens a frozen public API without ratification | A human-authored ADR/contract update and a clean, green compatibility candidate |

## 3. A concrete example of the finished system

Assume a person grants two Writ desks named `journal` and `project-notes`.

1. Writ resolves each desk at a specific committed tree and returns a deterministic
   snapshot. Material outside those two snapshots does not exist from Shore's point
   of view.
2. Shore records the grant as an authorization event. The event includes the exact
   snapshot digests, the model-egress rule, the creation time, and an advisory/native
   enforcement label. It contains no implied permission beyond those snapshots.
3. Writ returns the exact UTF-8 text of each named blob. Shore creates a temporary,
   content-addressed packet. A cloud judge, if enabled, cannot run until the person
   has reviewed and approved that exact packet digest.
4. Shore extracts evidence records. Each record identifies one source blob and one
   exact byte span. The quotation itself stays local. The identity of the evidence
   does not depend on an arbitrary extraction clock.
5. Sprint freezes the run. Its manifest pins the corpus, prompt, scorer, judge,
   spawner label, and deterministic spine. No process executes before verification.
6. If a step fails and later succeeds, Sprint records two attempts. It does not
   replace the failure with the success. A previously passed step is reused and is
   not rerun.
7. Shore publishes a sealed reading. The seal covers every claim, every cited
   evidence identifier, every contradiction, coverage limits, scorer version,
   judge provenance, Sprint manifest, presentation order, event time, and lineage.
8. The person marks a claim `partly` and writes a narrower formulation. Shore first
   records the resolution. If the person explicitly accepts the wording as their own
   proposition, Renown plans and applies the narrowing. Shore stores only the Renown
   transition receipt; it never constructs Renown syntax.
9. A trusted reader may propose different wording. That proposal remains attached to
   that reader. It cannot become the subject's active Renown proposition unless the
   subject performs a separate acceptance act.
10. Six months later, new authorized evidence contradicts the old proposition.
    Shore reopens the question and records whether evidence changed, interpretation
    changed, proposition meaning changed, or the person may have changed. The old
    reading continues to render byte-for-byte.

## 4. Contract language and authority

The key words **MUST**, **MUST NOT**, **REQUIRED**, **SHALL**, **SHALL NOT**,
**SHOULD**, **SHOULD NOT**, and **MAY** are normative.

This proposal becomes binding only when the human owner:

1. authors and accepts a new ADR;
2. authors or ratifies the corresponding protected contract files;
3. authors or ratifies every protected declaration, validator, encoder, public
   re-export, package export map, error code, generated schema, conformance assertion,
   and protected-manifest entry affected by the change; and
4. activates a clean candidate through Fleet with a compatibility receipt.

An agent signature, a hardware signature applied to agent-authored protected bytes,
or approval in chat does not substitute for human authorship under the repository
policy.

## 5. Scope

### 5.1 Required work

This contract covers:

- additive Writ historic-read and exact-append operations;
- the Sprint run-log correction required for honest resumability;
- a public Renown identity-transition planner and applier;
- Shore's public record schemas, supporting event schemas, canonicalization, and
  package boundary;
- removal of product-local Git and Renown encoding workarounds;
- privacy, migration, portability, accessibility, and failure behavior;
- conformance, clean-checkout, and Fleet activation.

### 5.2 Explicitly deferred work

This contract does not pretend that later milestones already exist:

- **Native containment** remains M12 work. On macOS and in the current TypeScript
  process, Shore MUST say `advisory`.
- **Adopt as a practice** remains M5-dependent. Shore MUST NOT create a Memore
  spectacle automatically, and MUST NOT display an adoption action until the M5
  integration contract exists.
- **Automatic schedules** remain out of scope. The review queue is computed when the
  user opens Shore.
- **Multi-user tenancy, hosted accounts, telemetry, synchronization, and a hosted
  backend** are out of scope.
- **Model-based spines in Sprint** remain out of scope until the provenance-bearing
  model adapter contract exists.

These deferrals do not block an advisory, local-only Shore activation. They block only
claims about native containment or Memore promotion.

## 6. Non-negotiable system laws

Every implementation decision below is subordinate to these laws.

### 6.1 Authority law

1. Writ alone owns repository history, desk projection, staging, and commit
   mechanics. The primitive that owns a file format may produce its bytes, but only
   Writ may turn those bytes into a repository-history operation used by Shore.
2. Renown alone owns identity-card syntax, version transitions, registry and lock
   bytes, and drift encoding. Renown supplies those bytes to an injected persistence
   seam; it does not acquire a reverse dependency on Writ.
3. Sprint alone owns frozen execution manifests, run attempts, deterministic gates,
   injected judgment, resumability, and improvement proposals.
4. Harkness alone owns enforceable scope decisions. An enforcement string in Shore or
   Sprint is descriptive metadata, not authority.
5. Shore owns epistemic records: consent, evidence references, readings, resolutions,
   review packs, prediction outcomes, and calibration.
6. Memore owns prescriptions. Shore observations MUST NOT become prescriptions without
   a separate explicit act through a later Memore integration.

### 6.2 Immutability law

1. A published reading MUST never change.
2. A resolution MUST append; it MUST NOT replace the claim it addresses.
3. A Renown definition transition MUST append a new version or freeze/link handles; it
   MUST NOT rewrite an old definition sequence.
4. A terminal Sprint attempt MUST never change.
5. Revocation MUST append a revocation event; it MUST NOT rewrite the original grant.
6. Derived current-state views MAY change because they are recomputed from immutable
   events. They MUST be clearly labeled as views rather than original records.

### 6.3 Content-addressing law

1. Every identifier described as a digest MUST be lowercase SHA-256 over the exact
   canonical UTF-8 bytes defined here.
2. An identifier MUST cover every field that can change the meaning of the identified
   record.
3. Event time MUST be included when two otherwise identical acts are intended to be
   distinct events.
4. Event time MUST be excluded when the identifier denotes reusable content rather
   than an act.
5. A verifier MUST recompute identifiers; checking shape alone is insufficient.

### 6.4 Privacy law

1. Nothing outside selected Writ desk snapshots may enter a packet, search result,
   prompt, judge fixture, reading, review pack, or calibration input.
2. Raw quotations MUST remain local unless a person affirmatively selects individual
   excerpts for a specific review pack.
3. A portable reading MUST contain evidence identifiers and summaries, not source
   paths or quotations.
4. A default review pack MUST contain no quotation and no source path.
5. Revocation prevents future reads. It MUST NOT be described as erasing existing Writ
   history or previously transmitted packets.

### 6.5 Judgment law

1. Model output is a proposed interpretation, never authority.
2. A deterministic gate runs before a judge.
3. A judge may only subtract from deterministic acceptance: pass, fail, or abstain.
4. A judge cannot choose the corpus, create source evidence, assign the final support
   score, select publication, alter policy, or update Renown.
5. CI MUST use recorded fixtures and MUST NOT call a live model.

### 6.6 Human-legibility law

Every boundary error MUST state:

- what Shore attempted;
- which record, desk, path, statement, or attempt was affected;
- which invariant failed;
- whether any durable write occurred; and
- the safest next action.

An error that exposes only a Git command, schema path, stack trace, or error code is
insufficient for the primary user interface.

## 7. Required human-authored deliverables

The human session MUST produce or explicitly decline each item below.

### 7.1 Governance artifacts

1. A new accepted **ADR-0020**, covering all protected changes in this contract.
2. An amendment to `specs/contracts/m4-interfaces.md` defining the Writ additions.
3. An amendment to `specs/contracts/m6-interfaces.md` resolving the attempt-history
   contradiction and timestamp comparison rule.
4. An amendment to `specs/contracts/r2-interfaces.md` defining the Renown transition
   writer and any new identity relations.
5. A new Shore interface contract under `specs/contracts/`, including the exact schema
   family, generated-schema policy, package surface, and error table.
6. A human-reviewed protected-surface manifest that classifies every touched path.
7. Updated conformance assertions and fixtures in the same protected contract-change
   commit where repository policy requires sibling mirrors.

### 7.2 Implementation artifacts after the contract is authored

1. Writ modules and root exports implementing section 8.
2. Sprint migration, store, executor, CLI, package exports, and conformance implementing
   section 9.
3. Renown identity planner/applier, card parser extensions, registry/lock integration,
   package exports, and conformance implementing section 10.
4. Shore ArkType source declarations, schema generator, JSON Schemas, narrow public
   index, package map, persistence updates, and removal of workarounds implementing
   sections 11–13.
5. Fleet candidate, clean-checkout build, compatibility receipt, and activation report
   implementing section 16.

## 8. Writ historic-read and exact-append contract

### 8.1 Problem being solved

M4 can snapshot a desk at the current committed tree. Shore also needs to:

- reproduce a desk at a previously granted revision;
- read the exact text of a content-addressed blob;
- explain how a desk changed over time;
- inspect staged state before a durable append; and
- commit exactly Shore's newly written record paths without capturing unrelated work.

Without official Writ operations, Shore must either lose reproducibility or become a
second Git client. Both outcomes violate the stack.

### 8.2 Required public surface

`@soverain/writ-core` MUST add the following flat root exports. Their final signatures
MUST be human-authored in the M4 amendment.

```ts
export type BlobTextOutcome =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly errors: readonly WrIssue[] };

export function readBlobText(
  library: Library,
  blobSha: string,
): BlobTextOutcome;

export function snapshotDeskAt(
  library: Library,
  definition: DeskDefinition,
  treeish: string,
): SnapshotOutcome;

export interface DeskHistoryChange {
  readonly path: string;
  readonly beforeBlobSha: string | null;
  readonly afterBlobSha: string | null;
  readonly kind: "added" | "modified" | "removed";
}

export interface DeskHistoryEntry {
  readonly commitId: string;
  readonly parentId: string | null;
  readonly authoredAt: string;
  readonly subject: string;
  readonly snapshotDigest: string;
  readonly changes: readonly DeskHistoryChange[];
}

export type DeskHistoryOutcome =
  | { readonly ok: true; readonly entries: readonly DeskHistoryEntry[] }
  | { readonly ok: false; readonly errors: readonly WrIssue[] };

export function deskHistory(
  library: Library,
  definition: DeskDefinition,
  limit?: number,
): DeskHistoryOutcome;

export interface StagedEntry {
  readonly path: string;
  readonly blobSha: string | null;
}

export type StagedOutcome =
  | { readonly ok: true; readonly entries: readonly StagedEntry[] }
  | { readonly ok: false; readonly errors: readonly WrIssue[] };

export function stagedEntries(library: Library): StagedOutcome;

export function commitPaths(
  library: Library,
  paths: readonly string[],
  message: WritMessage,
): CommitOutcome;
```

### 8.3 `readBlobText` requirements

1. `blobSha` MUST be a lowercase hexadecimal Git object identifier of the length
   supported by the library's object format.
2. The operation MUST request a blob object. A tree, commit, tag, missing object, or
   abbreviated object that resolves ambiguously MUST fail.
3. Output MUST be valid UTF-8 text. Invalid UTF-8 MUST fail rather than being silently
   replaced with the Unicode replacement character.
4. The returned string, re-encoded as UTF-8, MUST equal the blob bytes.
5. The operation MUST be read-only and MUST flow through the injected `GitRunner` seam.
6. No path lookup is permitted. The blob identifier is the whole authority of this
   operation.

### 8.4 `snapshotDeskAt` requirements

1. `treeish` MUST be non-empty, MUST NOT begin with `-`, and MUST resolve to a committed
   tree or commit.
2. Membership MUST be evaluated against that resolved tree, never the working tree and
   never current `HEAD` unless `HEAD` is the supplied value.
3. The resulting `DeskSnapshot` encoding and digest MUST be identical to M4's current
   snapshot algorithm.
4. The result's `treeRef` MUST be the resolved tree identifier, not the untrusted input
   spelling.
5. A later desk-definition change MUST NOT alter a historical grant because the grant
   pins both `definitionDigest` and `snapshotDigest`.

### 8.5 `deskHistory` requirements

1. `limit` defaults to `100` and MUST be an integer from `1` through `10_000`.
2. Results MUST be newest first, with deterministic commit ordering.
3. Only commits that change membership or blob identity inside the supplied desk are
   returned.
4. Changes within an entry MUST be sorted by repository-relative path.
5. Renames MUST be represented as one removal and one addition unless Writ later adopts
   a separately contracted rename identity. Shore MUST NOT infer identity from Git's
   similarity heuristic.
6. `snapshotDigest` MUST be the desk snapshot after that commit.
7. An unborn library returns an empty successful history.
8. Merge commits use the first parent for the before/after comparison in version 1; this
   choice MUST be stated in the human-authored contract and tests.

### 8.6 `stagedEntries` requirements

1. Entries MUST be sorted by path.
2. `blobSha: null` means a staged deletion.
3. The function MUST report only the index. It MUST NOT refresh, add, reset, or otherwise
   mutate it.
4. Rename detection is not part of this operation; the exact staged paths are reported.

### 8.7 `commitPaths` requirements

1. Every path MUST be repository-relative POSIX spelling.
2. Absolute paths, backslashes, NUL, empty strings, empty segments, `.` segments, and
   `..` segments MUST fail before any Git mutation.
3. Duplicate paths MUST be removed and the final list sorted.
4. The index MUST be empty before the operation. Pre-existing staged content MUST cause
   a dedicated staged-conflict failure before `git add`.
5. Writ MUST add only the requested paths.
6. Writ MUST inspect the staged set after adding. Any staged path outside the requested
   set MUST fail closed and MUST NOT commit.
7. If none of the requested paths changed, the operation returns the current `HEAD`
   without creating a commit.
8. The structured Writ message format remains the M4 format.
9. A commit failure MUST report that requested content may remain staged. The API MUST
   NOT claim rollback if it did not perform one.
10. Shore MUST keep its dedicated Writ library clean between operations, so the
    staged-conflict branch represents corruption or external interference rather than a
    normal workflow.

### 8.8 Writ errors

The human M4 amendment MUST allocate stable errors for at least:

- invalid historic revision;
- invalid or non-text blob;
- invalid exact-commit path;
- pre-existing staged-content conflict; and
- post-add staged-set mismatch.

Reusing `WR002` or `WR003` is permitted only if the human contract explicitly states
the mapping and the UI still produces the human-readable explanation required by
section 6.6.

### 8.9 Writ acceptance

Writ is complete only when:

1. the root export conformance set includes the new names and contains no authority
   vocabulary;
2. existing M4 behavior remains byte-compatible;
3. historic snapshots reproduce across different commit times;
4. Unicode byte spans round-trip exactly;
5. a planted unrelated staged file prevents `commitPaths` from committing anything;
6. deletion and rename cases produce deterministic history;
7. every test uses scratch repositories, never the development checkout; and
8. the repository-wide exact-export test is green without weakening its exactness.

## 9. Sprint append-only attempt contract

### 9.1 Problem being solved

The current M6 contract assigns one database row to `(run_id, ordinal)`, declares a
`failed`, `blocked`, or `skipped` row immutable, and also says that a resume retries the
first non-passed ordinal. A second attempt at that ordinal therefore has nowhere to go.
Overwriting the old row violates history; refusing to retry violates resumability.

This is a contract contradiction, not an implementation bug that should be hidden with
an `UPDATE`, a delete, or a special Shore runner. M6 MUST be amended before Sprint is an
activation dependency of Shore.

In ordinary language, the repair is simple: a **run** names frozen work; an
**invocation** is one occasion on which someone tried to continue that work; an
**attempt** is what happened when one step ran during that invocation. Those are three
different things and require three different identities.

### 9.2 Required public concepts

The human M6 amendment MUST define the following concepts with these exact names:

```ts
type RunStatus = "running" | "passed" | "failed" | "blocked" | "interrupted";
type AttemptStatus = "pending" | "passed" | "failed" | "blocked" | "interrupted";
type ReportStepStatus = "passed" | "failed" | "blocked" | "skipped";

interface RunRecord {
  readonly runId: string;
  readonly chainNoun: CompoundNoun;
  readonly chainDigest: Sha256Hex;
  readonly manifest: string;          // the first accepted frozen-manifest bytes
  readonly createdAt: IsoUtcTimestamp;
}

interface RunInvocationRecord {
  readonly runId: string;
  readonly invocation: number;        // positive, contiguous within the run
  readonly status: RunStatus;
  readonly startedAt: IsoUtcTimestamp;
  readonly endedAt: IsoUtcTimestamp | null;
}

interface StepAttemptRecord {
  readonly runId: string;
  readonly ordinal: number;
  readonly attempt: number;           // positive, contiguous within the ordinal
  readonly invocation: number;
  readonly noun: CompoundNoun;
  readonly spineDigest: Sha256Hex;
  readonly status: AttemptStatus;
  readonly gate: boolean | null;       // null only while pending/interrupted before gate
  readonly exitCode: number | null;
  readonly signal: string | null;
  readonly timedOut: boolean;
  readonly stdoutDigest: Sha256Hex | null;
  readonly stderrDigest: Sha256Hex | null;
  readonly evidence: readonly string[];
  readonly ignoredEvidence: number;
  readonly judgeVerdict: Verdict | null;
  readonly judgeReason: JudgmentReason | null;
  readonly judgment: string | null;
  readonly startedAt: IsoUtcTimestamp;
  readonly endedAt: IsoUtcTimestamp | null;
}

interface ProposalRecord {
  readonly proposalId: string;
  readonly runId: string;
  readonly ordinal: number;
  readonly attempt: number;
  readonly invocation: number;
  readonly kind: "spine-improvement";
  readonly currentSpineDigest: Sha256Hex;
  readonly text: string;
  readonly rationale: string;
  readonly status: "proposed";
  readonly createdAt: IsoUtcTimestamp;
}
```

`StepOutcome` in the invocation report MUST additionally expose `attempt: number | null`
and `reused: boolean`. A `skipped` report item has `attempt: null`; a reused passed item
names the original successful attempt.

The store MUST expose at least:

```ts
openInvocation(manifest, clock): {
  readonly resumed: boolean;
  readonly run: RunRecord;
  readonly invocation: RunInvocationRecord;
};
readRun(runId): RunRecord | null;
readInvocations(runId): readonly RunInvocationRecord[];
readStepAttempts(runId, ordinal?: number): readonly StepAttemptRecord[];
beginAttempt(input, clock): StepAttemptRecord;
finishAttempt(input, clock): StepAttemptRecord;
closeInvocation(runId, invocation, status, clock): void;
```

The superseded `readSteps(runId)` surface is removed before M6 activation. Consumers use
`readStepAttempts`; `RunReport.steps` remains the complete one-item-per-chain-step view.
This avoids a second lossy “latest state” representation masquerading as history.

### 9.3 Required storage model

M6 storage schema `user_version` is `2` and MUST use:

```sql
CREATE TABLE runs (
  run_id TEXT PRIMARY KEY,
  chain_noun TEXT NOT NULL,
  chain_digest TEXT NOT NULL,
  manifest TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE run_invocations (
  run_id TEXT NOT NULL REFERENCES runs(run_id),
  invocation INTEGER NOT NULL,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  PRIMARY KEY (run_id, invocation)
);

CREATE TABLE run_step_attempts (
  run_id TEXT NOT NULL REFERENCES runs(run_id),
  ordinal INTEGER NOT NULL,
  attempt INTEGER NOT NULL,
  invocation INTEGER NOT NULL,
  noun TEXT NOT NULL,
  spine_digest TEXT NOT NULL,
  status TEXT NOT NULL,
  gate INTEGER,
  exit_code INTEGER,
  signal TEXT,
  timed_out INTEGER NOT NULL,
  stdout_digest TEXT,
  stderr_digest TEXT,
  evidence TEXT NOT NULL,
  ignored_evidence INTEGER NOT NULL,
  judge_verdict TEXT,
  judge_reason TEXT,
  judgment TEXT,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  PRIMARY KEY (run_id, ordinal, attempt),
  FOREIGN KEY (run_id, invocation)
    REFERENCES run_invocations(run_id, invocation)
);

CREATE TABLE proposals (
  proposal_id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  ordinal INTEGER NOT NULL,
  attempt INTEGER NOT NULL,
  invocation INTEGER NOT NULL,
  kind TEXT NOT NULL,
  current_spine_digest TEXT NOT NULL,
  text TEXT NOT NULL,
  rationale TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (run_id, ordinal, attempt)
    REFERENCES run_step_attempts(run_id, ordinal, attempt),
  FOREIGN KEY (run_id, invocation)
    REFERENCES run_invocations(run_id, invocation)
);
```

The table and column names shown above are exact. Separate invocation and attempt keys,
foreign-key linkage, and the absence of any retry key collision are binding.

### 9.4 Invocation and attempt rules

1. The first invocation of a run is `1`. Every later invocation is the previous maximum
   plus one. Allocation occurs under one SQLite immediate transaction; gaps and
   duplicate invocation numbers are invalid.
2. Only one invocation for a run may be `running`. A second open without explicit
   `resume:true` fails before any spawn. Under M6's single-runner-per-database contract,
   `resume:true` asserts that the stored running invocation is abandoned; the store
   closes it and any pending attempt as `interrupted` before opening its successor.
   Shore separately holds an exclusive data-root instance lock so two live Shore
   servers cannot make that assertion concurrently.
3. The first attempt of an ordinal is `1`. Every retry is the previous maximum plus
   one. Gaps and duplicate attempt numbers are invalid.
4. `beginAttempt` inserts `pending`; `finishAttempt` may transition only that pending
   row to one terminal status. Once terminal, every byte of that row is immutable.
5. If a process dies with a pending attempt, the next `openInvocation` MUST first mark
   that pending row `interrupted`, using the new invocation's start time as its end
   time, before creating another attempt. A second terminalization is forbidden.
6. A passed ordinal is never spawned or judged again for the same run. Its successful
   attempt is surfaced with `reused: true` in every later report.
7. A failed, blocked, or interrupted ordinal is retried with a new attempt row.
8. A later ordinal that was not reached has no attempt row. `skipped` is synthesized in
   the report for that invocation; it is not persisted as a terminal attempt that would
   obstruct future work.
9. The first non-passed effective ordinal is the resume boundary.
10. The deterministic gate continues to run before the judge. A false gate invokes no
   judge and produces `failed`; a passed gate plus judge `pass` produces `passed`;
   judge `fail` produces `failed`; judge `abstain` produces `blocked`.
11. An invocation closes `passed` only when every ordinal has a successful attempt. It
    closes with the first terminal non-pass status otherwise. A thrown spawner or
    process interruption closes it `interrupted` when the process can still record it.
12. The report always contains one item per chain step. The database need not.
13. A proposal records the exact `invocation` and `attempt` whose judgment produced it;
    its ID includes `runId`, `ordinal`, `attempt`, and text. Proposals remain append-only
    and `proposed`; retry support MUST NOT add an apply, accept, promote, or rewrite
    path.

### 9.5 Manifest time and resume identity

`frozenAt` MUST remain non-identity event metadata, as the present M6 digest rule
intends.

1. `verifyManifest` MUST validate an actual canonical UTC-second timestamp, not merely
   `typeof value === "string"`.
2. `manifestDigest` and `runId` continue to exclude `frozenAt`.
3. The first accepted frozen manifest supplies the run's stored `manifest` bytes and
   `createdAt`.
4. A later freeze of the same draft may carry a later `frozenAt` and the same `runId`.
   Resume compares the complete digest-bearing draft projection and recomputes the
   digest; it does not reject solely because this later event timestamp differs.
5. The store returns the first accepted manifest as the canonical run manifest. It
   MUST NOT replace it with the later freeze.
6. Any difference in chain, workspace, inputs, judge binding, spawner binding, or step
   projection changes the digest/run ID or fails verification before execution.

This decision preserves both content-addressed resume and honest event time without
pretending the clock is part of the work's identity.

### 9.6 Migration from M6 storage version 1

Because M6 is not yet canonically activated, the preferred implementation is to land
the corrected schema before activation. If any v1 database must be retained:

1. copy each `runs` row into the immutable run table, using `started_at` as `created_at`;
2. create invocation `1` using the old run status and times;
3. copy every old terminal step row as attempt `1` linked to invocation `1`;
4. convert old `pending` rows to `interrupted` attempt `1`; they must not be treated as
   successful or silently discarded;
5. do not copy `skipped` rows as attempts; preserve them in a migration receipt if
   forensic retention is required, because they describe non-execution;
6. map every old proposal to invocation `1` and the attempt-`1` row for its ordinal;
   reject migration if that context cannot be constructed rather than inventing a
   different execution;
7. run the migration in one SQLite transaction and leave the original database
   untouched if validation fails; and
8. reject a database written by a newer schema version, preserving the current
   fail-closed `SQ004` posture.

### 9.7 Sprint acceptance

Sprint is ready for Shore only when conformance proves all of the following:

1. blocked attempt 1 followed by passed attempt 2 leaves both rows queryable and the
   first row byte-identical;
2. failed attempt 1 followed by passed attempt 2 has the same property;
3. a passed earlier ordinal is spawned and judged exactly once across any number of
   resumes;
4. a skipped tail has no stored attempts and can execute on resume;
5. an abandoned pending row becomes interrupted before the retry is inserted;
6. manifest draft mutation causes zero spawner calls;
7. changing only a valid later `frozenAt` resumes the same run and preserves the first
   stored manifest;
8. an invalid timestamp is SP003 and causes zero spawner calls;
9. a retry cannot mutate a prior invocation, attempt, chain, manifest, artifact, or
   proposal; and
10. the clean-checkout M6 demo exercises a real blocked-to-passed resume rather than
    only an interruption fixture.

## 10. Renown identity-transition contract

### 10.1 Problem being solved

Renown currently has a strong reader: it can parse identity cards, verify contiguous
definition versions, recognize clarification/narrowing/widening, enforce split/merge
freezes, and compute a lock. It does not yet expose a public transaction that safely
*creates* those states.

The Shore draft therefore demonstrates corrections by editing `.rn` strings and a
registry file itself. That would make Shore a second Renown implementation. A future
product could then encode a split differently, omit a drift judgment, or update a card
without its lock. The files might parse individually while the identity history lies.

The permanent rule is: **Shore proposes a meaning change; Renown plans and validates
the exact identity transition; an injected persistence seam commits Renown's bytes
through Writ.**

### 10.2 Supporting Renown Index surface

Because `@soverain/renown-index` owns `renown/registry@2`, its human-authored contract
MUST add pure, byte-deterministic registry construction rather than letting
`@soverain/renown-identity` or Shore stringify that format independently:

```ts
export type RegistryDeclarationInput =
  | { readonly kind: "entity"; readonly handle: RagName;
      readonly card: string; readonly entityKind: string | null }
  | { readonly kind: "proposition"; readonly handle: RagName;
      readonly card: string };

export function upsertRegistryDeclaration(
  layer: RegistryLayer,
  declaration: RegistryDeclarationInput,
): RegistryLayer;

export function encodeRegistryFile(
  layer: RegistryLayer,
  options: { readonly schemaVersion: "renown/registry@2" },
): string;
```

Requirements:

1. `upsertRegistryDeclaration` is pure, validates the handle and relative card path,
   preserves unrelated declarations, and sorts every map by canonical name.
2. Repeating the identical upsert is byte-idempotent after encoding.
3. Reusing a handle with a different kind or card path fails; it never silently moves
   the identity.
4. `encodeRegistryFile` emits one canonical UTF-8 representation with LF termination.
5. `parseRegistryFile(encodeRegistryFile(layer))` round-trips to an equivalent layer.
6. Existing registry versions and merge behavior remain compatible.

### 10.3 Required Renown transition vocabulary

The R2 amendment MUST expose a transition request union with these semantic kinds:

```ts
type IdentityTransitionKind =
  | "initialize"
  | "clarify"
  | "narrow"
  | "widen"
  | "rename"
  | "split"
  | "merge"
  | "contradict";
```

`initialize` creates the first version and is not an `EditKind`. `clarify`, `narrow`,
`widen`, `split`, and `merge` retain their existing R2 meanings. `rename` and
`contradict` require explicit structural additions to R2; they MUST NOT be encoded as
clarification prose or an unparsed note.

R2's `EditKind` union expands by exactly `rename`; `contradict` is not an edit because
it does not end or replace a definition version. A handle is frozen exactly when it has
a valid `split-into`, `merged-into`, or `renamed-into` terminal judgment.

The protected grammar/vocabulary amendment MUST add:

- `renamed-into(<target>,effective(def-vN),…provenance)` on the old handle;
- `renamed-from(<source>,effective(def-v1),…provenance)` on the new handle; and
- `contradicts[p](def-vN,<counterpart>,…provenance)` as a non-superseding judgment,
  where `p` is a canonical probability, `def-vN` is the affected local definition,
  and `counterpart` is a declared evidence/entity/proposition handle.

It MUST also declare `contradiction-likelihood` as a unit-encoded probability dimension
with closed domain `[0,1]`, and declare `contradicts` on that dimension with a required
scalar modifier. `renamed-into` and `renamed-from` are ungraded structural atoms;
rename uncertainty belongs on the required `renamed[p]` drift annotation.

A renamed handle is frozen for new unpinned uses under the same temporal rule R2 uses
for split/merge. A contradiction does **not** freeze, supersede, or change the active
definition. It records pressure against a specific version so a later human can decide
whether the right response is to retain, narrow, split, or retire the proposition.

### 10.4 Required request shapes

The human R2 amendment MUST ratify this closed discriminated union:

```ts
interface ActiveRef {
  readonly handle: RagName;
  readonly expectedVersion: number;
  readonly expectedCardSha256: Sha256Hex;
}

interface NewIdentity {
  readonly handle: RagName;
  readonly declarationKind: "entity" | "proposition";
  readonly entityKind: string | null;
  readonly text: string;
}

interface DriftInput {
  readonly kind: RagName;
  readonly likelihood: CanonicalDecimal;
  readonly judge: RagName;
  readonly basis: RagName | null;
}

type IdentityTransitionRequest =
  | { readonly kind: "initialize"; readonly target: NewIdentity }
  | { readonly kind: "clarify"; readonly source: ActiveRef;
      readonly text: string }
  | { readonly kind: "narrow" | "widen"; readonly source: ActiveRef;
      readonly text: string; readonly drift: DriftInput }
  | { readonly kind: "rename"; readonly source: ActiveRef;
      readonly target: NewIdentity; readonly drift: DriftInput }
  | { readonly kind: "split"; readonly source: ActiveRef;
      readonly targets: readonly [NewIdentity, NewIdentity, ...NewIdentity[]];
      readonly drift: DriftInput }
  | { readonly kind: "merge";
      readonly sources: readonly [ActiveRef, ActiveRef, ...ActiveRef[]];
      readonly target: NewIdentity; readonly drift: DriftInput }
  | { readonly kind: "contradict"; readonly source: ActiveRef;
      readonly counterpart: RagName; readonly likelihood: CanonicalDecimal;
      readonly judge: RagName; readonly basis: RagName | null };
```

All strings are non-empty after preserving their authored content; definition text
MUST NOT be `.trim()`-normalized for identity after acceptance. The UI may trim a draft
before presenting it for confirmation. Handles and provenance atoms validate through
their owning Renown parsers, not copied regular expressions.

For `rename`, `split`, and `merge`, every target handle MUST be new in the effective
environment. For `merge`, every source handle MUST be distinct. For `split`, every
target handle MUST be distinct. A target text may equal a source text; identity
structure, not string difference, determines the operation.

Rename and split targets preserve the source declaration kind. Merge requires all
sources to share one declaration kind and the target to use it. For a proposition,
`entityKind` is null. Shore invokes this surface only for propositions, except for the
derived evidence counterpart initialization described in section 13.6.

The transition kind fixes the drift kind: `narrow → scope-narrowed`,
`widen → scope-widened`, `rename → renamed`, `split → referent-split`, and
`merge → referent-merged`. A request carrying any other drift kind is invalid even if
that kind is declared. Every likelihood is in the owning `[0,1]` probability domain.

### 10.5 Planner and receipt surface

`@soverain/renown-identity` MUST publicly own a pure planner:

```ts
interface IdentityCorpusInput {
  readonly registryPath: string;
  readonly registrySource: string;
  readonly cardSources: Readonly<Record<string, string>>;
  readonly lockSource: string | null;
  readonly environment: RegistryEnvironment;
}

interface IdentityFileReplacement {
  readonly path: string;
  readonly beforeSha256: Sha256Hex | null; // null means file must not exist
  readonly afterSha256: Sha256Hex;
  readonly bytes: Uint8Array;
}

interface PropositionRef {
  readonly handle: RagName;
  readonly version: number;
  readonly definitionDigest: Sha256Hex;
  readonly cardSha256: Sha256Hex;
  readonly frozen: boolean;
}

interface IdentityTransitionReceipt {
  readonly schema: "renown/identity-transition@1";
  readonly transitionId: string;       // "identity-transition:" + digest
  readonly requestDigest: Sha256Hex;
  readonly environmentBefore: Sha256Hex;
  readonly environmentAfter: Sha256Hex;
  readonly sources: readonly PropositionRef[];
  readonly targets: readonly PropositionRef[];
  readonly replacements: readonly {
    path: string; beforeSha256: Sha256Hex | null; afterSha256: Sha256Hex;
  }[];
  readonly digest: Sha256Hex;
}

type IdentityTransitionOutcome =
  | { readonly ok: true; readonly replacements: readonly IdentityFileReplacement[];
      readonly receipt: IdentityTransitionReceipt }
  | { readonly ok: false; readonly findings: readonly CardFinding[] };

export function planIdentityTransition(
  corpus: IdentityCorpusInput,
  request: IdentityTransitionRequest,
): IdentityTransitionOutcome;
```

The request digest covers the canonical request. The receipt digest covers every
receipt field except `transitionId` and `digest`; `transitionId` is
`"identity-transition:" + digest`. Replacement bytes are not duplicated inside the
receipt, but each byte sequence is covered by `afterSha256` and the ordered replacement
list is covered by the receipt digest.

### 10.6 Planner invariants

1. The planner is pure: no filesystem, Git, clock, randomness, process, network, or
   environment reads.
2. It reparses all affected source cards and the lock through public Renown readers.
3. It checks `expectedVersion` is the unique active version and
   `expectedCardSha256` matches the exact supplied bytes.
4. It uses `upsertRegistryDeclaration` and `encodeRegistryFile`; it never emits a
   parallel registry encoder.
5. It uses one canonical card encoder owned by `renown-identity`. Shore never receives
   fragments to concatenate.
6. Definition prose round-trips byte-for-byte through the card encoder/parser. If a
   character cannot be represented under the ratified Renown host grammar, planning
   fails with a dedicated finding; no layer may trim, strip `^`, replace, or silently
   escape into different visible text.
7. It computes a complete post-transition environment, reparses every affected output
   card, runs identity lint, computes the complete lock, and includes the encoded lock
   replacement.
8. Any error-grade finding returns `ok:false` and no usable partial plan.
9. Replacements are repository-relative POSIX paths sorted lexicographically. Each path
   occurs exactly once.
10. Re-running an identical request against its already-applied post-state returns a
   dedicated idempotent result or the same receipt; it MUST NOT append another version.
11. Re-running against any other changed precondition fails stale, naming the path.

### 10.7 Transition semantics

#### Initialize

- declare the new handle in `renown/registry@2`;
- create its canonical card at the declared path;
- create exactly `def-v1(active)` with the supplied text;
- add/update the lock; and
- fail if the handle, card path, or declaration already exists differently.

#### Clarify

- turn `def-vN(active)` into
  `def-vN(superseded_by(def-vN+1),edit(clarify))`;
- append `def-vN+1(active)` with the new text;
- keep the new version in the same identity class; and
- require no drift annotation.

#### Narrow or widen

- append the immediate successor exactly as above with `edit(narrow)` or `edit(widen)`;
- require one valid declared drift subtree with canonical likelihood, judge, and
  optional basis;
- begin a new identity class at the new version; and
- reject an undeclared drift kind or out-of-domain likelihood.

#### Rename

- remove `active` from the old handle's current terminal version and add
  `edit(rename)` plus the required `renamed` drift without changing its text or adding a
  source version;
- add `renamed-into(target,effective(def-vN),…)` to the old card;
- initialize the new handle at `def-v1` with the target text;
- add `renamed-from(source,effective(def-v1),…)` to the new card;
- retain the old declaration and history permanently; and
- update registry and lock for both handles in one plan.

#### Split

- remove `active` from the source's current terminal `def-vN`, add `edit(split)` and
  valid drift to that same version, and do not append a source `def-vN+1`;
- leave the source frozen with no active version;
- add one `split-into` judgment naming at least two target handles and the effective
  source version;
- initialize every target at `def-v1(active)`; and
- update every card, declaration, and lock entry in one plan.

#### Merge

- terminalize each source's current version in place by removing `active` and adding
  `edit(merge)` plus valid drift; do not append a source version;
- add a `merged-into` judgment on every source naming the same target;
- initialize the one target at `def-v1(active)`; and
- update all affected cards, declaration, and lock entries in one plan.

#### Contradict

- require an existing affected version and a declared counterpart;
- append exactly one `contradicts[p](def-vN,counterpart,…)` judgment;
- leave active/superseded state, version count, and identity classes unchanged; and
- treat an identical judgment as idempotent while permitting a later, separately
  sourced judgment with a different likelihood or provenance.

### 10.8 Persistence seam

Renown MUST NOT gain a dependency on Writ. It MUST expose this injected
single-operation sink:

```ts
interface IdentityTransitionSink {
  compareAndCommit(input: {
    readonly replacements: readonly IdentityFileReplacement[];
    readonly message: string;
    readonly meta: Readonly<Record<string, string>>;
  }): { readonly ok: true; readonly commitId: string }
     | { readonly ok: false; readonly message: string };
}

export function applyIdentityTransition(
  plan: Extract<IdentityTransitionOutcome, { ok: true }>,
  sink: IdentityTransitionSink,
): IdentityApplyOutcome;
```

The Shore adapter MUST:

1. operate only in Shore's dedicated derived corpus;
2. require a clean Writ library and empty index;
3. compare every current file digest to every `beforeSha256` before writing;
4. write each replacement via a same-directory temporary file and atomic rename;
5. call Writ's exact-path commit over exactly the replacement paths;
6. persist the Renown receipt alongside the Shore acceptance record; and
7. fail closed and mark the derived corpus as needing repair if an OS or Git failure
   leaves post-state bytes without a commit. It MUST NOT falsely claim rollback.

This adapter may coordinate formats; it MUST contain no `.rn` tag spelling, registry
JSON shape, version-number arithmetic, drift vocabulary, or lock encoding.

### 10.9 Who may change the canonical proposition

1. A self resolution and a trusted-reader resolution both record observations about a
   sealed claim.
2. A corrected wording inside either resolution is initially a **proposal**, not a
   Renown transition.
3. Only a distinct, explicit subject action may accept a correction into the subject's
   derived Renown corpus.
4. Accepting a trusted reader's proposal requires the same subject action as accepting
   any other proposal; “trusted” is not “authoritative.”
5. The acceptance action generates a Renown request, presents the exact transition
   summary, applies it, and appends a Shore correction-acceptance event. It never edits
   the originating resolution.
6. No verdict, note, calibration result, evidence relation, or model output may invoke
   Renown automatically.

### 10.10 Renown acceptance

The Renown boundary is complete only when:

1. each of the eight transition kinds has byte fixtures and round-trip tests;
2. property tests preserve contiguous versions, one active version on unfrozen handles,
   and zero on frozen handles;
3. stale expected version, card digest, registry digest, or lock digest produces no
   replacement commit;
4. split and merge validate minimum cardinality and distinct handles;
5. rename preserves the old handle and freezes new unpinned uses;
6. contradiction changes no definition version or identity class;
7. every successful plan reparses and lints with zero errors;
8. registry and lock encodings are idempotent;
9. a source sweep proves `products/shore` contains no Renown syntax encoder; and
10. the public export conformance sets are updated by the human contract rather than
    weakened or bypassed.

## 11. Shore protocol and canonicalization contract

### 11.1 Record classes

Shore needs six user-facing public records, five supporting protocol events, and a
small set of private local artifacts. Calling all of these “the six schemas” hides
important append-only behavior, so the human contract MUST classify them explicitly.

| Class | Schemas | Portability promise |
|---|---|---|
| Public user records | `shore/corpus-grant@1`, `shore/evidence@1`, `shore/reading@1`, `shore/resolution@1`, `shore/review-pack@1`, `shore/calibration@1` | Ratified runtime validation and generated JSON Schema |
| Supporting protocol events | `shore/grant-revocation@1`, `shore/correction-acceptance@1`, `shore/prediction-outcome@1`, `shore/resolution-bundle@1`, `renown/identity-transition@1` receipt | Ratified runtime validation; JSON Schema generated where imported/exported |
| Private local artifacts | `shore/model-packet@1`, `shore/judge-output@1`, `shore/draft@1`, migration receipts and indexes | Versioned and validated, but not promised as public package API |

Public does not mean remotely uploaded. It means the bytes have a stable documented
meaning and may be safely exchanged where the privacy rules permit.

### 11.2 Single source of truth

1. Every Shore declaration MUST be authored once in ArkType.
2. TypeScript types MUST be inferred from those declarations.
3. Runtime validation MUST invoke those declarations at every disk, HTTP, import,
   judge, and legacy boundary.
4. JSON Schema MUST be generated from the same declarations with
   `toJsonSchema()`. A handwritten parallel schema is forbidden.
5. ArkType constraints MUST therefore be JSON-Schema-projectable. Use native
   `.matching`, `.atLeastLength`, `.atLeast`, `.atMost`, and integer types rather than
   opaque `.narrow()` predicates for public shape constraints.
6. Cross-field invariants that JSON Schema cannot express MAY run in a named semantic
   verifier after shape validation. The generated schema description MUST say that
   digest and source-join verification still requires Shore's verifier.
7. Unknown object fields MUST be rejected at every schema level.

### 11.3 Scalar types

The protected Shore contract MUST define and reuse these exact scalar meanings:

| Type | Meaning |
|---|---|
| `NonEmpty` | Unicode string with at least one code point; no implicit trim or Unicode normalization |
| `Sha256Hex` | exactly 64 lowercase ASCII hexadecimal characters |
| `GitObjectId` | exactly 40 or 64 lowercase ASCII hexadecimal characters |
| `IsoUtcSecond` | real calendar instant spelled `YYYY-MM-DDTHH:mm:ssZ`; no offset, fractional second, leap second, or impossible date |
| `IsoDate` | real calendar date spelled `YYYY-MM-DD` |
| `RelativePath` | non-empty POSIX repository-relative path; no absolute form, backslash, NUL, empty, `.` or `..` segment |
| `AbsolutePath` | normalized absolute platform path used only in local records; never in a default portable artifact |
| `NonNegativeInteger` | finite integer ≥ 0 and not negative zero |
| `PositiveInteger` | finite integer ≥ 1 and not negative zero |
| `Unit` | finite number from 0 through 1 inclusive and not negative zero |
| `Bet` | finite number from 0.05 through 0.95 inclusive and not negative zero |
| `CanonicalDecimal` | the existing owning SOVERAIN/Renown decimal type; Shore MUST NOT redefine it |

All IDs below have a literal namespace prefix followed by a `Sha256Hex`. Prefixes are
part of validation and prevent a digest from being mistaken for a different kind of
object.

### 11.4 Canonical JSON

Shore's canonical JSON algorithm is:

1. Accept only `null`, booleans, strings, finite non-negative-zero JSON numbers, arrays,
   and plain objects with prototype `Object.prototype` or `null`.
2. Reject `undefined`, holes in arrays, functions, symbols, bigint, typed arrays,
   dates, maps, sets, class instances, `NaN`, infinities, negative zero, and lone UTF-16
   surrogates.
3. Encode primitive values with ECMAScript `JSON.stringify`.
4. Preserve array order exactly.
5. Sort object keys in ascending ECMAScript relational string order, recursively.
6. Emit no insignificant whitespace and no trailing newline.
7. Hash the UTF-8 bytes of that exact string with SHA-256.
8. Stored JSON files add exactly one LF after the canonical object; that LF is not part
   of any record digest unless a file-byte digest explicitly says otherwise.

Every language implementation MUST pass the same golden vectors, including astral
Unicode, combining marks, escape characters, nested key order, number boundaries, and
rejection cases.

### 11.5 Identity recipe

Unless a record section states otherwise:

```text
body        = every record field except its namespaced ID and final digest/seal
digest      = sha256(utf8(canonicalJson(body)))
record ID   = "<kind>:" + digest
```

The `schema` discriminator is part of `body`. A verifier MUST validate shape, derive
the body from an exact allowlist of fields, recompute the digest and ID, and then check
all semantic joins. Destructuring “everything except digest” is insufficient at a
hostile boundary unless unknown fields have already been rejected.

### 11.6 Set-like arrays

Arrays described as sets MUST be canonicalized before hashing: duplicates rejected,
then values sorted by their documented total order. Ordered arrays—statement display,
history, attempts, source/target meaning—MUST preserve order and MUST NOT be silently
sorted. Each record definition below labels its arrays.

## 12. Exact Shore records

### 12.1 `shore/corpus-grant@1`

#### Human meaning

A corpus grant is a dated act of authorization: “for this reading, Shore may regard
these exact committed desk snapshots as the entire visible universe, under this egress
and enforcement policy.” It is not a live folder permission and does not follow a desk
as it changes.

#### Required shape

```ts
interface CorpusGrant {
  readonly schema: "shore/corpus-grant@1";
  readonly grantId: `grant:${Sha256Hex}`;
  readonly name: NonEmpty;
  readonly desks: readonly DeskGrant[];       // set-like, order below
  readonly enforcement: "advisory" | "native";
  readonly modelEgress:
    | { readonly mode: "none"; readonly provider: null; readonly model: null }
    | { readonly mode: "review-required";
        readonly provider: NonEmpty; readonly model: NonEmpty };
  readonly createdAt: IsoUtcSecond;
}

interface DeskGrant {
  readonly root: AbsolutePath;
  readonly desk: NonEmpty;
  readonly definitionCanonical: NonEmpty;
  readonly definitionDigest: Sha256Hex;
  readonly commit: GitObjectId;
  readonly treeRef: GitObjectId;
  readonly snapshotDigest: Sha256Hex;
  readonly members: NonNegativeInteger;
}
```

#### Identity and invariants

1. `grantId` hashes the complete body, including `createdAt`. Two separate grants of
   identical snapshots are distinct authorization events.
2. `desks` is non-empty, contains no duplicate `(root, desk)` pair, and is sorted by
   normalized root then desk.
3. `definitionCanonical` is canonical JSON of the exact Writ desk-store entry
   `{name,rule,guidance}` used at grant time. On use it is parsed, passed through Writ's
   public `desk` validator, and required to reproduce `definitionDigest`. This preserves
   the actual rule, not merely its fingerprint, if the live desk store later changes.
4. `commit` is the exact committed revision selected by the user; `treeRef` is the
   resolved tree object returned by Writ. Each desk is re-snapshotted at `commit` using
   the preserved definition; its returned tree, definition/snapshot digests, and member
   count must match before the grant can be used.
5. Every selected source library must be clean at grant creation. Later working-tree
   changes do not alter the frozen grant.
6. `native` is accepted only when a verified M12 Linux broker receipt is supplied to
   the creation operation. Schema shape alone never proves enforcement.
7. The grant contains no `revokedAt`. Revocation is a separate event.
8. A default portable reading contains only `grantId` and/or the digest of this record,
   never `root`.

### 12.2 `shore/grant-revocation@1`

```ts
interface GrantRevocation {
  readonly schema: "shore/grant-revocation@1";
  readonly revocationId: `grant-revocation:${Sha256Hex}`;
  readonly grantId: `grant:${Sha256Hex}`;
  readonly revokedAt: IsoUtcSecond;
  readonly reason: string;
}
```

1. The ID hashes the full body.
2. The referenced grant must exist.
3. At most one effective revocation exists per grant. Replaying the same bytes is
   idempotent; a different second event is retained as an audit anomaly and does not
   move the effective revocation time.
4. Effective revocation time is the earliest valid event.
5. A revoked grant cannot materialize a new packet, search source text, start a judge,
   or compile a new reading.
6. Existing sealed readings and resolutions remain renderable. The UI states plainly
   that revocation stops future use and does not erase Writ history or packets already
   transmitted to an external provider.

### 12.3 `shore/evidence@1`

#### Human meaning

Evidence says: “these exact UTF-8 bytes, in this exact committed file, bear this stated
relationship to a domain.” It is not the claim itself. The quote is resolved locally
from Writ and is not embedded in the record.

#### Required shape

```ts
interface Evidence {
  readonly schema: "shore/evidence@1";
  readonly evidenceId: `evidence:${Sha256Hex}`;
  readonly grantId: `grant:${Sha256Hex}`;
  readonly source: {
    readonly root: AbsolutePath;
    readonly commit: GitObjectId;
    readonly blobSha: GitObjectId;
    readonly path: RelativePath;
    readonly startByte: NonNegativeInteger;
    readonly endByte: PositiveInteger;
    readonly quoteDigest: Sha256Hex;
    readonly eventDate: IsoDate | null;
  };
  readonly sourceCategory: NonEmpty;
  readonly domain: NonEmpty;
  readonly relation: "supports" | "contradicts" | "limits";
  readonly summary: NonEmpty;
}
```

#### Identity and join invariants

1. `evidenceId` hashes the complete body. There is no extraction timestamp: evidence
   denotes reusable content and interpretation, not the event of running an extractor.
2. `startByte < endByte` and both are UTF-8 code-point boundaries in the blob.
3. The granted desk snapshot at `source.root`/`source.commit` contains exactly
   `source.path → source.blobSha`. Merely finding the blob elsewhere is insufficient.
4. `quoteDigest` equals SHA-256 of the exact half-open byte slice
   `[startByte,endByte)`.
5. `eventDate`, when present, is a date observed in or deterministically associated
   with the source; it is not file mtime, commit time, or extraction time.
6. `summary` is a deterministic local description. Because it affects human meaning,
   it is covered by identity.
7. A reading compiler must validate every evidence join before publication.
8. Changing the source blob does not mutate evidence; it makes the old join unavailable
   unless the pinned blob remains in Writ history.
9. Evidence records are sorted for snapshots by `evidenceId`. Duplicate IDs with
   different bytes are an immutable-identity error.

### 12.4 Coverage

Every reading contains:

```ts
interface Coverage {
  readonly visibleDesks: readonly string[];
  readonly visiblePeriods: readonly string[];
  readonly visibleMedia: readonly string[];
  readonly visibleDomains: readonly string[];
  readonly absent: readonly string[];
  readonly excluded: readonly string[];
  readonly band: "thin" | "partial" | "broad";
}
```

All six arrays are set-like, unique, and sorted. `excluded` MUST always state that all
desks and writings outside the grant were excluded. `band` is scorer-versioned derived
data, not an intuitive adjective chosen by the judge. A claim cannot generalize beyond
its declared domain when coverage for that domain is absent or thin without displaying
the limitation.

For `shore-support@1`, derive coverage exactly as follows: visible desks are selected
desk names; visible periods are unique `YYYY-MM` prefixes of evidence event dates;
visible media are source categories; visible domains are evidence domains. Source count
is the number of unique `(root,blobSha)` pairs. `broad` requires source count ≥ 8 and at
least three visible periods; `partial` requires source count ≥ 3; otherwise `thin`.
`absent` adds “No explicit event dates were visible.” when periods are empty and “Only
one source medium was visible.” when media count ≤ 1. Callers may add true excluded
facts, which are de-duplicated and sorted with the mandatory outside-grant statement.

### 12.5 `shore/reading@1`

#### Human meaning

A reading is the central sealed assertion: “under one frozen authorization, evidence
set, scorer, judge output, and execution manifest, Shore made these exact claims and
these exact bets at this time.” It is immutable even when everyone later agrees it was
wrong.

#### Proposition and statement shapes

```ts
interface PropositionVersionRef {
  readonly handle: RagName;
  readonly version: PositiveInteger;
  readonly text: NonEmpty;
  readonly definitionDigest: Sha256Hex;
  readonly predecessorDigest: Sha256Hex | null;
  readonly editKind: "initial" | "clarify" | "narrow" | "widen";
}

interface CompetingHypothesis {
  readonly text: NonEmpty;
  readonly evidenceIds: readonly `evidence:${Sha256Hex}`[]; // set-like
  readonly prediction: NonEmpty;
  readonly predictionDigest: Sha256Hex;
}

interface ShoreStatement {
  readonly statementId: `S${string}`;
  readonly statementDigest: Sha256Hex;
  readonly proposition: PropositionVersionRef;
  readonly evidenceIds: readonly `evidence:${Sha256Hex}`[]; // non-empty set
  readonly supportStrength: Unit;
  readonly bet: Bet;
  readonly band: "strong" | "firm" | "provisional" | "speculative";
  readonly domain: NonEmpty;
  readonly rationale: NonEmpty;
  readonly anchor: boolean;
  readonly calibrationEligible: boolean;
  readonly competing: CompetingHypothesis | null;
}
```

`definitionDigest` hashes the canonical proposition reference body
`{handle,version,text,predecessorDigest,editKind}`. It MUST match the referenced Renown
card version. `statementDigest` hashes every statement field except itself.

A competing prediction's digest hashes `{text,evidenceIds,prediction}`. It is stable
before the reading seal so a later outcome can address it without editing the reading.

Candidate statements are canonicalized by proposition text ascending, then definition
digest ascending. They receive reading-local IDs `S01`, `S02`, … with a minimum of two
decimal digits and no leading-width truncation after 99. IDs and statement digests are
unique. Two candidates resolving to the same proposition version are rejected rather
than displayed twice.

#### Judge manifest

```ts
type ShoreJudgeManifest =
  | {
      readonly kind: "none";
      readonly provider: null;
      readonly model: null;
      readonly promptVersion: NonEmpty;
      readonly promptDigest: Sha256Hex;
      readonly outputDigest: Sha256Hex;
      readonly packetDigest: null;
      readonly approvedAt: null;
      readonly decoding: { readonly temperature: "0"; readonly seed: null };
    }
  | {
      readonly kind: "recorded";
      readonly provider: NonEmpty;
      readonly model: NonEmpty;
      readonly promptVersion: NonEmpty;
      readonly promptDigest: Sha256Hex;
      readonly outputDigest: Sha256Hex;
      readonly packetDigest: Sha256Hex | null;
      readonly approvedAt: IsoUtcSecond | null;
      readonly decoding: {
        readonly temperature: string;
        readonly seed: string | null;
      };
    }
  | {
      readonly kind: "command";
      readonly provider: NonEmpty;
      readonly model: NonEmpty;
      readonly promptVersion: NonEmpty;
      readonly promptDigest: Sha256Hex;
      readonly outputDigest: Sha256Hex;
      readonly packetDigest: Sha256Hex;
      readonly approvedAt: IsoUtcSecond;
      readonly decoding: {
        readonly temperature: string;
        readonly seed: string | null;
      };
    };
```

`command` means the approved packet left the deterministic Shore process through an
injected command adapter; it does not by itself prove that the provider was remote.
`approvedAt` records the subject's approval of the exact `packetDigest`. A grant with
egress `none` can produce only `none` or a local `recorded` result whose
`packetDigest/approvedAt` are null.

#### Complete reading shape

```ts
interface Reading {
  readonly schema: "shore/reading@1";
  readonly readingId: `reading:${Sha256Hex}`;
  readonly subject: NonEmpty;
  readonly corpusGrantId: `grant:${Sha256Hex}`;
  readonly corpusGrantDigest: Sha256Hex;
  readonly evidenceIds: readonly `evidence:${Sha256Hex}`[]; // complete set, sorted
  readonly evidenceSnapshotDigest: Sha256Hex;
  readonly scorerVersion: NonEmpty;
  readonly scorerDigest: Sha256Hex;
  readonly judge: ShoreJudgeManifest;
  readonly coverage: Coverage;
  readonly statements: readonly ShoreStatement[];          // ordered by statementId
  readonly presentation: {
    readonly seed: Sha256Hex;
    readonly anchorOrder: readonly Sha256Hex[];
    readonly remainderOrder: readonly Sha256Hex[];
  };
  readonly sprintManifestDigest: Sha256Hex;
  readonly generatedAt: IsoUtcSecond;
  readonly lineage: { readonly priorReadingSeal: Sha256Hex | null };
  readonly seal: Sha256Hex;
}
```

`corpusGrantDigest` is SHA-256 of canonical JSON of the complete validated grant record
(including `grantId`); it is deliberately distinct from the suffix of `grantId`, which
hashes the grant body without its ID.

#### Evidence snapshot and claim eligibility

1. `evidenceIds` is the complete set made visible to the compiler, not merely the spans
   the judge chose to cite.
2. `evidenceSnapshotDigest` is SHA-256 of canonical JSON of the full verified evidence
   records sorted by `evidenceId`.
3. Every statement has at least one cited `supports` record in its own domain.
4. Every visible `contradicts` or `limits` record in that domain is automatically added
   to the statement's cited set before scoring. A judge cannot omit inconvenient
   evidence by leaving out its ID.
5. Every cited and competing evidence ID belongs to the complete snapshot and the same
   grant.
6. A candidate citing an unknown, revoked, unjoined, other-grant, or other-domain-only
   support ID fails publication.
7. A model returns only structured candidate text, domain, rationale, cited evidence
   IDs, and optional competing hypothesis/prediction. It cannot return a final score,
   bet, band, anchor flag, proposition handle, seal, or publication decision.

Proposition binding is deterministic and reviewable. An exact-text match to one active
derived proposition reuses that version. The subject may explicitly bind a candidate to
an existing active handle after preview. Otherwise a new handle is `p_shore_` plus all
64 SHA-256 nibbles of the exact UTF-8 proposition text mapped `0..f → a..p`. This is a
one-to-one grammar-safe encoding of the full digest, not a truncated hash. An ambiguous
match or an attempt to place different text under an existing handle without a ratified
Renown transition fails publication.

#### Scorer `shore-support@1`

For a statement's complete domain evidence set, define:

```text
supports       = relation == supports
contradicts    = relation == contradicts
limits         = relation == limits

breadth        = clamp(unique(source.root, source.blobSha) among supports / 4, 0, 1)
count          = clamp(log2(number_of_supports + 1) / 3, 0, 1)
persistence    = clamp(month_span(first_event_date,last_event_date) / 12, 0, 1)
recency        = 0.25 when no support has an event date;
                 otherwise clamp(1 - days(generatedAt,last_event_date) / 730, 0, 1)
coverage       = 1.0 broad; 0.6 partial; 0.25 thin
contradiction  = contradict_count / max(1, support_count + contradict_count)
limitation     = limit_count / max(1, support_count + contradict_count + limit_count)

raw = 0.30*breadth + 0.25*count + 0.15*persistence + 0.10*recency
    + 0.20*coverage - 0.35*contradiction - 0.15*limitation

supportStrength = round6(clamp(raw, 0, 1))
bet             = round6(clamp(0.10 + 0.80*supportStrength, 0.05, 0.95))
```

`month_span` uses `30.4375` UTC days per month. `days` uses 86,400,000 milliseconds and
the latest dated support; a future date clamps to maximum recency. `round6` rounds to
six decimal places as ECMAScript `Number(x.toFixed(6))`, pinned by golden vectors. No
current clock is read: `generatedAt` is the only as-of value. Fewer than two dated
supports yields persistence `0`.

Bands are derived only from support strength:

- `strong` when `supportStrength ≥ 0.82`;
- `firm` when `0.68 ≤ supportStrength < 0.82`;
- `provisional` when `0.42 ≤ supportStrength < 0.68`;
- `speculative` otherwise.

The UI MUST explain that a band describes evidence support, not personal certainty or
truth. The draft label `settled` is retired because it implies finality; the accepted
label is `strong`. Changing the labels after ratification requires a new scorer/schema
version.

`scorerDigest` hashes a canonical formula manifest containing every constant,
threshold, rounding rule, and the version string. Changing any one requires a new
version and digest.

The exact manifest is:

```json
{
  "schema": "shore/scorer@1",
  "version": "shore-support@1",
  "precision": 6,
  "breadthSources": 4,
  "countLogBase": 2,
  "countDivisor": 3,
  "persistenceMonths": 12,
  "monthDays": 30.4375,
  "recencyDays": 730,
  "dayMilliseconds": 86400000,
  "undatedRecency": 0.25,
  "coverage": { "broad": 1, "partial": 0.6, "thin": 0.25 },
  "weights": {
    "breadth": 0.3,
    "count": 0.25,
    "persistence": 0.15,
    "recency": 0.1,
    "coverage": 0.2,
    "contradiction": -0.35,
    "limitation": -0.15
  },
  "bet": { "intercept": 0.1, "slope": 0.8, "min": 0.05, "max": 0.95 },
  "bands": { "strong": 0.82, "firm": 0.68, "provisional": 0.42 }
}
```

The displayed formatting above is illustrative; the digest uses section 11.4's
whitespace-free canonical JSON bytes.

New canonical readings use `shore-support@1` and set `calibrationEligible: true` on
every statement. A legacy importer may use a named legacy scorer and MUST set the flag
false because the prototype's displayed “confidence” was not established as a
probabilistic forecast.

#### Anchors and presentation

1. Exactly three statements are anchors when at least three exist; otherwise all are.
2. Anchors are selected by support descending, then proposition text ascending, then
   statement digest ascending.
3. `anchorOrder` uses that same total order.
4. Before presentation exists, compute `presentation.seed` as SHA-256 of
   `"shore-presentation@1\0" + canonicalJson(prePresentationBody)` where
   `prePresentationBody` is the complete reading body except IDs, seal, presentation,
   and Sprint manifest digest.
5. Each non-anchor's shuffle key is
   `sha256(seed + ":" + statementDigest)`; `remainderOrder` sorts by that key then
   statement digest.
6. The stored orders must contain each statement digest exactly once in the correct
   anchor/remainder partition. A renderer does not reshuffle on reload.
7. Bets remain hidden in the primary reading until the user requests confidence.

#### Non-circular Sprint and reading identity

The compiler MUST use this order:

1. validate grant, evidence, coverage, judge output, statements, scorer, anchors, and
   pre-presentation body;
2. derive the presentation seed and exact order;
3. compute an internal `readingDraftDigest` over all material available so far;
4. build/freeze the Sprint manifest using
   `label = "shore-reading-draft:" + readingDraftDigest`, never the final reading ID;
5. place `sprintManifestDigest` into the reading body;
6. define `sealBody` as every reading field except `readingId` and `seal`, including
   `schema` and `generatedAt`;
7. set `seal = sha256(canonicalJson(sealBody))`;
8. set `readingId = "reading:" + seal`;
9. validate the complete record; and
10. run the frozen Sprint verification before committing publication.

This removes the current collision and avoids a manifest/reading circular dependency.
Two records with the same claims but a different time, judge, prompt, model output,
packet, scorer, evidence set, presentation, lineage, or Sprint manifest have different
seals and reading IDs.

#### Reading verification

`verifyReading` MUST check, in order:

1. closed-schema runtime shape;
2. scalar canonicality and array order/set rules;
3. corpus grant digest and effective non-revocation at generation time;
4. complete evidence snapshot digest and every source join;
5. proposition references against Renown versions;
6. every statement digest, evidence rule, score, bet, band, and anchor;
7. judge manifest against the stored approved packet and recorded output where local
   artifacts are available;
8. presentation derivation and complete partition;
9. Sprint manifest digest and successful run report; and
10. final seal and `readingId`.

A portable verifier without the private source corpus reports `integrity verified,
source joins unavailable`; it MUST NOT report full reproduction.

The public verifier therefore returns an outcome, not a misleading boolean:

```ts
type ReadingVerification =
  | { readonly ok: true;
      readonly level: "integrity" | "source-reproduced";
      readonly checks: readonly string[];
      readonly unavailable: readonly string[] }
  | { readonly ok: false; readonly issues: readonly ShoreIssue[] };

function verifyReading(
  reading: unknown,
  context?: ReadingReproductionContext,
): ReadingVerification;
```

Without context it validates closed shape, internal/namespaced digests, statement and
prediction digests, presentation partition, seal, and reading ID. Score/evidence/grant,
Renown, judge-artifact, and Sprint reproduction are listed as unavailable. With complete
context every item in the ten-step list is required for `source-reproduced`.

### 12.6 `shore/resolution@1`

#### Human meaning

A resolution records what one named resolver said about one immutable claim at one
actual time. It is not a verdict from the system and does not erase prior responses.

#### Correction proposal shapes

```ts
interface CorrectionSource {
  readonly handle: RagName;
  readonly version: PositiveInteger;
  readonly definitionDigest: Sha256Hex;
}

type CorrectionProposal =
  | { readonly kind: "clarify" | "narrow" | "widen";
      readonly source: CorrectionSource; readonly text: NonEmpty;
      readonly correctionDigest: Sha256Hex }
  | { readonly kind: "rename"; readonly source: CorrectionSource;
      readonly target: { readonly handle: RagName; readonly text: NonEmpty };
      readonly correctionDigest: Sha256Hex }
  | { readonly kind: "split"; readonly source: CorrectionSource;
      readonly targets: readonly [
        { readonly handle: RagName; readonly text: NonEmpty },
        { readonly handle: RagName; readonly text: NonEmpty },
        ...{ readonly handle: RagName; readonly text: NonEmpty }[]
      ]; readonly correctionDigest: Sha256Hex }
  | { readonly kind: "merge";
      readonly sources: readonly [CorrectionSource, CorrectionSource,
        ...CorrectionSource[]];
      readonly target: { readonly handle: RagName; readonly text: NonEmpty };
      readonly correctionDigest: Sha256Hex };
```

The correction digest hashes every correction field except itself. Target ordering is
authored and meaningful for split; merge sources are set-like and sort by handle then
version. Duplicate handles are invalid.

#### Complete resolution shape

```ts
interface Resolution {
  readonly schema: "shore/resolution@1";
  readonly resolutionId: `resolution:${Sha256Hex}`;
  readonly readingSeal: Sha256Hex;
  readonly statementDigest: Sha256Hex;
  readonly resolverId: NonEmpty;
  readonly resolverRole: "self" | "trusted-reader";
  readonly verdict: "true" | "false" | "partly" | "unclear";
  readonly correction: CorrectionProposal | null;
  readonly note: string;
  readonly resolvedAt: IsoUtcSecond;
  readonly evidenceChallenge: {
    readonly evidenceId: `evidence:${Sha256Hex}`;
    readonly reason: NonEmpty;
  } | null;
}
```

#### Resolution rules

1. The ID hashes the complete body, including resolver and actual response time.
2. `readingSeal` must verify and `statementDigest` must identify exactly one statement
   in that reading.
3. An evidence challenge may name only evidence cited by that statement or its sealed
   competing hypothesis.
4. `true` requires `correction: null`.
5. `unclear` requires `correction: null` and a non-empty note explaining what cannot be
   resolved.
6. `false` and `partly` require at least one of a correction, a non-empty note, or an
   evidence challenge. The UI SHOULD strongly invite a correction for `partly`.
7. Only `true` maps to outcome `1`; only `false` maps to outcome `0`; `partly` and
   `unclear` are unscored. No fractional surrogate is recorded.
8. A correction is always `proposed`. The resolution contains no `applied` flag and no
   invented successor proposition.
9. Repeating byte-identical input returns the same resolution. A later changed answer
   appends a new resolution.
10. The current answer view chooses the greatest `(resolvedAt,resolutionId)` for the
    tuple `(readingSeal,statementDigest,resolverId)`; history exposes all entries.
11. A correction never calls Renown during resolution persistence.

### 12.7 `shore/correction-acceptance@1`

This supporting event records the separate crossing from “someone proposed wording”
to “the subject adopted an identity transition.”

The acceptance command takes a closed input
`{resolutionId,subjectId,drift}`. `drift` is null for `clarify` and is a required
`DriftInput` for `narrow`, `widen`, `rename`, `split`, and `merge`. The subject sees and
confirms its kind, likelihood, judge, and basis; Shore does not infer these from the
verdict. Translation from the correction union plus this accepted drift into the Renown
request is exhaustive and has no default branch. Contradiction judgments use their own
explicit preview/action against a declared evidence counterpart and are never a side
effect of accepting wording.

```ts
interface CorrectionAcceptance {
  readonly schema: "shore/correction-acceptance@1";
  readonly acceptanceId: `correction-acceptance:${Sha256Hex}`;
  readonly resolutionId: `resolution:${Sha256Hex}`;
  readonly subjectId: NonEmpty;
  readonly acceptedAt: IsoUtcSecond;
  readonly transitionId: `identity-transition:${Sha256Hex}`;
  readonly transitionDigest: Sha256Hex;
  readonly resultingPropositions: readonly PropositionVersionRef[];
}
```

1. The ID hashes the complete body.
2. The resolution exists and has a correction.
3. `subjectId` must be the locally established subject actor for the reading. Resolver
   role alone is insufficient.
4. The Renown receipt, replacement digests, and resulting proposition references all
   verify. The acceptance record, receipt, and all Renown replacements MUST occur in one
   exact-path Writ commit; the commit is discovered from Writ history rather than
   embedded circularly in a file that helps determine that commit.
5. At most one acceptance exists per correction digest. An exact replay is idempotent;
   a different attempted transition is a conflict requiring a new resolution.
6. The app presents old meaning, proposed meaning, transition kind, affected handles,
   and whether handles freeze before the subject confirms.
7. `resultingPropositions` contains active target definitions only: the successor for a
   same-handle edit, the rename target, split targets in authored order, or the merge
   target. Frozen sources remain available through the Renown receipt.

### 12.8 Resolver drafts

Drafts are private local records, not resolutions.

```ts
interface ShoreDraft {
  readonly schema: "shore/draft@1";
  readonly draftId: `draft:${Sha256Hex}`;
  readonly readingSeal: Sha256Hex;
  readonly statementDigest: Sha256Hex;
  readonly resolverId: NonEmpty;
  readonly resolverRole: "self" | "trusted-reader";
  readonly verdict: Resolution["verdict"] | null;
  readonly correction: CorrectionProposal | null;
  readonly note: string;
  readonly evidenceChallenge: Resolution["evidenceChallenge"];
  readonly updatedAt: IsoUtcSecond;
}
```

Every edit appends a draft event; the current editor restores the latest event for the
full resolver key. State MUST survive restart, reshuffle, and reader switching. No key
may omit `resolverId`, and no browser `localStorage` may be the sole durable copy.

### 12.9 Optional signature envelope

Digest integrity and authorship are different claims. Review files therefore use:

```ts
interface Ed25519Signature {
  readonly algorithm: "ed25519";
  readonly keyId: `ed25519:${Sha256Hex}`;
  readonly publicKey: string; // canonical unpadded base64url of 32 raw bytes
  readonly signature: string; // canonical unpadded base64url of 64 raw bytes
}
```

`keyId` hashes the 32 decoded public-key bytes. A signature signs UTF-8 bytes:

```text
shore-signature@1\0<schema>\0<content-digest>
```

The signature is outside the content-digest body. Invalid base64url, length, key ID,
or signature fails verification. A valid signature proves control of that key, not the
person's civil identity. A local trust mapping may label a key, but that mapping is not
embedded as fact in the pack.

Unsigned artifacts remain legal and MUST be labeled `integrity verified; authorship
unverified`, never “signed” or “from Alice” merely because `resolverId` says Alice.

### 12.10 `shore/review-pack@1`

```ts
interface ReviewPack {
  readonly schema: "shore/review-pack@1";
  readonly packId: `review-pack:${Sha256Hex}`;
  readonly readingSeal: Sha256Hex;
  readonly subject: NonEmpty;
  readonly statements: readonly {
    readonly statementDigest: Sha256Hex;
    readonly statementId: NonEmpty;
    readonly proposition: PropositionVersionRef;
    readonly domain: NonEmpty;
  }[];
  readonly selectedEvidence: readonly {
    readonly evidenceId: `evidence:${Sha256Hex}`;
    readonly excerpt: NonEmpty;
    readonly quoteDigest: Sha256Hex;
    readonly eventDate: IsoDate | null;
    readonly sourceCategory: NonEmpty;
    readonly domain: NonEmpty;
    readonly relation: "supports" | "contradicts" | "limits";
  }[];
  readonly createdAt: IsoUtcSecond;
  readonly digest: Sha256Hex;
  readonly signature: Ed25519Signature | null;
}
```

`digest` hashes every field except `packId`, `digest`, and `signature`. The signature,
when present, signs that content digest. `packId` is
`"review-pack:" + sha256(canonicalJson({digest,signature}))`. Consequently, an unsigned
and signed envelope may carry the same content digest without colliding in immutable
storage, while each exact envelope has its own ID.

Rules:

1. Every statement is copied exactly from one verified reading. Default is all
   statements in presentation order.
2. `selectedEvidence` defaults to `[]`.
3. Each selected excerpt requires a separate affirmative selection by the subject,
   resolves from a cited evidence record, and must hash to `quoteDigest`.
4. Selected evidence contains no root, repository path, commit, blob ID, desk name, or
   unselected quotation.
5. Pack generation shows an exact pre-export privacy inventory: number of claims,
   number of excerpts, and the excerpt text.
6. The self-contained HTML reviewer embeds only this pack, verifier code, styles, and
   response UI. It embeds no hidden `REPORT`, source map, developer path, analytics,
   external font, script, image, or network request.
7. Content Security Policy blocks all network access in the review surface.

### 12.11 `shore/resolution-bundle@1`

```ts
interface ReviewResponse {
  readonly statementDigest: Sha256Hex;
  readonly verdict: "true" | "false" | "partly" | "unclear";
  readonly correction: CorrectionProposal | null;
  readonly note: string;
  readonly resolvedAt: IsoUtcSecond;
  readonly evidenceChallenge: {
    readonly evidenceId: `evidence:${Sha256Hex}`;
    readonly reason: NonEmpty;
  } | null;
}

interface ResolutionBundle {
  readonly schema: "shore/resolution-bundle@1";
  readonly bundleId: `resolution-bundle:${Sha256Hex}`;
  readonly packDigest: Sha256Hex;
  readonly readingSeal: Sha256Hex;
  readonly resolverId: NonEmpty;
  readonly resolverRole: "trusted-reader";
  readonly responses: readonly ReviewResponse[];
  readonly createdAt: IsoUtcSecond;
  readonly digest: Sha256Hex;
  readonly signature: Ed25519Signature | null;
}
```

`digest` is the unsigned content digest under the review-pack rule; `bundleId` is
`"resolution-bundle:" + sha256(canonicalJson({digest,signature}))`. Responses are
unique by statement digest and ordered in the pack's statement order.

Import MUST verify pack digest/signature status, bundle digest/signature status,
reading seal, statement membership, verdict cross-fields, evidence challenge scope,
and duplicate responses before persisting anything. It then deterministically creates
one trusted-reader resolution per response. Importing the same bundle twice adds zero
records. Any invalid response rejects the whole bundle, not only that response.

### 12.12 `shore/prediction-outcome@1`

```ts
interface PredictionOutcome {
  readonly schema: "shore/prediction-outcome@1";
  readonly outcomeId: `prediction-outcome:${Sha256Hex}`;
  readonly originalReadingSeal: Sha256Hex;
  readonly statementDigest: Sha256Hex;
  readonly predictionDigest: Sha256Hex;
  readonly evaluatedUnderReadingSeal: Sha256Hex;
  readonly newEvidenceIds: readonly `evidence:${Sha256Hex}`[]; // non-empty set
  readonly outcome: "matched" | "not-matched" | "mixed" | "insufficient";
  readonly method: "deterministic" | "self" | "trusted-reader";
  readonly resolverId: string | null;
  readonly rationale: NonEmpty;
  readonly resolvedAt: IsoUtcSecond;
}
```

1. The ID hashes the complete body.
2. The original reading contains the statement and prediction digest.
3. The evaluating reading is a descendant or later authorized reading containing all
   `newEvidenceIds`.
4. Every new evidence ID was absent from the original reading's complete evidence set.
   “New” means newly authorized/visible, not necessarily newly written.
5. `deterministic` requires `resolverId: null`; human methods require a non-empty ID.
6. `mixed` and `insufficient` are not coerced to a binary result.
7. The event never edits the prediction, original reading, claim, or proposition.

### 12.13 `shore/calibration@1`

```ts
interface CalibrationBin {
  readonly lo: Unit;
  readonly hi: Unit;
  readonly samples: NonNegativeInteger;
  readonly meanBet: Unit | null;
  readonly observedAgreement: Unit | null;
  readonly suppressed: boolean;
}

interface CalibrationSegment {
  readonly scorerVersion: NonEmpty;
  readonly scorerDigest: Sha256Hex;
  readonly domain: NonEmpty;
  readonly coverageBand: "thin" | "partial" | "broad";
  readonly resolverRole: "self" | "trusted-reader";
  readonly samples: NonNegativeInteger;
  readonly brier: Unit | null;
  readonly bins: readonly CalibrationBin[];
}

interface Calibration {
  readonly schema: "shore/calibration@1";
  readonly calibrationId: `calibration:${Sha256Hex}`;
  readonly generatedAt: IsoUtcSecond;
  readonly inputDigest: Sha256Hex;
  readonly minimumBinSamples: PositiveInteger;
  readonly segments: readonly CalibrationSegment[];
}
```

Calibration rules:

1. For each `(readingSeal,statementDigest,resolverId)`, use only the latest resolution
   at or before `generatedAt`.
2. Include only statements with `calibrationEligible: true`, then only verdict `true`
   as outcome `1` and `false` as outcome `0`.
3. Never include `partly`, `unclear`, unanswered, invalid, or unjoined resolutions.
4. Segment by the exact five-tuple
   `(scorerVersion,scorerDigest,domain,coverageBand,resolverRole)`. Never pool different
   scorer digests even if their display version strings match.
5. `inputDigest` hashes the sorted reading seals and exact resolution IDs actually used.
6. Use ten bins `[0,.1) … [.9,1]`. A bet on a boundary enters the bin whose lower bound
   equals it, except `1` enters the final bin.
7. For a sample, Brier contribution is `(bet-outcome)^2`. Segment Brier is the arithmetic
   mean rounded to six decimals.
8. A bin is suppressed when `samples < minimumBinSamples`; suppressed bins store
   `meanBet: null` and `observedAgreement: null`.
9. Segment `brier` is null until the segment itself has at least
   `minimumBinSamples` samples.
10. Segments use a deterministic lexical order over their five-tuple. Bins are ordered
    by `lo`.
11. `calibrationId` hashes every field except itself. `generatedAt` is included because
    this is a dated derived event; identical inputs at a later requested event are
    allowed to create a different event, while `inputDigest` reveals content equality.
12. User-facing copy says “agreement with this resolver,” never “truth,” “accuracy,” or
    “what Shore got right.”

## 13. Shore application contract

### 13.1 Package boundary

`products/shore` MUST be a private, executable-first Node 24 package with one narrow
protocol export.

1. `shore` is the only user-facing name. `Mita` appears only inside legacy source
   metadata and migration tests.
2. The built CLI runs under Node 24 without Bun-specific runtime globals.
3. Development and tests MAY use the repository's Bun toolchain.
4. The root package export contains only public record schemas, inferred record types,
   canonical record verifiers, and safe portable-pack helpers.
5. Server startup, filesystem storage, Git/Writ adapters, judge spawning, and legacy
   file IO are not imported as side effects from the root export.
6. `src/index.ts` MUST exist before the export map advertises it.
7. Consumers import only the root of `shore` and public `@soverain/*` package roots;
   there are no deep imports.

The exact value exports are:

```text
corpusGrantSchema, evidenceSchema, readingSchema, resolutionSchema,
reviewPackSchema, calibrationSchema, grantRevocationSchema,
correctionAcceptanceSchema, predictionOutcomeSchema, resolutionBundleSchema,
publicSchemas, supportingSchemas, validateShoreRecord, verifyReading,
verifyReviewPack, verifyResolutionBundle, verifyShoreSignature
```

The exact type exports are:

```text
CorpusGrant, Evidence, Reading, Resolution, ReviewPack, Calibration,
GrantRevocation, CorrectionAcceptance, PredictionOutcome, ResolutionBundle,
ShoreIssue, ShoreCode, ReadingVerification
```

Application services, canonicalization internals, server startup, storage, model
adapters, and filesystem helpers remain private. Exact-export conformance rejects every
other root name.

### 13.2 Generated JSON Schemas

The missing `products/shore/scripts/generate-schemas.ts` MUST be built.

It MUST generate these files:

```text
products/shore/schemas/corpus-grant.schema.json
products/shore/schemas/evidence.schema.json
products/shore/schemas/reading.schema.json
products/shore/schemas/resolution.schema.json
products/shore/schemas/review-pack.schema.json
products/shore/schemas/calibration.schema.json
products/shore/schemas/grant-revocation.schema.json
products/shore/schemas/correction-acceptance.schema.json
products/shore/schemas/prediction-outcome.schema.json
products/shore/schemas/resolution-bundle.schema.json
```

Each file MUST:

1. use JSON Schema Draft 2020-12;
2. have `$id = "urn:soverain:schema:" + schema name with both `/` and `@` replaced by
   `:`, for example `urn:soverain:schema:shore:reading:1`;
3. reject unevaluated/unknown properties;
4. preserve literal discriminators, patterns, numeric bounds, array minimums, and
   discriminated unions produced by ArkType;
5. use deterministic key ordering, two-space indentation, LF, and one trailing LF;
6. contain no absolute source path or generation timestamp; and
7. be byte-identical across clean machines.

The script supports normal write mode and `--check`. Check mode generates in memory,
compares every expected file, reports missing/extra/different files, writes nothing,
and exits non-zero on drift. CI runs `--check`. A round-trip suite validates one minimum
and one maximal valid record plus hostile invalid records through both ArkType and an
independent Draft 2020-12 validator and requires agreement on shape validity.

### 13.3 Local process and HTTP boundary

1. The application binds only to `127.0.0.1` by default. An attempt to bind a wildcard,
   non-loopback IP, hostname resolving outside loopback, or Unix socket outside the
   configured local runtime root fails before listening.
2. The server has no account, hosted backend, telemetry, updater, analytics, or remote
   asset dependency.
3. Startup acquires an exclusive owner-only lock for the resolved Shore data root. A
   second live server refuses to start. Stale-lock recovery is explicit, verifies the
   recorded process is absent, and is covered by `shore doctor`.
4. On startup it creates a 256-bit random session token, exposes it only to the locally
   served page, and requires it on every API request. Mutation requests also require a
   same-origin `Origin` and a per-session CSRF header.
5. `Host` must match the actual loopback listener. CORS is disabled. Requests from a
   foreign origin, missing token, or mismatched Host return no sensitive body.
6. Static responses set a Content Security Policy at least as strict as:
   `default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self';
   script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none';
   form-action 'self'`.
7. Portable review HTML is stricter: `connect-src 'none'` and no external resource.
8. JSON requests have an explicit size limit; packet/import limits are separately
   configurable and displayed before processing. Oversize input is rejected before
   parsing into application objects.
9. Error responses carry a stable code and human explanation but never source excerpts,
   absolute paths, stack traces, model credentials, or command lines.
10. Logs default to operation names, record IDs, counts, and digests. A debug mode that
   can print source text requires an explicit launch flag and warning.
11. Graceful shutdown disposes temporary packets, releases the instance lock, and
    closes SQLite/Writ handles. A
    crash-recovery scan removes only verified Shore temporary files, never arbitrary
    paths.

### 13.4 Durable local storage

Shore uses a dedicated Writ library, separate from all granted source libraries.

Recommended layout:

```text
<shore-data>/
  records/
    grants/
    grant-revocations/
    evidence/
    readings/
    resolutions/
    correction-acceptances/
    review-packs/
    resolution-bundles/
    prediction-outcomes/
    calibration/
    drafts/
    judge-outputs/
  renown/
    renown-registry.json
    entities/
    .renown/lock.json
    receipts/
  caches/
  packets/
  migrations/
```

Rules:

1. Every immutable public/supporting record path is the SHA-256 of its namespaced ID,
   not user-supplied text.
2. File contents are canonical JSON plus one LF and mode `0600` where the platform
   supports permissions. Directories are owner-only by default.
3. Before any append, the Writ worktree and index must be clean.
4. Write one same-directory temporary with exclusive creation, flush it, atomically
   rename it, then exact-path commit it through Writ.
5. A pre-existing record with identical bytes is an idempotent replay. A pre-existing
   identity with different bytes is a hard collision.
6. Multi-record imports validate and prepare every record before the first rename. They
   use one exact-path commit. If the OS cannot complete every rename, the store reports
   partial local state and refuses further writes until recovery; it does not claim a
   transaction it cannot provide.
7. Startup fails closed on an unclean Shore library and offers a read-only diagnosis.
   It never resets, discards, or auto-commits unknown changes.
8. Derived indexes and current-state views may live under `caches/`; they are rebuilt
   from Writ history and are never the only copy of a resolution or acceptance.
9. “Clear caches” deletes only validated descendants of the configured `caches/` and
   disposable `packets/` roots. It does not delete records, Renown, source Writ history,
   or exported files.
10. Source libraries are always read-only during a Shore reading. Every write targets
    only the dedicated Shore library.

### 13.5 Corpus-grant flow — The Shoreline

The complete interaction is:

1. Discover only named Writ desks through Writ's public desk store.
2. Let the user select one or more desks and name the grant.
3. Display root, desk, committed tree, member count, enforcement label, and egress rule.
4. Refuse dirty, unborn, invalid, duplicated, or unresolvable selections. Also refuse a
   source root equal to, inside, or containing Shore's data, runtime, cache, or packet
   roots, preventing recursive self-ingestion.
5. Freeze each desk through `snapshotDeskAt` and construct the grant.
6. Show a final statement: material outside these snapshots will not be read.
7. Persist the grant only after confirmation.
8. Later revocation appends a revocation event and clears derived caches and disposable
   packets for that grant. It does not alter the grant record.

An unselected-desk canary MUST be planted in every integration fixture. No product code
may list arbitrary source roots after the grant is frozen.

### 13.6 Evidence flow — Soundings

1. For each granted desk, reproduce the pinned snapshot and read each member by blob
   through Writ.
2. Accept only valid UTF-8 text. Unsupported binary/media content is recorded in
   coverage as unavailable rather than lossy-decoded.
3. Extract deterministic candidate spans with byte offsets. A model may propose which
   spans matter, but publication still verifies the exact source relation.
4. Create support, contradiction, and limit records. Contradiction and limitation
   records visible in a domain cannot disappear from a regenerated statement in that
   domain.
5. Show evidence locally through progressive disclosure: excerpt, source date,
   category, relation, domain, path, commit, and exact span.
6. Show a separate “What Shore could not see” panel from coverage.
7. Local search accepts only an already grant-filtered evidence collection. The search
   function itself has no API for arbitrary source traversal.
8. Search results and evidence panels never leave the machine unless individually
   selected into a review pack or approved model packet.

When a Shore evidence record must serve as a Renown contradiction counterpart, derive
a valid handle as `e_shore-evidence_` plus the 64 evidence-digest nibbles mapped
`0..f → a..p`. Initialize that handle through the Renown planner as an entity whose
definition is a non-quoting description of the evidence record. The mapping is
one-to-one and contains no source text.

### 13.7 Model packet and egress flow

The external judge never receives a source-library handle. The approved packet is:

```ts
interface ModelPacket {
  readonly schema: "shore/model-packet@1";
  readonly grantId: `grant:${Sha256Hex}`;
  readonly coverage: Coverage;
  readonly evidence: readonly {
    readonly evidenceId: `evidence:${Sha256Hex}`;
    readonly excerpt: NonEmpty;
    readonly eventDate: IsoDate | null;
    readonly sourceCategory: NonEmpty;
    readonly domain: NonEmpty;
    readonly relation: "supports" | "contradicts" | "limits";
  }[];
  readonly digest: Sha256Hex;
}
```

It contains no root, desk, path, commit, blob ID, user-home spelling, environment,
credential, unrelated record, or hidden field. Evidence is ordered by ID. The digest
covers the body.

Egress sequence:

1. Materialize the packet under the OS temp directory outside every source policy root,
   mode `0600`, with a random parent and digest filename.
2. Render the exact packet, provider, model, prompt version, and decoding parameters to
   the user before a command can run.
3. Require confirmation bound to the exact packet digest. Editing selection creates a
   new packet and invalidates prior approval.
4. Invoke an injected adapter without shell interpolation. Pass a minimal explicit
   environment and only the packet path/approved parameters.
5. Capture a size-bounded structured output. Reject prose wrappers, unknown fields,
   duplicate candidates, unavailable evidence IDs, and model-supplied scores.
6. Persist the exact output and digest before compiling the reading.
7. Dispose the packet on success, failure, cancellation, and normal shutdown. If crash
   cleanup finds it later, verify it is inside the Shore temp root before deletion.
8. CI and deterministic reproduction use recorded outputs only and make zero live model
   calls.

“No egress” means Shore makes no external-model call. Until M12 it is an application
promise with tests and advisory process boundaries, not a claim that the OS prevented
all possible network activity.

### 13.8 Reading flow — The Sealed Reading

1. Freeze and verify the grant and evidence set.
2. Run deterministic extraction and domain/coverage construction.
3. Use no judge, a recorded judge, or one explicitly approved command judge.
4. Validate candidate hypotheses and force inclusion of relevant contradiction/limit
   evidence.
5. Resolve or plan initialization of proposition handles only through Renown. This is
   identity preparation, not acceptance of the claim as true. Plans are evaluated
   against a virtual post-state; no identity bytes are committed yet.
6. Compute scores, bets, bands, statements, anchors, and presentation deterministically.
7. Freeze the Sprint manifest, seal the reading, and execute the Sprint verifier. Only
   after every gate passes, commit the reading record, initialization receipts, and the
   final Renown registry/card/lock replacements together through one exact-path Writ
   commit.
8. If publication fails, retain a diagnostic and recorded judge output but do not create
   a reading record.
9. Render the three anchors first, then the frozen seeded remainder.
10. Hide bets until requested and call them Shore's bet, not confidence as a fact.

### 13.9 Hearing flow — durable correction

1. Select or create a resolver before editing.
2. Restore that resolver's latest drafts by statement digest.
3. Save verdict, correction, note, and evidence challenge after every meaningful edit
   as an append-only draft event with visible saved status.
4. Submission appends a resolution using the real current UTC-second time.
5. The sealed claim remains visible beside the response. It is never replaced by the
   correction in history or calibration.
6. If a correction exists, show “proposal only.” Offer a separate “Adopt this meaning”
   action only to the subject actor.
7. That action previews the Renown transition, affected/frozen handles, and exact old
   and new definitions, then commits the correction acceptance, Renown receipt, and all
   planned identity replacements in one exact-path Writ commit.
8. Reader comparison joins by statement digest and shows agreement, disagreement,
   different corrections, and unanswered claims. It labels both parties as resolvers,
   not authorities.

### 13.10 Tide Table flow — longitudinal inquiry

On open, and only on open, Shore computes a review queue from immutable records. Reasons
are distinct and may coexist:

- unresolved claim;
- Shore's bet changed because authorized evidence changed;
- a resolver corrected Shore's interpretation;
- the referenced proposition version changed;
- newly authorized contradiction suggests the person may have changed;
- a competing prediction now has eligible evidence; or
- the matching calibration segment is sufficiently sampled and poor.

The UI MUST display the reason, source reading, current proposition version, new
evidence boundary, and available action. It MUST NOT claim a person changed merely
because a model changed wording. Old readings always render against their sealed old
versions.

### 13.11 Product language

Required phrases or semantic equivalents:

- “Based only on the desks you selected…”
- “Support strength” for the deterministic evidence score.
- “Shore's bet that you will agree” for the probability.
- “Agreement with you/this reader” for outcomes and calibration.
- “Partly and unclear are not scored.”
- “This correction is a proposal until you explicitly adopt it.”
- “Advisory containment” on current macOS/local builds.
- “Revocation stops future readings; it does not erase source history or material
  already sent to a model provider.”

Forbidden claims:

- “Shore knows you.”
- “This is your personality.”
- “It got X% right.”
- “100% certain.”
- “Secure sandbox” or “native containment” without an M12 receipt.
- “Signed by <person>” when only a digest or untrusted resolver label exists.
- “Deleted everywhere” after local cache deletion or grant revocation.

## 14. Threat, failure, and recovery contract

### 14.1 Threat model

Shore MUST defend against accidental misuse and a realistic local attacker, while
stating what it cannot defend against before native containment.

| Threat | Required prevention or detection | Honest residual limitation |
|---|---|---|
| Unselected corpus content enters a reading | Frozen desk snapshots; no arbitrary traversal; planted canaries through packet, search, judge, reading, logs, and export | A user can explicitly select a desk containing sensitive material |
| Working-tree changes race a grant | Read committed tree/blob identity only; reverify snapshot digest | Git object retention depends on source-library history/maintenance |
| A malicious webpage calls localhost | Session token, same-origin/Host checks, CSRF header, no CORS | Malware running as the user may access local files/process memory |
| DNS rebinding changes the apparent host | Literal loopback bind and strict Host allowlist | Advisory application checks are not an OS sandbox |
| Path traversal or symlink escape | Validated relative paths, realpath containment for local writes, Git-object reads rather than filesystem following | A deliberately corrupted source repository may still cause a clean failure |
| Review excerpt injects script | DOM text APIs or context-correct escaping, CSP with hashed inline assets, no `innerHTML` from records | A user can export sensitive text intentionally |
| Model output chooses its own evidence/score | Closed structured output, ID membership checks, deterministic score and publication gate | Model wording remains judgmental |
| Mutable hosted model breaks reproduction | Store exact prompt, parameters, packet/output digests and output bytes; reproduction never re-calls it | Provider-internal execution cannot be independently reconstructed |
| Digest mistaken for authorship | Optional Ed25519 envelope and explicit unsigned label | Key control is not proof of civil identity |
| Retry erases a failure | Invocation/attempt storage; terminal rows immutable | A crash before disk flush can lose the fact that execution began; recovery records what is observable |
| Unrelated staged file is committed | Empty-index preflight and post-add exact-set check | Failure may leave requested paths staged and needs repair |
| Same ID stores different bytes | Recompute every identity and reject collision | Cryptographic SHA-256 collision is treated as outside the operational model |
| Invalid UTF-8 corrupts spans | Strict decoding and byte-boundary checks | Binary/media understanding is deferred and shown as absent coverage |
| Resolver state crosses readers | Full resolver key on drafts/resolutions and property tests | People sharing one OS account share the local application unless they separate data roots |
| Correction silently becomes policy/action | Separate correction acceptance; no Memore/Harkness/action route | A human may later choose an explicit separate adoption action after M5 |
| “Delete” overclaims erasure | Precise cache/revocation language; append-only source history | External provider retention follows the provider agreement, not Shore |
| Native-security claim on macOS | Always label enforcement advisory | M12 Linux is required for a native claim |

### 14.2 Global fail-closed rules

1. Invalid public input never becomes a partially trusted typed value.
2. A source-join failure blocks new publication; it does not delete old readings.
3. A seal or digest mismatch blocks import and reports the exact failing object class,
   not the sensitive content.
4. A judge timeout, malformed output, unavailable evidence citation, or abstention
   blocks publication unless the run's explicitly contracted outcome says otherwise.
5. A revoked grant cannot be bypassed by passing the old grant object directly to a
   lower-level service; effective revocation is checked at the use boundary.
6. An unclean Shore Writ library opens read-only for diagnosis. It does not auto-repair.
7. A newer schema version is not interpreted as the closest older version.
8. A Writ, Sprint, Renown, SQLite, or signature error retains its owning error code in
   diagnostics and gains a Shore human explanation; Shore does not remap everything to
   “unknown error.”
9. No failure path logs packet/source bytes by default.
10. Cancellation is a first-class non-success outcome and cleans disposable state.

### 14.3 Recovery commands

The CLI MUST provide read-only diagnosis and narrowly scoped recovery helpers:

- `shore doctor` verifies data-root containment, permissions, Writ cleanliness,
  record identities, source availability, schema versions, Renown registry/cards/lock,
  and Sprint database version without changing anything.
- `shore doctor --json` emits IDs, paths relative to the Shore data root, error codes,
  and repair advice; it excludes excerpts.
- `shore cache clear` removes only verified cache/packet descendants.
- `shore history` displays Writ commits and affected Shore record IDs.
- A dirty-library repair requires the user to inspect and choose an explicit Writ/Git
  action outside automatic Shore execution. Shore MUST NOT expose a destructive reset.

### 14.4 Resource limits

Limits must be configurable but have safe finite defaults recorded in the run:

- maximum granted desks;
- maximum members and UTF-8 bytes per grant;
- maximum evidence records and excerpt bytes per packet;
- maximum judge output bytes and candidates;
- maximum statements per reading;
- maximum note/correction length;
- maximum review-pack selected evidence bytes;
- maximum imported artifact bytes; and
- Sprint step timeout.

Reaching a limit fails with the observed count and configured maximum. Shore does not
silently truncate a corpus, evidence set, judge output, or correction. The user may
create a narrower grant or explicitly raise a displayed local limit.

### 14.5 Accessibility and visual acceptance

The austere editorial design is retained, but restraint does not excuse inaccessible
state.

1. Every operation is reachable by keyboard in a logical order.
2. Native buttons, links, inputs, headings, lists, details, tables, and fieldsets are
   preferred over simulated roles.
3. Every control has an accessible name; every field has a persistent label; errors are
   associated with the field and summarized in a live region.
4. Verdict buttons expose selected state with `aria-pressed` or a native radio group.
5. Evidence disclosure, confidence disclosure, reader switch, and history accordions
   announce expanded state.
6. Focus remains on the initiating control or moves to a clearly announced result after
   updates; re-rendering never drops it to the document body.
7. Visible focus is at least a 2 CSS-pixel outline with 3:1 contrast and survives forced
   colors.
8. Text and meaningful icons meet WCAG AA contrast. No relation, verdict, score, or
   failure is conveyed by color alone.
9. The layout has no horizontal document overflow at 320 CSS pixels or 200% zoom.
10. Text reflows without hiding evidence/provenance controls. Touch targets are at least
    44 by 44 CSS pixels where practical.
11. Motion is non-essential and disabled under `prefers-reduced-motion`.
12. Reliability information is a captioned semantic table with sample counts, not only
    a chart.
13. Screen-reader acceptance covers grant creation, one reading, evidence disclosure,
    one resolution, reader comparison, and review-pack export.

## 15. Legacy migration contract

### 15.1 Goal

The current `shore.html` and its exported answer JSON are historical evidence. Import
must preserve what they said without pretending their short seal, hidden quotations,
confidence values, or timestamps already meet the new protocol.

### 15.2 Safe ingestion

1. Read the artifact as bytes with a configured size limit.
2. Never execute its script, load it in a browser context, follow URLs, or evaluate
   JavaScript.
3. Extract only the recognized literal `REPORT` data shape with a dedicated parser. An
   unsupported dynamic form fails and asks for a prior JSON export.
4. Hash and retain the original bytes in Shore's local legacy area, mode `0600`, through
   Writ history.
5. Record import time separately from every timestamp found in the artifact.
6. Normalize user-facing product name to Shore while retaining
   `legacyProductName: "Mita"` in local migration provenance.

### 15.3 Legacy evidence

1. Concatenate the artifact's embedded quotations into a deterministic local legacy
   source document with an index of original statement/source labels.
2. Commit that document in the dedicated Shore Writ library.
3. Create exact-span Shore evidence records pointing to that committed local blob.
4. Do not preserve the original absolute corpus path in any public or portable record.
   If retained for forensic provenance, it stays in a private local migration receipt.
5. Mark coverage as legacy/partial and explicitly say the original source corpus was not
   independently rejoined unless the user separately grants and verifies it.

### 15.4 Legacy reading

1. Create a new valid `shore/reading@1` envelope whose judge kind is `recorded` and whose
   output digest covers the imported claim data.
2. Use scorer version `shore-legacy-unvalidated@1` and a scorer digest describing the
   import mapping.
3. Preserve each original displayed statement, order, reported support/confidence, prose
   explanation, source labels, original short seal string, and original report time in
   a private migration receipt covered by its digest.
4. Map the reported numeric value into the bounded display field only if valid; otherwise
   use the documented neutral import value. Every imported statement has
   `calibrationEligible: false`.
5. The new full Shore seal covers the normalized import. It does not certify the old
   short seal. UI wording is “Legacy artifact preserved; original seal not
   independently verifiable.”
6. The reading lineage is `null` unless another imported artifact explicitly supplies a
   verified prior full Shore seal.

### 15.5 Legacy answers

1. Preserve resolver label, verdict, corrected text, and note exactly as data after safe
   string decoding.
2. Map old `yes/no/partly` spellings explicitly; unknown values become `unclear` with a
   migration note, never guessed.
3. If an old answer timestamp is a canonical UTC second, store it as private
   `sourceResolvedAt`; the new resolution's `resolvedAt` is the actual import event time
   unless the importer can prove the old time was captured at response time.
4. Preserve the old report-generation timestamp separately; never reuse it as a response
   time.
5. A free edit becomes a correction proposal. It does not write Renown automatically.
6. Import is idempotent by original artifact digest plus answer-bundle digest.

### 15.6 Migration acceptance

Fixtures MUST cover the current artifact, missing fields, duplicate answers, edited
wording, notes, invalid old timestamps, tampered short seals, hostile HTML/script text,
embedded absolute paths, Unicode quotes, and repeat import. The resulting portable
reading/review pack must contain neither the original path nor an unselected quotation.

## 16. Verification contract

### 16.1 Proof standard

No requirement is complete because code exists, a happy-path demo looks right, or an
agent reports success. Completion requires an executable witness that would fail if the
guarantee were removed.

Every acceptance test MUST state:

- the guarantee;
- the controlled input;
- the observable success;
- the hostile or mutated input;
- the observable failure; and
- which durable files/rows must remain unchanged after failure.

CI uses deterministic clocks, recorded judges, scratch repositories, temporary data
roots, and no live network/model call.

### 16.2 Schema and canonicalization suite

Required tests:

1. one minimal and maximal valid record for every public/supporting schema;
2. unknown field rejection at every nested object;
3. wrong discriminator, ID prefix, digest length/case, timestamp, path, range, tuple
   cardinality, union combination, duplicate set item, and bad ordering;
4. ArkType/JSON Schema agreement on a generated hostile corpus;
5. `generate-schemas --check` from a clean checkout;
6. canonical JSON golden vectors across all supported runtimes;
7. canonical JSON rejection vectors for negative zero, non-finite numbers, sparse
   arrays, non-plain objects, undefined, and lone surrogates;
8. every record verifier detects a one-leaf mutation;
9. recomputing after a meaningful leaf mutation yields a different digest/ID; and
10. fields deliberately outside a signature or content digest are enumerated and have
    their own mutation expectation.

### 16.3 Writ suite

Required tests:

1. current and historic desk snapshots are identical for the same resolved tree;
2. invalid revisions and non-tree revisions fail without mutation;
3. valid multibyte UTF-8 blob reads reproduce exact bytes;
4. invalid UTF-8 and non-blob objects fail;
5. history is newest-first and path-sorted, with add/modify/remove and rename-as-two;
6. first-parent merge behavior is fixed by a fixture;
7. staged inspection is read-only and reports deletions;
8. every invalid path class fails before `git add`;
9. pre-existing staged content prevents exact commit;
10. a fake runner that injects an extra staged path after add prevents commit;
11. no-op exact commit returns HEAD; and
12. repository-wide exact export conformance accepts the human-ratified additions and
    still rejects any accidental extra name or authority vocabulary.

### 16.4 Sprint suite

In addition to M6's existing gates, section 9.7 is mandatory. The strongest scenario is
a three-step chain:

1. invocation 1: step 0 passes, step 1 blocks, step 2 is reported skipped;
2. invocation 2: step 0 is reused without spawn/judge, step 1 passes as attempt 2,
   step 2 fails;
3. invocation 3: steps 0 and 1 are reused, step 2 passes as attempt 2;
4. history contains all five actual attempt rows and three invocation rows; and
5. the final report passes while every earlier terminal row remains byte-identical.

The suite also kills/throws during a pending attempt and proves interrupted recovery.

### 16.5 Renown suite

Required tests:

1. golden before/request/after/receipt fixtures for all eight transition kinds;
2. registry encode/parse and lock encode/parse round trips;
3. property-generated clarify/narrow/widen chains preserve version invariants;
4. split/merge target/source minimums, uniqueness, declarations, freeze, and lint;
5. rename bidirectional links and frozen old-handle use;
6. contradiction idempotence and non-supersession;
7. all stale precondition permutations produce zero sink calls;
8. a sink failure produces no acceptance record;
9. exact replay does not append a version; and
10. source scans reject `.rn` structural tokens and registry-shape literals inside
    `products/shore/src` except test fixtures explicitly held outside production code.

### 16.6 Privacy-canary suite

Each end-to-end fixture creates:

- selected desk text containing `SELECTED_CANARY_<random>`;
- unselected desk text containing `UNSELECTED_CANARY_<random>`;
- uncommitted selected-root text containing `WORKTREE_CANARY_<random>`;
- process environment value `ENV_CANARY_<random>`; and
- unrelated Shore-store file containing `STORE_CANARY_<random>`.

After a full run, byte-scan:

- model packet and command stdin/stdout fixtures;
- recorded judge request/output;
- evidence and search results;
- reading, review pack, bundle, calibration, and legacy export;
- application logs and error envelopes;
- generated HTML and source maps; and
- Writ commit messages.

Only the selected canary may appear, and only in local evidence/approved packet places
where raw text is contracted. The default portable reading and claims-only pack contain
none of the five raw canaries. The test fails on substring, encoded JSON, base64, or URL
encoding of forbidden canaries.

### 16.7 Reading mutation suite

For a known valid reading:

1. recursively enumerate every leaf in corpus reference, evidence set, scorer, judge,
   coverage, proposition, statement, competing hypothesis, presentation, Sprint digest,
   event time, and lineage;
2. mutate one leaf without recomputing and require verification failure;
3. rebuild legitimately and require a changed seal/reading ID for every semantic or
   event mutation;
4. prove statement mutation changes its digest and the reading seal;
5. prove evidence source/summary/relation mutation changes evidence snapshot and seal;
6. prove a judge-cited unavailable ID prevents publication; and
7. prove visible contradiction/limit evidence survives regeneration even when omitted
   by the model fixture.

### 16.8 Hearing property suite

Generate random sequences of readers, reader switches, draft edits, verdicts, imports,
restarts, and reshuffles. Assert:

1. state restores only for the exact resolver/statement key;
2. one resolver never observes another's draft as their own;
3. original statements remain byte-identical;
4. current-view selection follows the total-order rule;
5. duplicate bundles are idempotent;
6. one bad response rejects the whole bundle;
7. trusted-reader corrections create no Renown sink call;
8. self corrections create no Renown call until acceptance;
9. acceptance requires verified transition and Writ commit; and
10. only eligible binary resolutions enter calibration.

### 16.9 Longitudinal suite

Fixtures MUST independently trigger and distinguish every Tide Table reason. They also
prove:

- old readings render with old proposition versions after clarify/narrow/rename/split;
- newly visible contradiction reopens rather than rewrites;
- prediction outcome cites only evidence absent from the original reading;
- calibration never mixes scorer digest, domain, coverage, or role;
- low-sample bin values are null and visually suppressed;
- on-open computation creates no scheduler/background task; and
- no queue item or accepted claim mutates Memore, Harkness, or an executable action.

### 16.10 Web and accessibility suite

Automated browser tests cover:

- refusal of non-loopback binding;
- Host, Origin, token, CSRF, CORS, and content-security headers;
- XSS payloads in subject, claim, note, resolver, and excerpt rendered as text;
- no external request while loading app or review HTML;
- keyboard-only grant → evidence → reading → resolution → pack flow;
- focus and live-region behavior after saves/errors;
- accessible names, heading order, table captions, pressed/expanded states;
- 320px, 390px, 200% zoom, forced colors, dark/light contrast, and reduced motion; and
- no `localStorage` as the sole state mechanism.

At least one manual screen-reader pass on macOS VoiceOver and one browser forced-colors
pass are release evidence. Native Linux activation later adds a Linux screen-reader
smoke test but does not retroactively turn advisory containment into native.

### 16.11 Five clean-checkout demonstrations

The release candidate MUST provide one non-interactive fixture/demo per build:

1. **Shoreline:** grant selected desk, reject unselected/worktree canaries, revoke, and
   prove future packet refusal while old history renders.
2. **Soundings:** extract Unicode exact spans, inspect support/contradiction/limit, and
   fail after a deliberately broken source join.
3. **Sealed Reading:** recorded judge → deterministic score → three anchors → Sprint
   blocked-to-passed resume → byte-identical rerender and mutation rejection.
4. **Hearing:** two isolated resolvers, restart restoration, claims-only pack, tampered
   import rejection, duplicate idempotence, and explicit subject correction acceptance.
5. **Tide Table:** second reading with new contradiction, distinct queue reasons,
   prediction outcome, proposition transition, version-separated calibration, and no
   policy/prescription mutation.

Each demo prints a machine-readable final marker only after its assertions pass. Demos
run from copied clean fixtures, never from the development working tree.

### 16.12 Repository and Fleet gate

The activation candidate must satisfy, from a clean checkout of one commit:

1. frozen dependency installation with the committed lockfile;
2. full repository tests with zero failures and zero unexpected skips;
3. TypeScript project build/typecheck for every referenced package and Shore;
4. every package's exact public-export conformance;
5. generated-schema `--check`;
6. source-to-built-distribution parity and Node 24 smoke import;
7. all five Shore demonstrations;
8. no live model/network dependency;
9. Fleet full candidate gate;
10. a Shore project record in Fleet with its real acceptance command;
11. a compatibility receipt whose stack tree digest and artifact digest match that
    candidate; and
12. human-authorized activation under the repository's protected-surface rules.

The current local result—1392 passing tests and one frozen M4 exact-export failure—is
useful implementation evidence and **not** this gate. The exact-export test must become
green because the human amended the contract, not because exactness was relaxed.

## 17. Implementation sequence and ownership

### 17.1 Locked design decisions

This contract intentionally removes the following choices from implementation time:

1. Shore is local-only, single-user first, and private-package executable first.
2. Shore is the only product name.
3. Grants are dated authorization events; revocations append separately.
4. Evidence is content identity and has no extraction timestamp.
5. Reading ID equals its complete full-seal identity.
6. The canonical scorer and probabilistic bet are separate values.
7. The highest evidence band is `strong`, not `settled` and never `certain`.
8. `partly` and `unclear` are unscored.
9. A resolution correction is a proposal; Renown adoption is a separate subject act.
10. Trusted readers have no canonical authority over the subject.
11. Review packs contain no evidence by default.
12. Digests do not imply authorship; Ed25519 signatures are optional and explicit.
13. Sprint retries append attempts and invocations.
14. Rename and contradiction have explicit Renown structures.
15. macOS/current local containment is advisory; native is M12 Linux only.
16. Nothing automatically enters Memore, Harkness, or an action system.

### 17.2 Phase 0 — human contract change

Before implementation changes to protected surfaces:

1. Human authors `adr/0020-shore-stack-boundaries.md`.
2. Human amends `specs/contracts/m4-interfaces.md` with section 8.
3. Human amends `specs/contracts/m6-interfaces.md` with section 9, replacing the
   contradictory v1 attempt model rather than adding an exception in prose.
4. Human amends `specs/contracts/r2-interfaces.md` with registry encoding, transition
   planning, rename, contradiction, receipts, and sink semantics.
5. Human authors a new `specs/contracts/shore-interfaces.md` containing sections
   11–16 and a closed Shore error table.
6. Human classifies and authors protected declarations, public indexes, package export
   maps, generated schemas, exact conformance names, and protected-manifest changes.
7. Human commits that coherent contract set under repository signing/ownership policy.

The existing production comments that cite `[ADR-0020]` MUST NOT remain as a reference
to a nonexistent decision.

### 17.3 Phase 1 — Writ foundation

Primary files:

- `packages/writ-core/src/read.ts`
- `packages/writ-core/src/history.ts`
- `packages/writ-core/src/desk.ts`
- human-authored `packages/writ-core/src/index.ts`
- Writ tests and exact conformance

Work:

1. harden historic blob/tree reads;
2. add deterministic history and staging inspection;
3. harden exact-path commit against pre-staged and post-add contamination;
4. assign errors and root exports from the new M4 contract; and
5. pass old and new M4 conformance before Shore code depends on the names.

### 17.4 Phase 2 — Renown write foundation

Primary files:

- `packages/renown-index/src/registry.ts`
- human-authored `packages/renown-index/src/index.ts`
- new `packages/renown-identity/src/transitions.ts`
- `packages/renown-identity/src/cards.ts`
- `packages/renown-identity/src/lock.ts`
- human-authored `packages/renown-identity/src/index.ts`
- R2 tests/conformance and fixtures

Work:

1. land the registry encoder/upsert;
2. extend card reading/lint for rename and contradiction;
3. build the pure transition planner and canonical encoder;
4. build receipt verification and injected apply seam;
5. prove all transition fixtures; and
6. only then remove Shore's card/registry string construction.

### 17.5 Phase 3 — Shore protocol and storage

Primary files:

- `products/shore/src/contracts.ts`
- human-authored `products/shore/src/index.ts`
- human-authored `products/shore/package.json` export map
- `products/shore/scripts/generate-schemas.ts`
- `products/shore/schemas/*.schema.json`
- `products/shore/src/canonical.ts`
- `products/shore/src/store.ts`

Work:

1. replace opaque ArkType predicates with projectable constraints;
2. implement all public/supporting schemas and semantic verifiers;
3. implement canonical identity/signature helpers;
4. generate and check schemas;
5. migrate the store layout and identities;
6. implement dirty-store diagnosis and idempotent append; and
7. prove root export and Node 24 smoke behavior.

### 17.6 Phase 4 — Shoreline and Soundings

Primary files: `corpus.ts`, `evidence.ts`, `store.ts`, local API/UI, and tests.

Work follows sections 13.5–13.7. The phase is complete when the privacy-canary suite
passes through local search and an approved recorded packet. It does not need M12 and
must label itself advisory.

### 17.7 Phase 5 — Sprint core correction

Primary files:

- `packages/sprint-core/src/manifest.ts`
- `packages/sprint-core/src/store.ts`
- `packages/sprint-core/src/run.ts`
- `packages/sprint-core/src/types.ts`
- human-authored `packages/sprint-core/src/index.ts` and package map
- M6 migration, tests, conformance, and demo

Do not integrate Sprint into canonical Shore publication until the three-invocation
scenario in section 16.4 passes.

### 17.8 Phase 6 — Sealed Reading

Primary files: `reading.ts`, judge adapter/output storage, Sprint spine, UI, and tests.

Work:

1. use path-free evidence packets;
2. validate judge candidates;
3. pin `shore-support@1` and its formula manifest;
4. implement non-circular reading/Sprint identity;
5. implement complete seal verification and portable limited verification;
6. render anchors and deterministic remainder; and
7. remove the current narrower reading-ID derivation.

### 17.9 Phase 7 — Hearing

Primary files: `resolution.ts`, review pack/bundle/signature support, drafts, UI, tests.

Work:

1. move to correction proposals and separate acceptance events;
2. use Renown planner/sink for accepted transitions;
3. implement full split/merge/rename UI previews;
4. implement resolver-isolated durable drafts;
5. harden self-contained review HTML; and
6. implement optional authorship signatures without requiring them.

### 17.10 Phase 8 — Tide Table, migration, and hardening

Primary files: `calibration.ts`, prediction outcomes, review queue, `legacy.ts`, server,
CSS/HTML, and end-to-end tests.

Work:

1. exclude ineligible/legacy statements from calibration;
2. use null suppression and exact input digest;
3. implement prediction outcome events;
4. distinguish all review-queue reasons;
5. build safe legacy import;
6. finish local HTTP security, limits, recovery, and accessibility; and
7. pass all five clean-checkout demos.

### 17.11 Phase 9 — Fleet candidate and activation

1. Preserve the authoritative M5–M17 backlog; add Shore work through the accepted ADR
   and owning milestones rather than rewriting or silently skipping it.
2. Commit each coherent change set with its tests.
3. Create a clean candidate worktree at one full commit.
4. Run section 16.12.
5. Generate the impacted-consumer compatibility receipt against that exact tree/artifact.
6. Human reviews the protected diff and receipt.
7. Promote through Fleet only if every receipt and digest matches and the authority
   checkout is clean.

No activation may be performed from the current dirty development tree.

### 17.12 Explicit removals before activation

The final source MUST remove or replace:

- product-side `.rn` concatenation and drift spelling in
  `products/shore/src/resolution.ts`;
- product-side registry JSON construction in `products/shore/src/reading.ts`;
- the partial reading-ID derivation that omits sealed fields;
- `revokedAt` mutation/field in the grant record;
- `createdAt` from evidence identity bytes;
- calibration treatment of every scorer as probabilistic;
- the nonexistent schema-generator script reference;
- the package export to a nonexistent `src/index.ts`;
- any reliance on digest-only review files as signed authorship;
- direct mapping of a correction to a canonical Renown version; and
- the M6 `(run_id,ordinal)` terminal-row retry contradiction.

## 18. Definition of done

Shore is complete only when every statement below is true.

### 18.1 Authority and stack integrity

- [ ] The human-authored ADR and four protected contracts are accepted.
- [ ] Every public/exported name appears in exactly one owning contract.
- [ ] Shore imports only public package roots.
- [ ] Shore contains no Git invocation and no Renown encoder.
- [ ] Writ owns every source/history/commit operation used by Shore.
- [ ] Renown owns every identity transition byte.
- [ ] Sprint owns every publication run and attempt history.
- [ ] No Shore route or function promotes to Memore, Harkness, or action.

### 18.2 Epistemic integrity

- [ ] Every claim joins to at least one exact supporting span in-domain.
- [ ] Relevant contradictory and limiting evidence cannot be omitted.
- [ ] Coverage states visible, absent, and excluded material.
- [ ] Support and bet are visibly different and deterministically reproducible.
- [ ] Every reading input is covered by the seal.
- [ ] Old claims/readings remain immutable after correction or new evidence.
- [ ] `partly`, `unclear`, and legacy confidence are never Brier-scored.
- [ ] Prediction outcomes append and never rewrite predictions.

### 18.3 Consent and privacy

- [ ] Only selected committed desk snapshots are readable.
- [ ] Revocation blocks every future-use boundary.
- [ ] Model packets contain no source path or repository identity.
- [ ] External model execution requires exact packet approval.
- [ ] Default portable readings/packs contain no raw excerpt or source path.
- [ ] Review HTML makes no network request.
- [ ] Canary scans are green in raw and common encoded forms.
- [ ] Cache deletion and revocation use non-misleading language.

### 18.4 Correction and longitudinal integrity

- [ ] Resolutions use actual response time and resolver-isolated durable state.
- [ ] Corrections begin as proposals.
- [ ] Only a separate subject acceptance invokes Renown.
- [ ] Clarify, narrow, widen, rename, split, merge, and contradiction work end to end.
- [ ] Trusted-reader import is all-or-nothing and idempotent.
- [ ] Optional signatures distinguish key control from claimed names.
- [ ] Every review-queue reason is independently observable.
- [ ] Calibration segments and sample suppression are exact.

### 18.5 Operational integrity

- [ ] Blocked/failed/interrupted retries append attempts without rerunning passed work.
- [ ] Store startup fails safely on dirty or newer state.
- [ ] Exact-path commits cannot absorb unrelated staged work.
- [ ] JSON Schemas regenerate byte-identically and pass `--check`.
- [ ] Full tests, build, Node smoke, demos, accessibility, and Fleet gate are green from
      a clean checkout.
- [ ] Compatibility receipt and artifact target the same stack tree.
- [ ] Advisory/native claims match actual enforcement evidence.

If any box is false, Shore may remain a valuable draft, but it is not the canonical
SOVERAIN product described by this contract.

## 19. Application operations and error vocabulary

### 19.1 Required application operations

The HTTP route spelling is private and may evolve, but the application service MUST
provide exactly these user capabilities with closed validated inputs:

| Operation | Durable effect | Must refuse when |
|---|---|---|
| List Writ desks | none | source library invalid/unreadable |
| Create corpus grant | one grant | dirty/unborn source, duplicate desk, invalid egress/enforcement |
| List/show grant | none | record invalid |
| Revoke grant | one revocation, cache cleanup | grant unknown; exact replay is no-op success |
| Materialize/preview packet | disposable packet only | revoked/unjoined grant, limits exceeded |
| Execute approved judge | judge-output record | digest approval mismatch, grant forbids egress, adapter failure |
| Extract/list/search evidence | evidence records or none for read | out-of-grant source, invalid join, revoked new-use |
| Compile/publish reading | one reading plus Sprint history | any failed verifier/gate/judge condition |
| List/show/verify reading | none | malformed ID; portable verification may be limited, not false |
| Save/load resolver draft | one draft event / none | resolver key or statement invalid |
| Submit resolution | one resolution | cross-field/scope failure |
| Preview correction acceptance | none | no correction, stale Renown state, actor not subject |
| Accept correction | Renown Writ commit and one acceptance | plan/sink/receipt failure; no partial acceptance |
| Create review pack | one pack and exported file | selection outside reading/evidence, privacy preview unconfirmed |
| Import resolution bundle | bundle plus N resolutions in one logical append | any digest/signature/scope/response invalid |
| Compare resolvers | none | readings/statements do not share the same seal/digest |
| Record prediction outcome | one outcome | evidence not new/authorized or prediction not found |
| Build calibration | one calibration event | inputs invalid; empty valid input yields empty segments |
| Compute review queue | none | invalid history; never starts a scheduler |
| Import legacy artifact | migration receipt, local evidence, reading/resolutions | parser, size, or integrity failure |
| Clear caches | deletion only under cache/packet roots | containment cannot be proven |
| Diagnose | none | never refused merely because state is dirty; reports read-only |

Every mutation service accepts an injected clock in tests and uses the real current UTC
time in production. The client never supplies a trusted `createdAt`, `resolvedAt`, or
`acceptedAt` for a live local act; imported source times are provenance, not authority.

### 19.2 Closed Shore error table

The Shore contract MUST define a closed code union with these meanings:

| Code | Meaning | Typical safe action |
|---|---|---|
| `SH001` | invalid Shore record/schema/cross-field shape | correct or reject the input |
| `SH002` | digest, ID, seal, canonical-order, or signature-integrity mismatch | obtain an untampered artifact |
| `SH003` | corpus grant invalid, unavailable, or revoked | select/create a valid grant |
| `SH004` | source blob/path/span/evidence/proposition join failed | restore history or create new evidence/reading |
| `SH005` | packet construction, approval, egress-policy, or cleanup failure | inspect preview/policy; retry only after correction |
| `SH006` | judge unavailable, malformed, out of scope, timed out, or abstained | use recorded/no judge or correct adapter |
| `SH007` | scorer, candidate, statement, presentation, Sprint, or publication failure | inspect failed invariant; no reading was published |
| `SH008` | resolver draft/resolution/correction/evidence-challenge scope failure | correct the resolver response |
| `SH009` | review pack/bundle/signature/import failure | reject and request a valid file |
| `SH010` | Renown transition stale/invalid or acceptance failed | refresh preview; inspect derived corpus |
| `SH011` | Shore Writ store dirty, collision, commit, partial-write, or recovery-required | run read-only doctor and inspect history |
| `SH012` | legacy artifact unsupported, unsafe, ambiguous, or invalid | export recognized JSON or inspect fixture |
| `SH013` | local HTTP binding, Host, Origin, token, CSRF, CSP, or request-security failure | use the locally opened authenticated page |
| `SH014` | configured resource limit exceeded | narrow the grant/input or explicitly raise limit |
| `SH015` | state/schema/database written by newer incompatible code | upgrade Shore; do not downgrade-write |
| `SH101` | unexpected dependency/OS failure preserving the owning cause | inspect cause; verify whether a durable write occurred |

Errors crossing from Writ (`WR*`), Sprint (`SP*`), Renown (`RN*`/`RX*`/`RI*`),
SQLite (`SQ*`), kernel, or Harkness retain the original code as `causeCode`. The Shore
error is context, not erasure of ownership.

Every error envelope includes:

```ts
interface ShoreIssue {
  readonly code: ShoreCode;
  readonly causeCode: string | null;
  readonly operation: NonEmpty;
  readonly recordId: string | null;
  readonly path: readonly (string | number)[];
  readonly message: NonEmpty;
  readonly durableWrite: "none" | "complete" | "possible-partial";
  readonly nextAction: NonEmpty;
}
```

The HTTP layer chooses status codes without changing these semantics. Hostile requests
may receive a deliberately less detailed public message while the local diagnostic
record retains the non-sensitive invariant context.

## 20. Human acceptance walkthrough

This is the non-developer sign-off ritual. It is deliberately concrete: the owner
should be able to observe every central promise without reading TypeScript.

### 20.1 Consent and boundary

1. Create two desks with memorable secret sentences and select only one.
2. Ask Shore to show what it will read. Confirm only the selected committed sentence is
   present and the unselected/unsaved sentences are absent.
3. Confirm the screen says advisory containment on macOS/current local execution.
4. Create the grant, then change the live desk definition. Confirm the old grant still
   reproduces its old rule and snapshot.
5. Revoke the grant. Confirm a new read is refused, an old sealed reading still opens,
   and the explanation does not promise historical erasure.

What this proves that the previous stack could not: Writ now supplies a sanctioned,
historic, exact reading boundary instead of forcing Shore to trust current files or
call Git itself.

### 20.2 Evidence and inference

1. Open one claim's evidence.
2. Confirm the exact excerpt, supporting/contradicting/limiting relation, date, and
   source location are visible locally.
3. Confirm “what Shore could not see” is equally visible.
4. Inspect the model packet. Confirm it contains the chosen excerpts and evidence IDs,
   but no home directory or repository path.
5. Alter one source join in a test copy. Confirm Shore refuses to publish rather than
   silently dropping the evidence.

What this proves that the previous stack could not: model wording is grounded in a
deterministic evidence ledger and explicit coverage boundary.

### 20.3 Seal and retry

1. Generate a reading with a recorded judge.
2. Confirm three strongest anchors lead and the remaining order is stable across
   reloads.
3. Reveal one bet and confirm it is described as Shore's wager on agreement, separate
   from support strength.
4. Force a Sprint step to block, then resume successfully.
5. Inspect history and confirm both blocked and successful attempts remain, while a
   previously passed step ran only once.
6. Change one prompt/evidence/score/time field in a test file and confirm the seal fails.

What this proves that the previous stack could not: publication is reproducible and a
retry no longer has to choose between working and preserving history.

### 20.4 Correction and other readers

1. Answer one claim `partly`, change its wording, leave a note, reload, and confirm all
   state returns.
2. Switch readers and confirm the second reader sees none of the first reader's draft as
   their own.
3. Submit the answer and confirm the original claim remains unchanged beside it.
4. Confirm the correction says “proposal only.”
5. As the subject, preview and accept it; confirm Renown history now shows the exact
   transition and the original version.
6. Export a default review file, inspect its bytes, and confirm no quotation/path is
   hidden in it.
7. Import a tampered response and confirm nothing is written; import the valid response
   twice and confirm only one set of resolutions exists.
8. Confirm an unsigned response says authorship unverified.

What this proves that the previous stack could not: disagreement is durable and
resolver-specific, while only an explicit subject act changes canonical meaning.

### 20.5 Change over time

1. Add newly authorized contradictory evidence and create a later reading.
2. Confirm the old reading is unchanged and the queue separately says evidence changed,
   Shore changed its bet, or the person may have changed.
3. Resolve a prior discriminating prediction against the new evidence.
4. Inspect calibration; confirm `partly`, `unclear`, legacy statements, and small bins
   are not presented as accuracy.
5. Confirm no accepted claim changed a rule, memory practice, or automated behavior.

What this proves that the previous stack could not: Shore can learn longitudinally
without rewriting history or quietly becoming a behavioral authority.

### 20.6 Final owner questions

The owner should answer **yes** to all of these before activation:

- Can I identify exactly which material Shore was allowed to see?
- Can I see the exact evidence for and against a claim?
- Can I tell observation from interpretation and support from probability?
- Can I reproduce why this reading has this seal?
- Can I see every failed and retried execution attempt?
- Can I disagree without erasing the original claim?
- Can another reader disagree without becoming authoritative over me?
- Can I tell whether a file is merely intact or cryptographically attributed to a key?
- Can I see what Shore does not know?
- Can I see whether Shore changed, the proposition changed, or I may have changed?
- Can I revoke future use without being misled about erasure?
- Can I verify that no observation became policy or action automatically?
- Can a clean machine build and prove the same system from one activated stack commit?

## 21. Glossary for a non-developer

**Artifact** — a file or record produced or read by the system.

**Canonical** — there is one official byte representation, so two implementations do
not disagree about what was signed or hashed.

**Content-addressed** — named by a fingerprint of its contents rather than an arbitrary
database number.

**Corpus grant** — the dated permission that defines the complete material Shore may
use for one line of inquiry.

**Desk** — Writ's named, rule-defined view of committed files. A desk describes; by
itself it grants no authority.

**Digest / hash** — a fixed-length fingerprint used to detect change. It does not prove
who created the bytes.

**Evidence join** — proof that an evidence record still points to the exact bytes,
path, blob, and granted snapshot it claims.

**Fleet activation** — the guarded process that proves a clean stack commit and its
consumer artifacts belong together before making them current.

**Frozen manifest** — Sprint's complete, immutable description of what will run and
under which deterministic/judgmental dependencies.

**Grant revocation** — an append-only event preventing future use of a grant. It is not
a retroactive eraser.

**Identity transition** — a Renown-owned change in a proposition's meaning or handle
history, such as clarification, narrowing, rename, split, or merge.

**Invocation** — one occasion on which Sprint starts or resumes a frozen run.

**Attempt** — one execution of one Sprint step during an invocation.

**Judgment** — model/human interpretation that can phrase, challenge, or subtract, but
cannot grant authority or override deterministic failure.

**Portable verification** — checking a file's schema/digests without having the private
source corpus. It is weaker than full source reproduction and is labeled as such.

**Proposition** — a versioned claim whose meaning has a stable Renown handle.

**Resolution** — one resolver's dated response to one sealed claim.

**Seal** — the SHA-256 fingerprint covering the complete reading body.

**Support strength** — deterministic evidence breadth/persistence/coverage minus
contradiction/limitation. It is not a probability.

**Bet** — Shore's bounded probabilistic forecast that a resolver will agree. It is the
only value used for Brier calibration.

**Brier score** — the mean squared distance between a probability and a binary outcome;
used here only for resolver agreement, never metaphysical truth.

**Advisory containment** — application-level scoping and tests without an OS guarantee
that no process can escape. Native containment requires the later Linux broker.

## 22. Final contractual outcome

The work in this document closes a precise gap in SOVERAIN. The current stack can
represent rules, desks, evidence-like annotations, versioned meanings, and guarded
processes, but it cannot yet compose them into a fully ratified personal reading that
is historic, retryable, correctable, portable, and longitudinal without product-local
workarounds.

After this contract is implemented and activated, Shore can truthfully answer six
questions:

1. **What did you see?** — exact authorized desk snapshots and byte spans.
2. **What did you infer?** — immutable, falsifiable propositions with contradictions.
3. **What did you bet?** — a bounded, versioned probability distinct from support.
4. **How was I corrected?** — resolver-specific append-only responses and explicit
   subject-owned identity transitions.
5. **What can you still not know?** — coverage, abstention, unscored ambiguity, and
   advisory enforcement shown rather than hidden.
6. **What changed?** — separate histories for evidence, model interpretation,
   proposition meaning, resolver response, prediction outcome, and possible human
   change.

That is the product boundary: not a container of the self, but a contestable shoreline
between authorized evidence and revisable judgment.
