# Plan — run Soverain on a Linux box so it improves itself

> How the development apparatus building Soverain becomes governed by, observed by, and
> improved through Soverain — with real teeth once it runs on Linux. This is the concrete
> realization of program requirement #4 (the AI agent uses the stack increasingly to do
> its own work; the stack monitors and tracks its own development) and of the dogfood
> ratchet D0–D5 already in `DEVELOPMENT_PLAN.md`.

## Why Linux is the unlock

The macOS dev host can only run Harkness **advisory** (cooperative checks; no containment):
Landlock, cgroup v2, pidfd, and `SO_PEERCRED` are Linux-only. On a Linux box the same
`GroundedScope.allows()` interface is backed by the **OS**, so the executors that write the
stack can be *physically* confined to their declared paths. That converts "the stack
watches its own construction" from advisory bookkeeping into an enforced trust boundary —
the difference between a logbook and a jail. Everything below works in advisory form on any
host today (after M3); the Linux box is what makes the self-governance real, and it is the
natural home for M12 (native `harkd` + Landlock launcher) rather than a throwaway Lima VM.

## Prerequisites (the substrate)

A Linux host (bare metal or a persistent VM), kernel ≥ 5.13 (Landlock ABI ≥ 1; ≥ 6.7 for
ABI 4 / full file coverage), cgroup v2 unified hierarchy, with:
bun 1.3+, node ≥ 24, rust/cargo (for M12), git, the `claude` CLI on PATH, and a local model
endpoint (LM Studio or equivalent) for Mesmer/Print/soverain-llm tissue. The repo clones as
today; `SOVERAIN_HOME` points at a real per-user home so the five primitive DBs
(`~/.renown`, `~/.harkness`, `~/.writ`, `~/.sprint`, `~/.memore`) persist across cycles.
**Self-protection boundary (non-negotiable, from README:29):** the harkness daemon can only
govern an agent whose scope *excludes* `~/.soverain` and `~/sva` — the box must be
configured so executor scopes never include the enforcement machinery, the audit DBs, the
frozen specs' lock manifest, or the harness itself.

## The self-hosting architecture (advisory now → native at M12)

The one structural change: the orchestrator stops spawning executors with a bare
`claude …` and instead spawns them **through the stack it is building**.

```
dispatch-task / orchestrate
   └─ generate a per-task Scope from the TaskRequest's declared file list
        (writable: the worktree's declared paths; readable: repo + node_modules;
         denied: ~/.soverain, ~/sva, ~/.harkness, specs/normative lock, subagent/)
   └─ ground(scope, workspace=worktree)          ← authority transition (M3)
   └─ hark run <grounded> -- claude --print --model claude-opus-5 …   (D2)
        · advisory (macOS / pre-M12): preflight allow-checks + env scrub + fd hygiene
          + cwd pin + full audit — cooperative, honestly labeled
        · native   (Linux / M12+): Landlock domain + cgroup + no_new_privs applied
          before exec — the executor CANNOT write outside its declared paths
   └─ every action → append-only audit record bound to policy digest + workspace + revision
```

The system that builds the stack is now the stack's first and most demanding user. A
runaway or misdirected executor on Linux is *contained by the very primitive it is
implementing* — the strongest possible dogfood.

## The five self-observation loops (D1–D5, mapped to primitives)

Each is a dogfood gate already scheduled; on the Linux box they run continuously and their
outputs feed the next development cycle. Entry criteria and monitors per gate are in
`DEVELOPMENT_PLAN.md`; here is what each *does* for self-improvement:

1. **D1 — renown reads the program (after M2).** `renown index` over `specs/`,
   `genAI-tradeoffs/`, `design_questions/`, and the control files. Every TaskRequest's
   `subagent_context` is selected by `renown query` instead of hand-picked — the agent
   retrieves its own relevant spec sections. The program becomes machine-legible to itself.

2. **D2 — harkness watches the agents (after M7).** Executors spawn under `hark run` (above).
   The audit DB is the ground-truth telemetry of what every agent actually did; `dev_status`
   metrics are generated from it. On Linux this is enforcement, not observation.

3. **D3 — writ/Written guard the contract (after M8).** Frozen `specs/normative/*` are
   hash-locked via Written; spec/plan docs become writ desks. The agent **cannot silently
   rewrite its own normative contract** — a change requires an explicit unlock commit + ADR.
   Self-modification is gated by the same discipline as any other change.

4. **D4 — memore remembers the mistakes (after M10).** Every PMR post-mortem (the
   pmr-analyst artifacts) is distilled by Mesmer into spectacles keyed by situation (rags).
   The orchestrator matches the situation of each new task and **prepends applicable
   spectacles to its context** — past failures automatically shape future work. This is the
   core learning loop: the system stops repeating its own errors.

