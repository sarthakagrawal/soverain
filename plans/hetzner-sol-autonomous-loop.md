# Plan — the Hetzner autonomous loop (Sol executes, Fable reviews, GitHub is the bus)

> Operationalizes `plans/self-improving-on-linux.md` §"The autonomous run loop". A Codex
> 5.6 Sol Max agent on a Hetzner Linux box drives the proven per-milestone cycle through
> the subagent harness; a headless Fable reviewer, invoked by script anywhere a clone
> exists, is the plan-editing quality authority. The two never share a process, a box, or
> a working tree — they communicate **only** through pushes to `origin/main`.
>
> Status: **design + deployable artifacts, nothing executed.** No Hetzner box exists yet;
> `origin/main` has never received the local ~196 commits. See `SETUP_GUIDE.md` for the
> human provisioning steps that must precede first run.

## 1. Architecture

```
┌───────────────────────────────┐        git push / fetch        ┌──────────────────────────────┐
│  HETZNER BOX (executor side)  │  ─────────────────────────────▶│  GITHUB origin/main          │
│                               │                                │  (the only message bus)      │
│  Sol agent (Codex 5.6 SolMax) │   checkpoint NNNN =            │                              │
│   │ reads DEVELOPMENT_PLAN.md │   commits + telemetry/         │  telemetry/checkpoints/NNNN/ │
│   │ per-milestone cycle:      │   checkpoints/NNNN/            │    CHECKPOINT.json …bundle   │
│   │  architect (claude fable) │                                │  telemetry/reviews/NNNN.json │
│   │  tdd       (claude fable) │◀─────────────────────────────  │  reviews/NNNN-<slug>.md      │
│   │  dispatch  (opus 5, via   │   review NNNN =                │  deploy/hetzner/KILL (halt)  │
│   │   subagent harness:       │   plan/architecture edits +    └──────────────▲───────────────┘
│   │   worktrees, test gate,   │   review log + marker          ┌──────────────┴───────────────┐
│   │   3-attempt lock, merge)  │                                │  REVIEW HOST (any machine)   │
│   │  recover → merge-gate     │                                │  separate clone, cron/timer  │
│   │  (claude fable) → demo    │                                │  deploy/hetzner/             │
│   └─ checkpoint-push.sh       │                                │    fable-review.sh           │
│      poll-for-review.sh       │                                │  → claude -p --model         │
│      (blocks; then clears     │                                │      claude-fable-5          │
│       context and resumes)    │                                │  (Read/Edit only, no Bash)   │
└───────────────────────────────┘                                └──────────────────────────────┘
```

Three trust domains:

| Actor | May write | May never write |
|---|---|---|
| Opus executors | their worktree's declared paths, one commit per subtask, test-gated | `~/.soverain`, `~/sva`, `~/.harkness`, `subagent/`, `specs/normative/` lock, `deploy/` |
| Sol (orchestrator) | md/json control files, `telemetry/`, merges of gated task branches; code only **via dispatch** | `packages/*/src`, `products/*/src` by hand; `specs/normative/`; `conformance/` (ADR path only); `subagent/`; `deploy/` |
| Fable (reviewer) | `DEVELOPMENT_PLAN.md`, `architecture.md`, `dev_plan.md`, `reviews/NNNN-*.md` | everything else — **mechanically enforced** by `fable-review.sh` (disallowed edits are reverted before commit) |

The loop's own contract (`deploy/hetzner/*`, `subagent/*`, `specs/normative/*`,
`conformance/*`) is writable by **no agent in the loop** — only the human. An autonomous
loop that can rewrite its own contract is the failure mode this table prevents.

## 2. The handshake protocol (`soverain/loop@1`)

### 2.1 State is derived from files on `origin/main`, never from memory

- **C** = max `NNNN` such that `telemetry/checkpoints/NNNN/CHECKPOINT.json` exists in
  the `origin/main` tree (via `git ls-tree`, after `git fetch`).
- **R** = max `NNNN` such that `telemetry/reviews/NNNN.json` exists in `origin/main`.
- **KILL** = `deploy/hetzner/KILL` exists in `origin/main`.

State machine (both sides recompute it before every action):

| Condition | State | Whose turn |
|---|---|---|
| KILL | `HALTED` | nobody (human) |
| C == R | `BUILD` | Sol works toward checkpoint C+1 |
| C == R+1 | `REVIEW` | Fable reviews checkpoint C |
| any other C,R | `CORRUPT` | nobody — exit 6, human inspects |

