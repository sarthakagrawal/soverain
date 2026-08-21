# Recursive subagent delegation

Recursive delegation is an opt-in feature. The harness ships with it disabled.
When enabled, a running subagent may delegate part of its own task, but every
child coordinate must be no greater than the parent's and delegation depth must
strictly decrease.

## Enable the user setting

After running the normal subagent initializer, add this one property to the
ignored root `.subagent-config.json`:

```json
{
  "db_path": "/absolute/path/to/subagent_tasks.sqlite",
  "repo_root": "/absolute/path/to/the/repository",
  "delegation": {
    "mode": "narrowing-only",
    "max_depth": 2,
    "max_children_per_task": 2
  }
}
```

Removing `delegation` or setting `mode` to `disabled` restores the default.
The setting is copied into new worktrees; changing it does not widen an already
issued task envelope.

## Give the parent an envelope

The top-level `TaskRequest` must contain `execution_envelope`:

```json
{
  "schema": "subagent/execution-envelope@1",
  "scope": {
    "read": ["packages/example", "specs/contracts"],
    "write": ["packages/example/src"]
  },
  "responsibilities": ["implement theme", "test theme"],
  "compute": {
    "ability_level": 4,
    "reasoning_level": 4,
    "max_context_tokens": 100000,
    "max_parallelism": 2
  },
  "spend": {
    "max_tokens": 80000,
    "max_cost_microusd": 2000000,
    "max_runtime_ms": 3600000
  },
  "delegation": {
    "remaining_depth": 2,
    "max_children": 2
  }
}
```

Ability and reasoning levels are launcher-defined non-negative ordinals. A
child may use the same or a lower level but never a higher one. Context,
parallelism, and every spend ceiling follow the same rule. Sibling reservations
plus observed parent usage may not exceed the parent's budget.

## Delegate

The parent commits its current work so its worktree is clean, creates a child
`TaskRequest` whose subtask names are responsibility IDs in the child envelope,
then runs:

```sh
bun subagent/developer-commands/delegate-task.ts --input child-task.json
```

The command loads the parent identity and envelope from the shared database,
validates the child, emits a content-addressed manifest, creates a distinct
worktree at the parent's current commit, runs the child, and merges a successful
child branch back into the parent worktree. Failed or conflicting child
worktrees remain available for inspection.

## Enforcement boundary

This implementation enforces closed manifests, path/responsibility subset
checks, compute/spend ceilings, aggregate reservations, child count, runtime,
and delegation depth in the harness. Until native Harkness/Landlock launching
is available, it remains `enforcement: "advisory"`: a Git worktree isolates
change history but is not an operating-system sandbox, and the current model
adapter cannot independently meter token or monetary spend while it runs.
