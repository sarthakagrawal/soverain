Verdict: **RETURN** — empty-subtree granting works, but exact plan coverage still fails.

Blocking findings:

- Valid literal subtree globs are silently dropped.
- Partial exclusions under-grant admitted sibling paths.
- Human CLI output omits `granted` and `materialized`.
- The report’s undefeated-invariant claim is false.

The core-normalization account and outside-grant proposal were verified as correct. R7 is confirmed: 13 canonical tests remain intact and six fixture diagnostics are byte-identical.

Files:

- [sol-review-3.rn](/Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x4-empty-subtree-grant/dialectic/review/x4-empty-subtree-grant/sol-review-3.rn)
- [portrait observation](/Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x4-empty-subtree-grant/portraits/observations/2026-09-10-0400-gpt-5-6-sol-eng-x4-empty-subtree-grant-sol-3.rn)
- [Renown agent log](/Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x4-empty-subtree-grant/renown-agent-logs/2026-09-10-0400-gpt-5-6-sol-eng-x4-empty-subtree-grant-sol-3.rn)

Key command results:

- Staged tests: exit 0, 26 passed.
- Typecheck: exit 0.
- Canonical package tests: exit 0, 58 passed.
- Real-corpus planner run: exit 0.
- Mutation test: exit 1 as expected, 8 failures; restored tests exit 0.
- Fixture parity: exit 0.
- Renown checks and final DD001 checks: all exit 0.
- First engineering commit: 10 DD001; final engineering commit: 0.
- Quotation attestation: exit 0, 2/2 attested.
- Final Git status: exit 0, clean.

Commit: `253862dd4ec5a736d6033dacf00e58a947ce0b0a`