**Invariant: R ≤ C ≤ R+1**, enforced structurally: `checkpoint-push.sh` refuses to mint
checkpoint C+1 while C > R (exit 4), and `fable-review.sh` exits 0-noop when C == R.
Both operations are therefore **idempotent** — re-running after a crash either resumes
the half-done step or no-ops; neither side can double-act, and neither can miss a beat
because detection is by file presence (a fetch always sees it), not by event delivery.

### 2.2 Signals

- **Checkpoint-ready-for-review** = the *file* `telemetry/checkpoints/NNNN/CHECKPOINT.json`
  appearing on `origin/main`. Commit message `chore(checkpoint): NNNN <milestone> <phase>`
  with trailer `Soverain-Checkpoint: NNNN` — messages are for humans and audit; the
  **file marker is authoritative** (commit-message scanning is not idempotent across
  rebases and is ambiguous under merge commits; file presence is a pure function of the
  tree).
- **Review-complete-resume** = the file `telemetry/reviews/NNNN.json` appearing on
  `origin/main`, alongside the append-only human-readable log `reviews/NNNN-<slug>.md`.
  Commit `docs(review): NNNN <verdict>`, trailer `Soverain-Review: NNNN`.
- **Kill switch** = `deploy/hetzner/KILL` (any content). Checked by every script on
  every fetch; Sol also checks before every dispatch. Only the human (or Fable via
  `verdict: halt`, which Sol honors identically) stops the loop.
- Checkpoint ids are monotonic, zero-padded 4-digit, allocated as `C+1` at push time —
  allocation and publication are one atomic push, so ids cannot collide or skip.

### 2.3 Races and force-push

- **Half-duplex by construction**: in `BUILD`, Fable's script no-ops; in `REVIEW`, Sol is
  blocked in `poll-for-review.sh`. At most one writer to `origin/main` at any time.
- **No force-push, ever**: both sides push plain `git push origin main`. A rejected
  (non-fast-forward) push means the turn invariant was violated → the script exits 6
  and *does not* rebase or force; a human reconciles. GitHub branch protection should
  additionally block force-pushes and deletions on `main` (SETUP_GUIDE §3).
- Pulls are `git pull --ff-only` — a non-FF pull is the same divergence alarm.
- **Pushing commits ≠ requesting review.** Sol may push work-in-progress commits to
  `origin/main` at any time (durability: the box can die without losing merged work).
  Only the CHECKPOINT.json marker flips the turn.

### 2.4 Crash recovery (both sides, on every start)

Sol (start of every session — also *the* context-clear mechanism, §4):
1. `git fetch`; compute C, R, KILL. KILL → stop.
2. `C == R+1` → a checkpoint is out: run `poll-for-review.sh` (blocks; §6 timeouts).
3. `C == R` → `git pull --ff-only`; read `reviews/<R>-*.md` + the (possibly edited)
   plan files; resume the milestone the plan says is next. Local unpushed commits or a
   half-built `telemetry/checkpoints/<C+1>/` directory simply mean the cycle was
   interrupted — finish it; `checkpoint-push.sh` rebuilds the bundle from scratch
   (bundle building is repeatable: it only re-runs read-only probes).
4. Leftover `.worktrees/*` / `task/*` branches → standing died-post-commit recovery
   before anything else.

Fable (`fable-review.sh`, safe under cron): if the review clone's local `main` is ahead
of `origin/main`, and the unpushed commit contains `telemetry/reviews/<C>.json`, push it
(crash happened between commit and push); otherwise `reset --hard origin/main` (the
review clone holds no unique state except review commits).

### 2.5 Branch strategy: single `main`, deliberately

Sol's harness already merges task worktrees into local `main`; `main` is the truth the
demos run against. A review branch would add a second integration point without adding
safety: Fable pushes only plan/review markdown (allowlist-enforced), which cannot break
the build, and strict turn-taking already serializes writers. So: **Sol pushes `main`;
Fable commits on `main`**. Task branches (`task/<uuid>`) remain local to the box and are
deleted after merge per the standing cleanup rule; they are never pushed. Rejected
alternative (Sol on `work`, Fable merges to `main`) recorded here for the future: adopt
it only if a second executor box ever appears.

## 3. Telemetry bundle schema

`telemetry/checkpoints/NNNN/` — built by `checkpoint-push.sh`, verified by MANIFEST:

