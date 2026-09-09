Implemented and committed the second-round fixes:

- Exact per-run scope isolation.
- Shared standing write grants via `_shared.ts`.
- Symlink-escape rejection before writes.
- End-to-end CLI patch test.

Validation: 7 tests passed; typecheck, patch check, grounding, symlink probe, and Renown checks all exited 0. Working tree is clean.

Commit: `85067e425ca3c5c2e7d27797d4b509d5764db9a7`

Files:

- [scope-render.ts](/Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x3-scope-render/dialectic/engineering/x3-scope-render/packages/dialectic-core/src/scope-render.ts)
- [scope-render.test.ts](/Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x3-scope-render/dialectic/engineering/x3-scope-render/packages/dialectic-core/test/scope-render.test.ts)
- [report.rn](/Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x3-scope-render/dialectic/engineering/x3-scope-render/report.rn)
- [observation](/Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x3-scope-render/portraits/observations/2026-09-08-2140-gpt-5-6-luna-eng-x3-scope-render-luna-2.rn)
- [agent log](/Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x3-scope-render/renown-agent-logs/2026-09-08-2140-gpt-5-6-luna-eng-x3-scope-render-luna-2.rn)