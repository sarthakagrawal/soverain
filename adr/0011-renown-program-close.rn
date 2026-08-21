# ADR-0011: Wave R4 — demo corpus, verified docs, final sweep, and the renown program close

## Status

accepted

> Authored 2026-08-14 during the R3 epoch under the pipelined-authoring
> precedent (the R3 packet was authored during the R2 fan-in): new untracked
> files only, no tracked-file edits, no commits. The orchestrator flips this
> Status to `accepted`, folds `specs/contracts/r4-dag-draft.md` into
> architecture.md as §2.7, and commits all three together `[ADR-0011]` at R4
> entry (after the R3 gate closes).

## Context

Wave R4 is the program's integration-and-close wave (approved plan lines 72–73,
129–133; implementation-plan §3 Phase 6): a demo corpus exercising all four R2
extensions plus the R3 write-time surface end to end; a user guide + envelope
reference + misconception doc verified against shipped behavior; a final
program-wide fuzz/property sweep; and the identity-audit numbers **published
exactly as far as receipts support them** (implementation-plan §1.3 — the rule
this whole program has been building toward). Per the milestone-entry protocol
(architecture.md §2.2, ADR-0005…0010 pattern), the binding contract is
`specs/contracts/r4-interfaces.md` and the 3-task DAG is architecture.md §2.7.
Executors implement pins verbatim; all R4 guarded-surface commits cite
`[ADR-0011]`.

R4 creates **no packages, no products, and no npm dependencies** — the wave is
corpus + docs + conformance, driven entirely through frozen envelopes and
public verbs. It is also the first wave whose tasks write **zero** lines under
`packages/**` or `products/**`.

## Decision

1. **`specs/contracts/r4-interfaces.md` is the binding public-interface contract
   for Wave R4.** It consumes m1/m2/r1/r2/r3 without amending anything; no R4
   task edits any existing file; the wave lands only new files under the r4
   §0.4 single-writer table (`conformance/renown-e2e/`,
   `conformance/fixtures/renown-e2e/`, `renown/docs/`,
   `checkpoints/renown-demo.sh`, `conformance/node-smoke-r4.mjs`).

2. **Two approved-plan discrepancies are superseded** (both pre-dated by their
   own resolution evidence):
   - **The program demo is `checkpoints/renown-demo.sh`.** The plan's line-130
     advisory name "r4-demo.sh" conflicts with the plan's own line-91
     verification clause ("`checkpoints/renown-demo.sh` from clean checkout");
     the completion plan (plans/renown-completion.md Phases 7–8) ruled for
     `renown-demo.sh`. The close-out demo carries the program's name, not a
     wave number. No `r4-demo.sh` will ever exist.
   - **R4's guarded-path tag is `[ADR-0011]`.** The plan's line-130/133 ADR map
     ("ADR-0010 — R4: demo freeze + close-out") predates the 2026-08-13
     consumption of ADR-0009 by the conditioned H11 safety claim; ADR-0010's
     own numbering note shifted R3→0010 and R4→0011. The advisory
     "`demo-corpus-expected.json [ADR-0010]`" freeze tag reads `[ADR-0011]`.

3. **Demo-corpus governance.**
   `conformance/fixtures/renown-e2e/demo-corpus-expected.json`
   (`renown-e2e-expected/1`) **freezes on the first green run** of the
   demo-corpus suite under `[ADR-0011]` (the r2 oracle-expected pattern),
   after the r4 §1.6 self-checks pass — never before. The corpus itself is a
   tdd-authored two-stage overlay fixture with programmatically staged git
   history (pinned committer/dates — byte-reproducible commits). The
   **normalization rule** is closed (r4 §1.4.1): temp corpus root / temp home /
   step-created temp paths → the literals `<corpusRoot>`/`<home>`/`<tmp>`;
   `generatedAt`/`servedAt` values → `"<timestamp>"`; **nothing else** — no
   sorting (upstream orderings are contract-pinned; a reorder is a real
   regression), no float rounding (summation orders are pinned upstream; a
   platform float divergence is an upstream defect, never a normalizer patch).
   Regenerating a committed expectation is a new-ADR event; the R4 gate diffs a
   fresh regeneration against the committed bytes.