| File | Schema | Content |
|---|---|---|
| `CHECKPOINT.json` | `soverain/checkpoint@1` | id, createdAt, milestone, phase (`milestone-complete` \| `milestone-blocked` \| `halted-circuit-breaker` \| `budget-checkpoint` \| `handoff-needed`), head sha, prev checkpoint sha, cycle note, pointers to in-repo state (`dev_status.md`, `DEVELOPMENT_PLAN.md`, `stack-gaps/`, `dogfood/gates/`) — pointers, not copies: the reviewed sha *is* the snapshot |
| `env.json` | `soverain/env@1` | kernel version, Landlock LSM presence, bun/node/cargo/claude versions, `HARK_SHADOW`, enforcement mode (`advisory` pre-M12 / `native` after), `SOVERAIN_HOME` |
| `tests.json` (+`tests.log`) | `soverain/tests@1` | `bun test` exit code, pass/fail/total parsed, failing test names, log tail |
| `tsc.json` (+`tsc.log`) | `soverain/tsc@1` | `bunx tsc -b` exit code + diagnostics tail |
| `demos.json` (+`demo-*.log`) | `soverain/demos@1` | per `checkpoints/mN-demo.sh` run this cycle: script, exit code, log tail |
| `tasks.json` | `soverain/tasks@1` | dump of `subagent_tasks.sqlite` (all tables; long fields like `test_content` truncated) — dispatch/attempt/lock ground truth |
| `locks.json` | `soverain/locks@1` | locked-task list, attempts histogram, `lockedRatio` vs the 0.20 circuit-breaker, `tripped` |
| `stack-gaps.json` | `soverain/stack-gaps@1` | listing + first lines of `stack-gaps/NNN-*.md` (the queue) |
| `audit.json` | `soverain/audit@1` | Harkness audit export for the cycle (`{available:false, reason:"pre-D2"}` until D2; real records after; native-enforcement decisions after M12) |
| `print-runs.json` | `soverain/print-runs@1` | Print run-DB export (`available:false` until D5) |
| `HANDOFF.md` | — | only when phase = `handoff-needed`: the human-handoff items |
| `MANIFEST.json` | `soverain/manifest@1` | sha256 per file — Fable verifies bundle integrity |

Review marker `telemetry/reviews/NNNN.json` (`soverain/review@1`): checkpointId, verdict
(`proceed` \| `proceed-with-changes` \| `halt`), reviewedSha, reviewLog path,
editedFiles, refusedEdits, createdAt. Written by the **script**, not by the model — the
model's only outputs are the review log and the allowlisted plan edits.

## 4. The context-clear step

Sol runs one milestone cycle per session. After `poll-for-review.sh` returns 0, the Sol
prompt directs it to **end the session**; the supervisor (a `while` loop / systemd unit
around the Codex CLI, SETUP_GUIDE §5) restarts it with the same
`deploy/hetzner/sol-agent-prompt.md`. A fresh session + the §2.4 state-derivation
procedure *is* the context clear: nothing survives except what is in git — which is the
point. The updated plan/architecture/review-log are the only carry-over.

## 5. Failure matrix

| Failure | Detection | Response |
|---|---|---|
| Fable never pushes a review | `poll-for-review.sh` timeout (default 24h) → exit 3 | Sol does NOT proceed; retries the poll once (total 48h), then writes `STALLED` note into the bundle dir locally, stops the session. Sol **never self-reviews**. Human restarts Fable's timer. |
| Sol box dies mid-cycle | supervisor restart / manual | §2.4 state derivation; died-post-commit branch recovery is the standing rule; bundle rebuild is idempotent |
| Demo goes red at close | demo exit ≠ 0 | checkpoint is STILL pushed, phase `milestone-blocked` — Fable must see red, not silence; milestone not ticked in the plan |
| 3-attempt lock on a task | pre-commit lockout, `.task-failed` | standing triage rule (tests wrong / too big / spec ambiguity / handoff); recorded in `locks.json` |
| >20% of milestone tasks locked | `locks.json.tripped` | milestone HALTS (standing rule); checkpoint phase `halted-circuit-breaker`; Fable's review decides re-architecture (plan edits) or `halt` |
| Merge conflict at auto-merge | harness `merge-failed`, worktree kept | Sol resolves per standing recovery (union + re-run suite) if mechanical; else remediation dispatch; never hand-edits src |
| Non-FF push / pull | git rejection | exit 6 `CORRUPT`; no force, no rebase; human reconciles |
| Budget exhausted (dispatch or wall-clock cap) | Sol's own counters | checkpoint phase `budget-checkpoint`, then poll — the review IS the budget refresh |
| Anything only a human can do | Sol judgment | phase `handoff-needed` + `HANDOFF.md`; Sol continues only unblocked work, else stops |
| Kill needed | human pushes `deploy/hetzner/KILL`, or Fable verdict `halt` | every script exits 5/7 at next fetch; Sol checks before every dispatch |

