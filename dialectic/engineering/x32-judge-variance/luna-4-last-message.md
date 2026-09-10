Implemented the fourth-round repair.

Files:

- [x32-judge-variance.test.ts](/Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x32-judge-variance/dialectic/engineering/x32-judge-variance/packages/dialectic-core/test/x32-judge-variance.test.ts)
- [report.rn](/Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x32-judge-variance/dialectic/engineering/x32-judge-variance/report.rn)
- [observation](/Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x32-judge-variance/portraits/observations/2026-09-10-1013-gpt-5-6-luna-eng-x32-judge-variance-luna-4.rn)
- [renown log](/Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x32-judge-variance/renown-agent-logs/2026-09-10-1013-gpt-5-6-luna-eng-x32-judge-variance-luna-4.rn)

Validation:

- Targeted tests: exit 0; 4 passed.
- Expected-answer deletion mutation: exit 1 as required; restored hash exact.
- Full overlay: exit 0; 82 tests, 12 files, 319 assertions.
- Typecheck, Renown checks, units, quotation grep/attestation: exit 0.
- Final tree clean; ledger-only commit contained only `report.rn`.

Commits:

- Substantive: `c18ea475060b98a29a14579dae9b8aa119cf72a4`
- Final ledger-only tip: `f42b585a455ffa44e64555fe856b3e50df2d62e0`