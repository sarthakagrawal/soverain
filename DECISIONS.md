# DECISIONS

Append-only log of material implementation and product decisions. Format:
`date — decision — driver — analysis ref (if any) — reversal condition`.
Contested or costly-to-reverse decisions go through the find-tradeoffs store
(`genAI-tradeoffs/`) first; this file records the outcome and pointer.

---

- **2026-07-27 — Implementation home is soverain2 as a monorepo** (workspaces `packages/*`, `products/*`, `conformance`; existing spec dirs untouched; normative contracts frozen by copy into `specs/normative/`). Driver: user decision at plan approval; keeps specs, decision store, and code together so Writ/Renown/Written can dogfood on the project's own documents. Reversal: only if the repo's dual role (spec + code) breaks the harness or publishing story.

- **2026-07-27 — TypeScript-first stack with a narrow Rust broker later.** Driver: user decision; governed by `genAI-tradeoffs/analyses/soverain-native-workflow-implementation-path.md` (2026-07-27). Rust begins at M12 with `harkd` + the Landlock launcher per the three hark plans. Reversal: alternative "Rust broker-first" in that analysis, if assumptions A2/A4/A5/A8 fail.

- **2026-07-27 — Harkness on macOS is advisory + process hygiene, honestly labeled** (`enforcement: "advisory"` on every decision); native enforcement developed in a Lima Ubuntu VM + Linux CI from M12; one conformance suite must pass identically in both modes. Driver: user decision; Landlock/cgroup/pidfd are Linux-only. Reversal: none — labeling honesty is not reversible; the VM track timing may shift.

- **2026-07-27 — App order: Athena → Rough Harbors → RSG → Press.** Driver: user decision; Athena is a working codebase with an existing renown adoption plan (`/Users/atlantic-01/dev/athena/renown-mvp-plan.md`) and the hardest Renown stressor, so stack gaps surface earliest. Reversal: revisit at the post-products check-in.

- **2026-07-27 — Toolchain and governance per ADR-0003**: bun:test dev runner / Node ≥24 product runtime / strict NodeNext TS / ArkType ^2.2 / fast-check / dual SQLite seam; dependency-registry governance; ADR-guarded surfaces incl. `specs/normative/`, `conformance/fixtures/`, `/src/index.ts`, `dogfood/gates/`.

- **2026-07-27 — `test_content` is mandatory on every dispatched subtask by process rule.** The installed principality schema makes it optional; the merge gate rejects subtasks without real test-first content. Driver: user's global workflow mandate. Reversal: none.

- **2026-07-27 — Naming table**: packages `harkness / writ / renown / memore / sprint`; products `harken` (binary `hark`) / `written` / `reknown` / `mesmer` / `print`; "spectacle" is exclusively Memore's unit. The build-spec's fifth-package heading "Spectacles" is recorded as corrected to **Sprint** (its body describes spine/tissue = sprint semantics; Memore's guarantee is itself "a recursive tree of spectacles"). Driver: resolve the collision flagged across the corpus. Ref: ADR-0004 / `specs/normative/CONFLICTS.md`. Reversal: grep-enforced consistency makes late renames mechanical but costly.

- **2026-07-27 — Model policy (user directive)**: dispatched **execution** subagents run **Opus 5** (`dispatch-task.ts`/`orchestrate.ts` with `--model claude-opus-5`); **system design and quality acceptance** run **Fable** — project-planner, system-architect, tdd-developer (test authorship is design), and merge-gate-reviewer are launched with `model: fable`. Driver: user instruction 2026-07-27. Reversal: user directive.

- **2026-07-27 — Harness deviation: `subagent/hooks/commit-msg` ADR lookup patched.** The upstream hook searches `adr/ADR-NNNN*` while its own `check-adr.ts` enforces `NNNN-*.md` filenames (and the harness's own ADRs use that form), so the `[ADR-NNNN]` flow could never pass upstream. Patch: lookup accepts both `ADR-NNNN*` and `NNNN-*`. Orchestrator-level harness repair (exempt from the app-workaround rule by standing policy); re-apply on any future harness upgrade. Inherited harness ADRs kept as `adr/0001-use-arktype.md` and `adr/0002-test-content-in-subtask.md`; this program's ADRs start at 0003. Second accommodation same day: the hook whitelists the `find-tradeoffs: ` commit prefix — the store CLI's atomic-commit convention predates the harness and both are repo law.

- **2026-07-27 — Harness deviation 3: worktree merge commits use the `Merge …` prefix** (`subagent/worktree.ts`). The upstream `feat: merge task/<id>` message trips the commit-msg ADR guard whenever a merge stages guarded files — but the ADR discipline was already enforced on the worktree commits themselves, and the hook exempts `^Merge ` by design. Found when three finished M1 tasks (kernel/evaluate, ir/encode, renown/cli) failed at merge with executor-side success. Re-apply on harness upgrade.

- **2026-07-27 — Renown 1.0 freeze recorded as find-tradeoffs `renown-1-0-freeze`** (slug hyphenated: store lint forbids dots). All seven math-review defects adjudicated; note the defect-2 resolution (reject sequences spanning code-region boundaries with a diagnostic) **tightens v0.9's H7**, which permitted spanning exempt regions — a deliberate behavioral change carried into renown-spec-1.0, not a restatement.

- **2026-08-12 — Renown deep-build program launched** (approved plan: `~/.claude/plans/implement-users-atlantic-01-dev-soverain-lexical-token.md`, executing `renown/renown-implementation-plan.md` as delta work). Decisions locked with the user: (a) layout extends `packages/*` — no `renown-impl/` tree (the plan §2 layout is amended; it would fork frozen m1/m2 contracts and rebuild landed P0); (b) Wave-B floor is fixed first (R0); (c) registry stays JSON `renown/registry@1`, extended to `@2` (kinds entity/proposition/adapter/pool-policy, pool max|sum, `.renown/lock.json`) — no TOML; (d) occurrence IDs stay span-derived (ADR-0006 goldens); content-derived IDs + rename map deferred, binding cache keys `(path, span, commit)`. **Model policy for this program (user directive 2026-08-12, supersedes the 2026-07-27 policy for these dispatches):** executors = Sonnet 5 (`--model claude-sonnet-5`; single Opus re-dispatch allowed at 3-attempt-lock triage, recorded); design + acceptance = Fable 5 at max effort (`model: fable` at launch; `effort: max` added to the four design agents' frontmatter). Reversal: user directive.