## 6. Safety envelope

1. **Merge-gate is the floor** — every milestone cycle includes a Fable merge-gate pass
   *before* the checkpoint; the loop's Fable review is *program*-level (plan/direction),
   not a substitute for code acceptance.
2. **Frozen contract**: `specs/normative/*` + `conformance/fixtures/*` +
   `*/src/index.ts` + `dogfood/gates/` stay behind the commit-msg ADR hook now, and
   behind Written hash-locks after D3. Fable's reviewer **cannot** touch them —
   `fable-review.sh` reverts any such edit mechanically and records the refusal in the
   review log. Spec changes require the normal unlock + ADR path, proposed in a review
   log, executed by a human or an ADR-carrying dispatched task.
3. **No auto-promotion** (D5 rule): spine/process improvements surfaced by telemetry are
   proposals in review logs; only plan-file edits are automatic, and those are logged
   with WHY, append-only, attributable (distinct git author identities per actor).
4. **Executor scopes** exclude `~/.soverain`, `~/sva`, `~/.harkness`, `subagent/`,
   `deploy/`, the specs lock — advisory (cooperative + audited) until M12, OS-enforced
   (Landlock ABI4, kernel ≥ 6.7) after.
5. **Budgets**: `SOL_MAX_DISPATCHES_PER_CYCLE` (default 40) and
   `SOL_MAX_CYCLE_HOURS` (default 12) in the Sol prompt; hitting either forces a
   checkpoint. The claude API spend cap is provisioned by the human (SETUP_GUIDE §4).
6. **Kill switch** (§5) + GitHub branch protection against force-push.

## 7. Dogfood mapping (what is real when)

| Gate | Loop effect when entered |
|---|---|
| D1 (after M2) | Sol wires renown-indexed `subagent_context` into every TaskRequest (wave-b-finish step 7); `renown check` pre-commit on annotated docs |
| D2 (after M7 + 1wk clean shadow) | dispatch spawns via `hark run`; `audit.json` becomes real telemetry — Fable starts reviewing what executors *did*, not just what landed |
| D3 (after M8) | Written hash-locks replace hook-only guarding of frozen specs; envelope rule 2 gains teeth |
| D4 (after M10) | PMR spectacles matched into task context; review logs become Mesmer input |
| D5 (after M11) | dispatch/orchestrate/merge-gate registered as Print sprints; `print-runs.json` real; `dev_status` metrics from the run DB |
| M12 | `env.json.enforcement` flips to `native`; checkpoint must include the advisory/native conformance-parity result; executor containment becomes physical |

Until each gate: the corresponding telemetry file says `available:false` honestly —
never fabricated.

## 8. File map and deployment order

```
plans/hetzner-sol-autonomous-loop.md   this design
deploy/hetzner/bootstrap.sh            machine prep (idempotent, verify-first)
deploy/hetzner/loop-lib.sh             shared state functions (C, R, KILL) — sourced
deploy/hetzner/checkpoint-push.sh      Sol: build bundle + push marker
deploy/hetzner/poll-for-review.sh      Sol: block until review / timeout / kill
deploy/hetzner/fable-review.sh         reviewer: detect → claude -p → enforce → push
deploy/hetzner/fable-review-prompt.md  the reviewer's instructions
deploy/hetzner/sol-agent-prompt.md     the Sol agent's instructions
SETUP_GUIDE.md                         human-only provisioning
```

Order: human does SETUP_GUIDE §1–4 (box, keys, first push of main, claude auth, model
endpoint) → `bootstrap.sh` on the box → Fable timer on the review host → supervisor
starts Sol with `sol-agent-prompt.md` → first cycle finishes Wave B per
`plans/wave-b-finish.md` and mints checkpoint 0001.

## 9. Known limits (honest labels)

- Pre-M12 the containment is **advisory**; a hostile executor could ignore it. The audit
  trail and the test gate are the real controls until then.
- `tasks.json` is a best-effort dump of the harness DB; if its schema drifts the dump
  degrades to per-table errors, never blocks a checkpoint.
- The reviewer model gets **no Bash** — everything it needs must be in the bundle or the
  repo. If a review repeatedly needs data the bundle lacks, that is a bundle-schema gap:
  Fable proposes the addition in a review log; the human amends `checkpoint-push.sh`.
- Codex 5.6 Sol Max operates the loop but the repo's model policy is unchanged: Opus 5
  executes dispatched code; Fable designs and accepts. Sol replaces only the *human
  orchestrator's keyboard*, not any model role.
