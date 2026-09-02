# Narrowing-only recursive delegation

Recursive delegation is an opt-in capability of the subagent harness. It is
disabled when the setting is absent, so existing dispatch behavior does not
change.

## Enable it

After running the harness initializer, edit the repository root's ignored
`.subagent-config.json`:

```json
{
  "db_path": "/absolute/repository/path/subagent_tasks.sqlite",
  "repo_root": "/absolute/repository/path",
  "delegation": {
    "mode": "narrowing-only"
  }
}
```

That one setting permits at most one child and one generation. Optional
`max_depth` and `max_children_per_task` properties raise or lower those global
ceilings. A copied worktree setting is informative only; authorization finds
the main checkout through Git's common directory and rereads the root setting,
so a child cannot widen it by redirecting its local config.

## Give a top-level task an envelope

An enabled repository does not grant every task ambient authority. A task that
may delegate must receive an `execution_envelope` in its `TaskRequest`:

```json
{
  "schema": "subagent/execution-envelope@1",
  "scope": {
    "read": ["packages/example", "packages/example/test"],
    "write": ["packages/example/src"]
  },
  "responsibilities": ["implementation"],
  "compute": {
    "ability_level": 2,
    "reasoning_level": 2,
    "max_context_tokens": 20000,
    "max_parallelism": 1
  },
  "spend": {
    "max_tokens": 10000,
    "max_cost_microusd": 1000000,
    "max_runtime_ms": 60000
  },
  "delegation": {
    "remaining_depth": 1,
    "max_children": 1
  }
}
```

The parent prompt contains its exact envelope and the delegation command. The
parent writes a complete child `TaskRequest` to `.task-delegation.json`. The
harness consumes that transient untracked file with:

```sh
bun subagent/developer-commands/delegate-task.ts --input .task-delegation.json
```

## Admission invariants

The child can keep or reduce ordinary authority but can never increase it:

- every child read/write root must be contained by the corresponding parent
  root;
- every child responsibility must already belong to the parent;
- ability, reasoning, context, parallelism, tokens, cost, and runtime cannot
  exceed the parent's values;
- remaining delegation depth must strictly decrease;
- global depth/child ceilings still apply;
- prior child reservations and any supplied parent-usage measurements count
  against the parent spend ceiling.

Admission is serialized in SQLite so concurrent child requests cannot both
claim the same remaining count or spend. A successful admission records the
parent ID, child ID, canonical parent/child envelope digests, effective user
setting, aggregate reservation, and a deterministic manifest digest.

The child branches from the clean parent branch in a separate worktree. Its
commit is verified before being merged into the parent worktree. Failed,
timed-out, conflicting, or completion-state-lie worktrees are preserved for
triage rather than silently discarded.

## Current enforcement boundary

The policy and admission decision are deterministic. The wall-clock runtime
cap is actively enforced. Filesystem scope, model/ability declarations, token
count, and monetary cost are not yet operating-system-contained or metered by
this harness; they are admission checks and provenance records. Therefore
every result reports `enforcement: "advisory"`. Native Harkness containment
and trusted provider telemetry are required before those dimensions can be
described as enforced.
