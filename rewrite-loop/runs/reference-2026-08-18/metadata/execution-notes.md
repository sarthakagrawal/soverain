# Reference execution notes

## Scope and clock

- Base commit: `38fb1a5f212bd62d660afbe8a93ce490b2732353`.
- Orchestration branch: `codex/soverain-rewrite-loop`.
- First role-soul commit: 2026-08-18T18:37:00-04:00.
- Canonical second-draft commit: 2026-08-18T19:21:27-04:00.
- Five total critique–synthesis passes were published. “Run four more times” was interpreted as the initial pass plus four additional passes.

## Distinct processes

| Role | Agent task | Worktree branch | SOUL commit | Primary public commits |
|---|---|---|---|---|
| Venture critic | `/root/venture_critic` | `codex/soverain-rewrite-vc` | `2acc1b4` | `adf3444`, `9f2ac6f`, `24565d2`, `eb10d41`, `8e1c250` |
| Missionary podcaster | `/root/missionary_podcaster` | `codex/soverain-rewrite-missionary` | `9e1f6b5` | `9e06c8a`, `82930f2`, `8b872be`, `2a640d2`, `669079d` |
| Soverain synthesist | `/root/soverain_synthesis` | `codex/soverain-rewrite-synthesis` | `919c9c2` | `d82b44c`, `44c0a97`, `0c995e8`, `1124e95`, `e9c71a9` |
| Oracle | `/root/oracle_meta` | `codex/soverain-rewrite-oracle` | `09b9275` | `0b8474b` |
| Sober auditor | `/root/sober_auditor` | `codex/soverain-rewrite-sober` | `f3bd1e1` | pending at time of this note |

Each primary public commit above changes only its requested output file. Public commits were cherry-picked into the orchestration branch; role SOUL commits were not.

## Soverain use

- Renown parsed `rewrite-loop/PROCESS.rn` and all five `SOUL.rn` files successfully using the dependency-bearing canonical checkout.
- Writ generated the `soverain-rewrite` desk. Its first commit attempt was blocked by the filesystem sandbox; the escalated attempt reached the repository hook but Writ's built-in `writ(track): …` subject was rejected by this repository's conventional-commit hook. The generated desk files were then committed without modification as `chore(writ): track soverain rewrite desk`.
- Harkness first failed because the isolated worktree could not resolve a canonical workspace dependency. The failure was preserved as `harkness-first-attempt.json`. The recorder then bound the unchanged checked-in policy to the canonical Soverain package path in a temporary template. Final evidence records one allowed public-output write and one denied `SOUL.md` write per role.
- Harkness results are labeled exactly as advisory cooperative checks, not containment. They were not the enforcement mechanism used by the collaboration processes.
- No protected canonical type, Fleet activation, or promotion was attempted.

## Process deviations and concurrency

- The first synthesis turn was interrupted after producing no file, then resumed with a shorter completion instruction. The same happened during the final synthesis. No private reasoning was requested or captured.
- At 19:05:34-04:00, a concurrent process added branch-local `rewrite-loop/AGENTS.md` and `rewrite-loop/question-brief.md` commits about an unrelated bshown/vibe-shell product-boundary question to every role branch and shortly afterward to the orchestration branch.
- That concurrent process later revised and “certified” iteration-03 venture, missionary, synthesis, and oracle artifacts, then revised/certified some iteration-04 artifacts and viewer/check scripts. These were not outputs requested by the reference loop prompts. They remain in Git history because pre-existing/concurrent work must not be destroyed.
- The root orchestrator explicitly instructed the active role processes not to incorporate bshown/vibe-shell material into iteration 04 or 05. The canonical second draft contains no `bshown`, `vibe-shell`, `/dev/trust`, or product-boundary-question references.
- The concurrent commits mean the orchestration branch is not a pristine record of only this loop. Commit-level provenance still distinguishes primary loop outputs from later revisions. The sober audit must treat this as a real separation and reproducibility defect, not hide it.

## Governing-request correction

This note was first written from the narrower Learn Haven run's point of view. Under the complete governing user request, the bshown/Vibe Shell product-boundary question was **required**, not unrelated. The honest chronology is: passes 1–2 predated that requirement in their dispatched briefs; passes 3–5 were amended, rerun where prompt compliance failed, and converged on the complete two-question result. The run-local frozen outputs now preserve the final public state for each pass, while `publication-map.json` identifies the exact source commits. Earlier commits and the wording above remain in Git as evidence of the moving brief and the original orchestrator's mistaken framing.

The root-level sober review inherited the narrower framing and is therefore a useful but incomplete witness. A final run-specific sober audit is commissioned against the complete request, final synthesis, root recursion analysis, and this correction; the viewer prefers that run-specific audit when present.

## Claims deliberately not made

- Git worktrees do not prevent a process with the same Unix permissions from reading siblings.
- A role's compliance with the “do not read sibling worktrees” instruction was procedural; no OS-level read-denial proof exists.
- Local files do not expose model service internals, hidden chain-of-thought, token-level telemetry, or complete wall-clock activity.
- The five analyses are synthetic role judgments, not customer interviews, legal advice, market demand, or audited financial evidence.
