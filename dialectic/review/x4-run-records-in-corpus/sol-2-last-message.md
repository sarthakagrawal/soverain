Verdict: `return`.

Two blockers:

- The real Gandhi corpus excludes no run records and still emits DD002.
- Prompt-named candidate `aec5540` retains one DD001; staged sibling `d0d3e8e` fixes it but is a different commit.

Files written:

- [sol-review-2.rn](/Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x4-run-records-in-corpus/dialectic/review/x4-run-records-in-corpus/sol-review-2.rn)
- [portrait observation](/Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x4-run-records-in-corpus/portraits/observations/2026-09-09-0600-gpt-5-6-sol-eng-x4-run-records-in-corpus-sol-2.rn)
- [Renown log](/Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x4-run-records-in-corpus/renown-agent-logs/2026-09-09-0600-gpt-5-6-sol-eng-x4-run-records-in-corpus-sol-2.rn)

Key command results:

- Tests: exit 0, 5 passed.
- Direct strict TypeScript check: exit 0.
- Real-corpus probe: exit 1, DD002 remains.
- Mutation test: exit 1 as expected; restoration digest matched.
- All final Renown checks and unit checks: exit 0.
- Quotation attestation: exit 0, 2/2 attested.
- Commit: exit 0.

Commit: `83aafe2595ff474506f9662a13eae73a0fe2ca81`

Pre-existing untracked handoff files were preserved.