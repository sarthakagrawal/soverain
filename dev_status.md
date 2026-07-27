# dev_status

**As of:** 2026-07-27 · **Milestone:** M0 (bootstrap) — in progress · **Dogfood level:** D0 (entering)

## Where things stand

- Spec baseline committed (4 ordered commits: gitignore → renown/ move completion → design
  corpus → README rewrite). Working tree was 20+ untracked files; now clean.
- Subagent harness installed from the principality copy: `subagent/` in place,
  `core.hooksPath` set, task DB initialized, ADR machinery live (ADR-0003), dependency
  governance seeded (`dependency-registry.json`, 6 capability classes).
- Monorepo scaffold: workspaces `packages/* products/* conformance`; strict
  `tsconfig.base.json`; conformance fixture #1 (`rag-as-rule.{rn,md}`) committed.
- Remaining in M0: spec freeze (`specs/normative/` + ADR-0004 + CONFLICTS.md +
  find-tradeoffs record), dev_plan.md (project-planner, Fable), stream decomposition
  (system-architect, Fable), smoke dispatch (Opus 5 executor), `checkpoints/m0-demo.sh`.

## Check-in ritual

```sh
bash checkpoints/m0-demo.sh && cat dev_status.md
```

## Queues

- **Stack gaps:** none.
- **Locked tasks:** none (no dispatches yet).
- **Pending decisions:** none blocking; deferred list lives in DEVELOPMENT_PLAN.md.

## Metrics

- Packages: 0 implemented / 12 planned · Products: 0 / 5 · Conformance tests: 0 (fixture #1 staged)
- Dispatches: 0 · Locks: 0 · find-tradeoffs analyses: 27 (+1 planned: renown-1.0-freeze)