4. **The doc-claims mechanism.** Every normative claim in
   `renown/docs/guide.md` and `renown/docs/misconceptions.md` carries an inline
   machine-checkable marker `(claim <ID>)` (pinned grammar, r4 §2.2), extracted
   and executed by `conformance/renown-e2e/doc-claims.ts` **against the shipped
   CLI and servers via subprocess** — never package internals. The coverage law
   is a bijection: extracted ids = registered checkers = the claims-appendix
   table, with the r4 §2.3 floor (23 pinned claims) mandatory. The misconception
   doc is the nine renown-spec §13.3 bullets, each *demonstrated* against actual
   behavior (the naive expectation executed and shown wrong). Prose may be
   reworded freely; markers + meanings bind. Placement adjudication: the checker
   lives in `conformance/renown-e2e/` (executables belong to conformance and
   ride its CI path), not beside the markdown as the advisory sketched;
   `renown/docs/` holds only published documents and the audit artifact.

5. **The audit publication rule (implementation-plan §1.3, operationalized).**
   The published artifact is `renown/docs/identity-audit.json`
   (`renown-audit-publication/1`), computed then frozen by the final-sweep task
   `[ADR-0011]`. Three mechanical laws (r4 §3.2): **provenance closure** (every
   published number is a field of the frozen `renown-entities-audit/1` envelope
   over the demo corpus, or a strict receipt-line count — no metric the frozen
   audit surface does not compute); **null with reason** (any unsupported
   metric publishes `null` + a machine-readable reason; the repo's own corpus
   is pinned `null` with the recorded out-of-scope reason — repo-level
   `entities/` adoption stays a D-gate decision; nothing defaults to 0, and
   ADR-0010's 0-of-0 ruling stands and cannot arise on this corpus, which has
   occurrences by construction); **reproducibility** (the artifact
   byte-reproduces under regeneration, and its embedded audit envelope
   byte-equals the frozen expectation's `audit-informed` step — the two frozen
   artifacts can never disagree). `informedUseRate` becomes non-null **only**
   via real receipts written by the R3 channels driven over the corpus
   (ADR-0010 decision 5 unchanged); the strict-writer cross-check (R2 gate
   RECORD finding A2) is a standing e2e assertion: strict-profile line counts
   must equal the audit's permissive-reader count. The claim statement is
   pinned in its conditional §1.3 form and scoped `demo-corpus`.

6. **The final-sweep scope.** A program-wide **re-run of every seeded
   generative suite** with the committed seeds consumed verbatim (r4 §3.1):
   grammar fuzz (seeds 20260812/424243/971131; deep 10⁵ via
   `RENOWN_FUZZ_DEEP=1`), the ts-scanner differential oracle (seeds
   20260813/424242/271828 via `RENOWN_ORACLE_SEED`; `RENOWN_ORACLE_DEEP=1`
   deep runs keep their flags-not-fails triage semantics), the algebra
   both-engine differ (seeds 11/23/37/53/71 — no deeper tier exists, recorded),
   the G13/G14 property suites, and the MCP malformed-frame fuzz +
   session-script property (`RENOWN_MCP_DEEP=1`; seeds from the R3-committed
   `session-seeds.json`, cited by file, never by literal). One new env flag,
   `RENOWN_SWEEP_DEEP=1`, fans the three deep flags out to the child suites;
   the demo runs the sweep deep by default. No new seeds, no new generators —
   the close wave verifies, it does not expand.

7. **Execution shape: three sequential `dispatch-task.ts` runs**, never one
   orchestrate epoch (the completion plan's Phase-8 ruling: a strict #1→#2→#3
   chain under the still-open dependency-dispatch hole). Each dispatch
   `--auto-merge --model claude-sonnet-5 --timeout-min 60`, gated on the
   predecessor's verified merge + full conformance + frozen-artifact commit;
   request JSONs committed to `specs/requests/r4/` before dispatch (DECISIONS
   2026-08-14 standing practice). The delegation-link ritual grows to **seven
   links** (adds `renown-profiles-code` — the demo and sweep drive
   `--profiles code` and code-host verbs through the router; the DECISIONS
   2026-08-14 clean-clone ritual already names it) and rides every TaskRequest's
   instructions block verbatim.

