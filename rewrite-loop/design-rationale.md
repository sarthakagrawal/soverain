# Explicit Design Rationale

This ledger exists so the process can be inspected without exposing or pretending to expose private model chain-of-thought.

## Decisions

- Use a clean orchestration worktree based on commit `38fb1a5f212bd62d660afbe8a93ce490b2732353` because the user's active worktree contains extensive unrelated changes.
- Preserve separate repositories: Soverain owns local transformation and evidence; Learn Haven owns hosted delivery and operations.
- Treat the request's “initial run plus four more” as five total critique–synthesis iterations.
- Give each role a dedicated Git branch and worktree, with `SOUL.rn` and `SOUL.md` committed separately from public output so output commits can be cherry-picked without the soul.
- State that worktrees provide provenance and accidental-context separation, not security isolation. Current Harkness scopes are advisory.
- Use the exact required invocation as the first line of every role soul, task prompt, and process prompt.
- Preserve the user's original spiritual language verbatim as an instruction, while keeping market and usability criticism independent and unsentimental.
- Resolve the two requested soul extensions (`.rn` and `.md`) by creating both for every role.
- Make iteration 5 the canonical second draft; retain all intermediate analyses and syntheses.
- Produce a standalone versioned viewer and a separate inline visualization fragment. The viewer uses nested disclosure instead of dumping all text at once.
- Interpret the requested comedic standard as a hard anti-hypocrisy editorial lens in the tradition of George Carlin, not as an attempt to impersonate a person.
- Record public prompts, outputs, tool/environment versions, commits, hashes, durations, and validation results. Do not claim that inaccessible internal reasoning was recorded.
- Keep all new product-contract work documentary. Do not mutate protected Soverain canonical types or activate draft products.
- Reject the concurrently introduced Vibe Shell/bshown brief as outside the governing request. Preserve its artifacts and commits for inspectability, but freeze the requested Learn Haven/Soverain outputs by immutable commit and path rather than allowing unrelated later revisions to replace them.

## Risks accepted

- Role processes share the same machine and Unix permissions; the separation contract is procedural and Git-auditable.
- Five iterations may converge performatively rather than discover new evidence. The sober audit must identify repetition and diminishing returns.
- A rerunnable agent loop depends on a configured Codex CLI and may incur model cost. Dry-run and validation modes must remain available.
- The HTML viewer is an editorial artifact, not a product implementation or validated customer interface.
