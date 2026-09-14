# Gate verdicts — 2026-09-07, build/visa-manifest-security (t3/ADR-0051, v3/ADR-0052)

Two isolated Fable 5.1 merge gates under model policy v7 (ADR-0044), each in its own
fresh clone. Neither gated its own work; the orchestrator did not gate its subagents.
Both returned **APPROVE WITH AMENDMENTS**. Every amendment was applied in `d2fd2d5`,
whose commit message names them. Recorded here because the branch is unmerged and the
verdicts are the evidence for its state.

## Gate 1 — candidate `4e7a5a4`

**APPROVE WITH AMENDMENTS.** Baseline `cdd3962` 3274 pass / 12 skip / 10 fail (3296 tests
/ 260 files); candidate run 1 3313/12/11, run 2 3314/12/10 (3336 tests / 261 files).
`bunx tsc -b` exit 0 both ends. 10/10 renown files clean. Protected surfaces untouched;
both ADRs Proposed. 48 adversarial probes.

Four inputs the code wrongly accepted, all now closed in `d2fd2d5`:
a `ProtectedManifest` with a function inside `plan.decisions` passing `verifyManifest`;
a broker `workspace` carrying a function surviving into the manifest; a `metadataIn`
with 1,000,000 values passing `vint()`; a hand-built visa with a 1,000,000-character
`permission` passing `verifyVisa`.

Amendments: the `[ADR-0006]` citation; the ADR-0049 number collision; `canonicalJson`
stringifying functions and `undefined` alike; the uncapped term size; the validator's
false totality claim; the missing projection guard.

Every route into a vinted `Visa` — Proxy, poisoned prototype, getter, symbol key, class
instance, `__proto__`, array index, boundary — was closed, and the structural-rebuild
claim (that `vint()` evaluates and digests the REBUILT term, never the caller's object)
was verified rather than accepted.

## Gate 2 — candidate `547ab04`

**APPROVE WITH AMENDMENTS.** Targeted at the tip: harkness-core (all) + landlock-subset
+ the demo, 120 pass / 0 fail across 7 files; `bunx tsc -b` exit 0. Full suite not
re-run at the orchestrator's instruction, so its budget went to the adversarial pass.

Two inputs wrongly accepted, both now closed: a broker plan with an unreadable entry
(colliding with a different grant — the narrowing defect a third time, in the plan
rather than the universe), and an accessor-backed manifest that passed `verifyManifest`
and then presented a different plan on the next read.

It verified all six inverted tests in `design/recursive-types/demo/visa-provenance.test.ts`
against their pre-images and found none weakened; confirmed the `vint:` rename and the
VI014 cap; and confirmed that nothing in ADR-0052's language admits a function or
observes anything outside the supplied world.

Its sharpest call: the `index.ts` re-export was not needed at all, and citing ADR-0006 —
the ADR whose own text fixes the surface at "§1.1–§1.4 flat, and nothing else" — to
widen that surface under a Proposed ADR was an evasion in effect however candid in form.
The export was removed; the branch now touches no guarded path.

## The two flakes, resolved

`rulings > arbitrary surrounding documents preserve every other byte` — an unseeded
fast-check property in `products/svrn-vscode`. Gate 2 found the counterexample
(`["`","`"]`, seed −1318599135): a backtick before the record makes `recordsFromText`
return nothing and the helper dereferences `undefined`. Deterministic, pre-existing,
≈2.5%/run, zero harkness involvement. A latent svrn-vscode bug this branch does not touch.

`census absorption` in `fleet/` — fails only under full-suite load, passes 12/12 in
isolation at both ends, failed at BOTH ends in gate 2's clone, and reports
"Git blob … is unavailable". A concurrent-git-state artifact, not a regression.
