# ADR-0002: Add test_content to SubtaskDefinition Schema

## Status

Accepted — amended 2026-07-05

Commit 18aa1c6 made `test_content` **optional** (schema `"test_content?": "string"`,
DB column `TEXT NOT NULL DEFAULT ''`), so test files can instead be pre-committed
to the repo before dispatch. The TDD intent is preserved by enforcement rather
than by the required field: at dispatch, pre-committed test files are backfilled
into the DB as canonical content, and the pre-commit hook
(`subagent/hooks/check-test-integrity.ts`) verifies byte-for-byte that the
subagent never modifies any test file with recorded canonical content. The
executor permission template also denies `Edit`/`Write` on `**/*.test.ts`.

## Context

The CLAUDE.md mandates test-driven development: tests must exist before implementation begins. Previously, `SubtaskDefinition.test_suite` was only a filename string, but nothing wrote actual test content into the worktree. Jules subagents had no test files to run against.

## Decision

Add `test_content: "string > 0"` to `SubtaskDefinition` in `schema.ts`. The orchestrator writes test files into the worktree before spawning Jules, ensuring tests exist before any implementation work begins.

Changes:
- `subagent/schema.ts` — add `test_content` field to `SubtaskDefinition`
- `subagent/db.ts` — add `test_content TEXT NOT NULL` column to subtasks table
- `subagent/repository.ts` — persist `test_content` in `insertTask()`
- `subagent/orchestrator-commands/dispatch-task.ts` — write test files to worktree
- `subagent/render-prompt.ts` — inform Jules that test files are pre-written

## Consequences

- All `TaskRequest` payloads must now include `test_content` for each subtask
- Existing test fixtures must be updated to include `test_content`
- The worktree contains ready-to-run test files from the moment Jules starts
- Jules is instructed to read (not write) test files, enforcing true TDD

## Affected Files

- `subagent/schema.ts`
- `subagent/db.ts`
- `subagent/repository.ts`
- `subagent/orchestrator-commands/dispatch-task.ts`
- `subagent/render-prompt.ts`
