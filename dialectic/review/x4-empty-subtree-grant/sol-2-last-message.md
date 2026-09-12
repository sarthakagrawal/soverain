Verdict: **return** with four blocking findings:

- `granted`/`materialized` are dropped across `ground()` and then incorrectly aliased.
- Write exclusions still erase safe canonical subtrees.
- Nested admitted prefixes disappear.
- Dot-segment paths can become write roots.

Files written:

- [sol-review-2.rn](/Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x4-empty-subtree-grant/dialectic/review/x4-empty-subtree-grant/sol-review-2.rn)
- [portrait observation](/Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x4-empty-subtree-grant/portraits/observations/2026-09-09-0600-gpt-5-6-sol-eng-x4-empty-subtree-grant-sol-2.rn)
- [Renown agent log](/Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x4-empty-subtree-grant/renown-agent-logs/2026-09-09-0600-gpt-5-6-sol-eng-x4-empty-subtree-grant-sol-2.rn)

Key command results:

- Focused tests: exit 0, 19 passed.
- TypeScript: exit 0.
- Real-corpus module: exit 0.
- Four blocking probes: exit 1 as recorded.
- Mutation tests: exit 1, four failures; restored checksum matched.
- Final engineer and reviewer Renown checks/units: exit 0, zero DD001.
- Quote attestation: exit 0, 2/2 attested.

Commit: `747465b2ff0d2a9e19b3113aea1966a9da2717a7`

The three pre-existing untracked sidecars remain untouched.