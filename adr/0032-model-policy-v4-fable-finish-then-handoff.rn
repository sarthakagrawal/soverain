# ADR-0032: Model policy v4 — Fable's final two builds, then the standing ladder

## Status

Accepted (user directive 2026-08-20, superseding ADR-0029's allocation)

## Context

Policy v3 made Fable the engineer for all soverain2 work. The user then scoped
Fable's remaining involvement to two specific builds and set the standing
ladder that takes over afterward, plus sol's effort and subagent policy.

## Decision

**1 — Sol runs at maximum.** {<No hard ceiling applies to sol. `CODEX_REASONING_EFFORT` moves from `xhigh` to `max` for all specification jobs. ^decision ^sol-effort>}

**2 — Sol's own implementation subagents are an orchestrator-tuned parameter.** {<Sol may delegate implementation to codex subagents; the model strength for those subagents is set and experimented with by the orchestrator rather than fixed by policy, and each experiment records the setting used alongside its result so the choice becomes evidence-based rather than assumed. ^decision ^experiment>}

**3 — Fable's remaining scope is exactly two builds**, in this order:

- {<**(a) Provable separation.** Harkness scopes must be actually enforced, not merely described — the Phase 0 wall, applied to agent execution on this program's machines. Recorded constraint, not a choice: native enforcement (Landlock) exists only on Linux, so the enforced path is the soverain-hetzner box while macOS remains advisory and honestly labelled, per the standing 2026-07-27 ruling. "Provable" keeps its written definition: the escape-attempt battery per channel plus advisory-vs-enforced conformance parity. ^decision ^scope ^constraint>}
- {<**(b) The authorship loop.** The first working loop in which Sarthak writes philosophy, design, and ideas as renown in VS Code, and that writing directly and immediately affects implementation work — his `.rn` becomes demands, and demands become dispatched engineering, without him leaving the editor. This is the target flow itself, and it is the higher-value of the two. ^decision ^target-flow>}

{<When both land, Fable stops for the remainder of the program. If Fable capacity is exhausted before they land, they are finished on Opus 5 anyway — these two are completed regardless of tier. ^decision ^completion-guarantee>}

**4 — The standing ladder afterward.** {<Orchestration: Opus 5. Implementation: Sonnet 5. Fallback for implementation after Sonnet 5: Opus 4.8. Sonnet-5 is thereby UN-retired, reversing that clause of ADR-0029 — the retirement was a consequence of Fable-does-everything, and it lapses with it. ^decision ^ladder>}

## Consequences

- ADR-0029's "engineering = Fable" allocation is superseded; its other halves
  stand unchanged — Opus orchestrates, and sol's every request of the stack is
  still a written renown document.
- The two Fable builds are the program's current critical path; everything
  else queues behind them or runs on sol.
- {<Recorded honestly: (a) cannot deliver OS-enforced separation on macOS. Anything claiming otherwise would be false, and the honest deliverable is enforcement on Linux plus an advisory local path that says so. ^constraint ^honesty>}
- Reversal: user directive.
