# Renown program — human handoff

The renown deep-build program (R0–R4) is complete in code. Three human
checkpoints were **queued, never blocked on**, per the one-shot completion
ruling. This document is what a human needs to discharge them.

Nothing here is urgent and nothing is broken. Each checkpoint is a review of
work that already passes its machine gates.

---

## C3 — packaged VS Code extension, manual smoke

**Why a human:** the extension can only be exercised by a person driving a real
VS Code window. Everything testable without a GUI is already covered by
`products/renown-vscode/test/`.

**Steps**

1. Build the vsix: `cd products/renown-vscode && bunx vsce package` (the
   `.vscodeignore` is cargo-trimmed, so the vsix should stay small).
2. Install it into a scratch VS Code profile:
   `code --profile renown-smoke --install-extension <file>.vsix`.
3. Open a corpus with renown annotations — `conformance/fixtures/renown-e2e/corpus/stage-1/`
   is a good one (copy it somewhere writable first).
4. Check, in order:
   - the extension activates without an error toast;
   - diagnostics appear on annotated documents;
   - completion at a handle occurrence offers the active definition;
   - accepting a completion writes a receipt (`.renown/receipts/lsp.jsonl` gains a line);
   - the audit status bar shows a real percentage, **not `NaN%`** (this was the
     R3 gate's one AMEND — it was fixed, and this is the confirmation);
   - the card preview panel renders.

**Known honest limitation to expect:** under the packaged Node-runtime fallback,
degradation may surface at server start via the transitive `node:sqlite` import.
If the server fails to start in the packaged install, that is the known path —
record what you see rather than treating it as a new defect.

---

## C4 — judge prompt, drift vocabulary, and adapter pin review

**Why a human:** these are editorial and modelling judgments, not correctness
properties. The machine can only check that they are internally consistent.

**What to review**

1. `packages/renown-identity/prompts/judge-card-diff.md` — the prompt the judge
   runs. Does it ask for what the §2.4.4 output grammar actually validates?
2. The drift vocabulary (`conformance/fixtures/renown-identity/drift-vocabulary.json`
   and r2 §2.8) — are the drift kinds the right carving of the space?
3. The adapter pin — `char-ngram` is a deliberately simple reference adapter.
   Confirm the pin is acceptable as the shipped default, and that its identity
   stamping (r2 §4.3.5) is what you want users to see.

**Note:** CI never invokes a model. The judge runs the recorded provider with
committed fixtures; `RENOWN_JUDGE` is the interlock and is never set by any
suite, harness, or demo.

---

## C5 — final sign-off on the demo and the published audit numbers

**Why a human:** this is the program's published claim about itself. It should
not be signed off by the thing that produced it.

**Steps**

1. Run the program demo from a clean clone:

   ```sh
   bun install && bunx tsc -b --force
   # then the seven delegation links (the demo prints the exact ritual if any is missing)
   bash checkpoints/renown-demo.sh
   ```

   It must end with the pinned line `RENOWN CHECK-IN: PASS`.

2. Read `renown/docs/identity-audit.json` and decide whether you accept the
   claim as stated. The numbers, for orientation:

   | Field | Value |
   |---|---|
   | `claim.informedUseRate` | **0.1875** (3 informed of 16 level-0 occurrences) |
   | `channels` | `{lsp: 1, mcp: 3}` — strict receipt line counts |
   | `audit.receipts` | `{records: 4, malformed: 0, files: 2}` |
   | `claim.scope` | `demo-corpus` — **not** the repository's own corpus |
   | `repoCorpus.informedUseRate` | `null`, with a machine-readable reason |
   | `unsupported` | `[]` |

3. The three honesty laws the artifact is built to satisfy, so you can check
   them rather than trust them:
   - **Provenance closure** — every number is either a field of the frozen
     `audit-informed` envelope or a strict receipt-line count. Nothing is
     computed for publication.
   - **Null with reason** — anything unsupported publishes `null` plus a reason.
     Nothing defaults to 0.
   - **Reproducibility** — a fresh regeneration byte-reproduces the artifact.

**A C5-driven change to the published claim is a new ADR**, not an edit.

---

## What the numbers do and do not say

The claim is deliberately narrow, and it is worth being clear about its limits
before signing anything:

- It is **measured over one demo corpus**, not over the repository and not in
  general. `repoCorpus` publishes `null` on purpose.
- `0.1875` is an **informed-use rate**: the fraction of handle occurrences that a
  receipt shows a tool actually served a definition for. A low number is not a
  defect — it reflects that the drive informs a strict subset by construction,
  which is what makes the honesty demonstration meaningful. A rate of 0 or 1
  would have gutted it.
- "Strict within `(handle, identity-class, informed use)`" is the whole scope of
  the claim. Outside that triple, nothing is asserted.
- The four residuals are named in the artifact and are not resolved by it:
  `display-is-not-comprehension`, `world-drift`, `raw-uses`,
  `measured-not-assumed`.

---

## Provenance of this wave (read before reviewing)

Wave R4 ran under a recorded deviation: the tdd author path used the
**tdd-developer role on Opus** rather than Fable, because Fable capacity was
exhausted. The final merge-gate review was held for Fable precisely so this
wave's output is not self-certified.

`renown/R4-ATTRIBUTION.md` records, per artifact, who authored it and the command
that re-derives it, plus an explicit "what the gate must re-prove" list. If you
are reviewing this wave, start there rather than here.

Twelve author-path amendments were made before and during dispatch, each
adjudicated against source or live measurement; `DECISIONS.md` carries the full
reasoning for each. The two most consequential were caught *before* they could
mislead anyone: a pinned step that passed vacuously while proving nothing, and a
regeneration clause that would have published an audit taken from a shorter run
than the demo actually performs.
