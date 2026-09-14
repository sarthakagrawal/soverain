Verdict: **return**.

The receipt seam now works across core, human, JSON, fallback, and alias routes. Blocking issues remain: nested exclusions overgrant denied children, while accepted exact and lexical forms undergrant creation.

Files committed:

- [sol-review-4.rn](/Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x4-empty-subtree-grant/dialectic/review/x4-empty-subtree-grant/sol-review-4.rn)
- [portrait observation](/Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x4-empty-subtree-grant/portraits/observations/2026-09-10-1030-gpt-5-6-sol-eng-x4-empty-subtree-grant-sol-4.rn)
- [Renown agent log](/Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x4-empty-subtree-grant/renown-agent-logs/2026-09-10-1030-gpt-5-6-sol-eng-x4-empty-subtree-grant-sol-4.rn)

Key command results:

- Staged tests: exit 0, 30 passed.
- TypeScript: exit 0.
- Human and JSON grounding: exits 0.
- Matrix and width audits: exits 0; blockers reproduced.
- Canonical tests: exit 0, 13 passed.
- Mutation tests: exit 1 as expected, 12 failures; restored byte-for-byte.
- Engineer and reviewer Renown checks: exits 0, zero DD001.
- Quotation attestation: exit 0.
- Commit: exit 0.

Commit: `9571cd60ad50f7e1311d5b6b1de5a174a7e6882c`

Worktree is clean; nothing was pushed.