5. **D5 — sprint/Print runs the pipeline (after M11).** `dispatch-task`, `orchestrate`, and
   the merge-gate are registered as Print sprints (tissue = the merge-gate checklist). Every
   dispatch/merge/gate is a logged run in the Print DB — the substrate for improving the
   **deterministic spine of the development process itself**.

Net: renown reads the program, harkness governs it, writ/Written protect its contract,
memore learns from it, print records and refines it — the loop the dogfood ratchet was
designed to close.

## How it actually gets *better* (not just observed)

1. **Stack-first ratchet (already active).** Every app/product task that hits a stack
   deficiency fails honestly → `stack-gaps/` → a *generic* conformance test → a stack fix →
   the app resumes with unchanged tests. The stack improves **monotonically under
   application pressure**, and the conformance suite is a one-way quality ratchet that
   app-driven changes cannot erode.

2. **Sprint spine improvement (D5, proposal-only).** The Print run DB surfaces recurring
   manual interventions and deviations — the exact places where the deterministic spine
   (task templates, interface-contract style, orchestrator scripts) should absorb what is
   currently hand-done. Improvements are **proposals a human/gate approves; never
   auto-promoted** (the hard rule from the deviation-capture analysis). The dev process
   sharpens itself without silently mutating.

3. **Autonomy escalation.** As each product lands, the agent adopts it for its own work —
   renown to read specs, writ to manage its own branches and desks, harken to sandbox its
   own subprocesses, mesmer to recall guidance, print to run its own pipeline. Each adoption
   is a dogfood gate with entry criteria, a monitor, and a **loud, DECISIONS-gated
   rollback** — never a silent fallback. The agent does progressively more of its own work
   *through* the stack.

## The autonomous run loop (what "runs itself" means concretely)

A bounded loop on the Linux box (a `/loop`, cron routine, or a small supervisor) that, per
cycle:

1. Reads the next unchecked milestone in `DEVELOPMENT_PLAN.md`.
2. Runs the proven cycle: **architect (Fable) pre-commits the interface contract + scaffolds
   → tdd (Fable) pre-commits red suites + emits the OrchestrateRequest → dispatch Opus 5
   executors under `hark run` → recover any died-post-commit branches → Fable merge-gate
   review → remediate blockers via single-subtask dispatch → run `checkpoints/mN-demo.sh` →
   close.**
3. Emits a check-in artifact: the demo output, `dev_status.md`, the stack-gap queue, and
   (from D2) the harkness audit of what the agents did to produce it.

**Governors** (so autonomy is safe, not reckless):
- The **merge-gate is the hard quality floor** — nothing lands unreviewed.
- The **3-attempt lock + >20%-locked circuit-breaker** halts a milestone that is thrashing
  (signals a spec contradiction, not bad luck).
- **human-handoff** for anything only a human can do (new secrets, the Linux box itself,
  external accounts); the loop switches to unblocked work meanwhile.
- **Token/compute budget caps** per cycle and a kill switch.
- **Frozen-spec hash-locks (D3)** mean the agent cannot rewrite its own contract to make a
  test pass — the deepest self-modification guard.
- **Native Harkness containment (M12)** means a misdirected executor is physically boxed.

## Phasing (this is not all available today)

- **Now (through M11, advisory):** the Linux box runs the full self-hosting loop with
  Harkness in **advisory** mode — cooperative checks, honest labels, real audit, real
  learning (D1–D5 all function). Everything above works; only *containment* is cooperative.
- **M12 (native):** `harkd` + the Landlock launcher land on this box; the same conformance
  suite must pass **identically** in advisory and native modes; executor scopes gain OS
  teeth. This is the milestone the Linux box exists for, and this box is its natural home
  (real kernel, no Lima indirection). Quarry: v1's `tools/harkness-landlock-run` +
  `approaches/landlock-runtime`.
- **M13+ (sessions):** frozen launch transaction, PTY/job-control, revocation fence — the
  executor lifecycle becomes fully governed, including mid-run revocation.

## First concrete moves (once Wave B closes and D1 opens)

1. Provision the Linux box per Prerequisites; clone; `bun install`; confirm
   `checkpoints/m0-demo.sh` + `m1-demo.sh` green there (parity with the mac host).
2. Enter **D1** (Wave-B finish plan step 7): renown-indexed context in every dispatch.
3. At **M3** close, flip the D2 monitor on in **shadow** (`HARK_SHADOW=1`) for a week of
   dispatches; when zero false would-denies, promote to enforcing `hark run` spawns — on
   the Linux box, advisory today, native after M12.
4. Stand up the autonomous run loop with the governors above; let it drive M5→M11, checking
   in at every `mN-demo.sh`.
5. Schedule M12 on this box; prove advisory/native conformance parity; upgrade executor
   containment to native.

The end state: a Linux host where the agent building Soverain is sandboxed by Soverain,
reads its own program through Soverain, is stopped from corrupting its own contract by
Soverain, learns from its own mistakes through Soverain, and refines its own pipeline
through Soverain — improving the stack fastest exactly where the stack is used hardest,
which is on itself.