8. **Frozen-artifact posture.** Intended changes to existing frozen goldens:
   **none** — the full R3-close suite stays green under every R4 task, and R4
   writes no package source. New frozen artifacts under this ADR: the r4 §5.1
   corpus fixture inputs (tdd-authored), `demo-corpus-expected.json`,
   `renown/docs/identity-audit.json`, and at R4 close the r4 §6 set
   (`renown-e2e-expected/1`, `renown-audit-publication/1`, the step catalog,
   the claim-marker grammar + floor, `RENOWN_SWEEP_DEEP`, the demo step law +
   `RENOWN CHECK-IN: PASS` line, the node-smoke checks). **At R4 close the
   program's entire envelope corpus is closed** — every later change to any
   frozen renown surface is a new-ADR event under architecture.md §5, with no
   next wave to absorb it.

9. **Checkpoints and close-out.** C5 (final sign-off: demo corpus + audit
   numbers) is **queued, never blocking** — the recorded one-shot deviation
   (DECISIONS 2026-08-14) extends to C5 exactly as it did to C3/C4: the
   publication ships with `review: { checkpoint: "C5", status: "queued" }`, and
   a C5-driven change to the published claim = a new ADR. The R4 close delivers
   `renown/HANDOFF.md` via the human-handoff role, carrying C3 (drive the
   packaged vsix by hand), C4 (judge prompt + drift vocabulary +
   reference-adapter pin review; artifact paths per DECISIONS 2026-08-14), and
   C5 (this artifact + the demo). Program-close bookkeeping (after the gate):
   DEVELOPMENT_PLAN renown-program tick + changelog line, dev_status rewrite,
   DECISIONS close entries, memory update (including retiring the stale
   "Opus executes" note in favor of the recorded per-program policy), and a
   PMR via the pmr-analyst role if any user correction occurred during the
   program — else a recorded skip-with-reason.

## Consequences

- R4 TaskRequests cite their r4 contract sections in `subagent_context`; every
  guarded commit (`conformance/fixtures/**`) and both frozen-artifact commits
  carry `[ADR-0011]`.
- The R4 gate (architecture.md §2.7 checklist): full tree green + `bunx tsc -b
  --force` + the clean-clone demo batch **m1–m4 + r1 + r2 + r3 + renown** all
  green + Fable merge-gate review with the pinned checklist — audit-number
  honesty vs §1.3 (regeneration ≡ artifact ≡ expectation; nulls carry reasons;
  no metric beyond receipts), doc-claims coverage bijection (every published
  claim executed; floor complete), freeze integrity (both artifacts committed
  `[ADR-0011]`, byte-stable under re-run), program-wide golden non-churn
  (clean `git status` over `conformance/fixtures/**` after the full batch — a
  gate ritual, never a suite assertion), demo content law (catalog complete,
  PASS line), claims-appendix ≡ inline markers.
- After the gate: the r4 §6 freeze, the identity-audit numbers published as
  frozen, the C3/C4/C5 handoff doc, and the program-close bookkeeping of
  decision 9. The renown program ends with every claim it makes either
  machine-checked (doc-claims), frozen (envelopes/goldens), or measured and
  scoped (the audit publication) — and with its one strong claim stated
  exactly as far as the receipts carry it.

## References

ADR-0003 §2 (dependency law — zero additions this wave) · ADR-0007 (frozen
router; the seams R4 drives) · ADR-0008 / r2-interfaces §2.5 (audit honesty),
§2.7 (receipts), §7.8 (envelope freeze) · ADR-0009 (conditioned claims — the
publication's form) · ADR-0010 (R3 surface; decision 5 receipts; the 0-of-0
ruling; the 0011 reservation) · `renown/renown-implementation-plan.md` §1.3
(the publication rule), §3 Phase 6, §6 (C5) · approved plan
`implement-users-atlantic-01-dev-soverain-lexical-token.md` lines 72–73,
91, 129–133 (advisory R4; two supersessions herein) ·
`plans/renown-completion.md` Phases 7–9 (rulings encoded here) ·
`specs/normative/renown-spec-1.0.md` §13.3 (misconceptions) · DECISIONS.md
2026-08-14 entries (request-JSON practice; C-checkpoint queueing; clean-clone
ritual; R2 gate RECORD findings A2/A4).
