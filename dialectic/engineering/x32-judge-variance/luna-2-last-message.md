Implemented and committed the X32 second-round repair.

- Corpus digest now includes question and expected-answer bytes; mutation test added.
- Approval proposal runs from `approvalWt`; single-run records are rejected.
- Patch whitespace and receipt records verified.
- Full overlay: 82 tests across 12 files, 317 assertions.
- Working tree is clean.

Files:

- [report.rn](/Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x32-judge-variance/dialectic/engineering/x32-judge-variance/report.rn)
- [observation](/Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x32-judge-variance/portraits/observations/2026-09-10-0801-gpt-5-6-luna-eng-x32-judge-variance-luna-2.rn)
- [agent log](/Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x32-judge-variance/renown-agent-logs/2026-09-10-0801-gpt-5-6-luna-eng-x32-judge-variance-luna-2.rn)

Key command exits: targeted tests 0; Renown checks 0; unit checks 0; `fleet attest` 0; typechecks 0; `git diff --check` 0. Initial sandboxed staging returned 128, then escalated staging succeeded with 0.

Commits:

- Draft: `3ff547e7f495a477eddd56dcc6609991739659c2`
- Final: `7c08d0a0dd4e2be3da0c69c4f36ff44df25d3953`