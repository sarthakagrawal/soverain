# ADR-0033: Sol engineers the Linux work; Fable reviews it here

## Status

Accepted (user directive 2026-08-20, amending ADR-0032's build (a))

## Context

ADR-0032 assigned "provable separation" to Fable, but the wall's launcher and
daemon require a live Landlock kernel, which exists only on soverain-hetzner.
W1 (the pure compiler) was platform-independent and landed locally; W3 and W4
cannot be. Running Fable on the remote machine was never acceptable — the
box's whole design is a bounded host for one pinned model.

The user's resolution: {<work that needs Linux is ENGINEERED by sol on the box, pushed to GitHub, pulled to the orchestrator machine, and REVIEWED by Fable here — so Fable remains responsible for the execution of the work previously scoped to it, without Fable ever running on the remote machine. ^decision ^division>}

## Decision

**1 — The seam is a branch, not a machine.** {<Sol authors Linux-requiring code in its candidate on the box; a publish step turns the finished candidate into a branch `sol/<job-id>` on origin; the orchestrator fetches it; Fable reviews it here; only then does it reach main. ^decision ^flow>}

**2 — Why a diff and not the candidate's history.** {<A candidate is a fresh `git init` whose first commit is an ephemeral snapshot of the authority, so its commits cannot replay onto main. The reviewable unit is the diff between that baseline and the candidate HEAD, applied onto current `origin/main` in a dedicated publish clone — never in `/srv/soverain2`, which must stay pristine or `soverain-build-submit` refuses to create the next candidate. ^decision ^mechanism ^constraint>}

**3 — Fable's role is acceptance, and that is an upgrade.** {<The program's own R4 finding was that Fable's value showed up in acceptance rather than production — an independent author pass found nine real defects in a Fable-max-authored contract. Assigning Fable the review of sol's Linux work therefore spends it where the evidence says it is worth most, and preserves the standing law that whoever accepts work must not have produced it. ^decision ^rationale>}

**4 — What sol may and may not do.** {<Sol engineers on the box and pushes a review branch. Sol never merges to main, never pushes to main, and its branch is not authority for anything until Fable's review passes and the orchestrator merges. The commit records the model and effort that authored it, so provenance survives the seam. ^constraint ^prohibition>}

**5 — Scope.** {<W3 (launcher) and W4 (harkd daemon) move to sol, along with the native arms of W5 (escape battery) and W6 (parity harness). W2's pure projection and the advisory arms of W5/W6 stay local. W1 is already landed. ^decision ^scope>}

## Consequences

- Fable's ADR-0032 mandate is satisfied through review rather than authorship
  for the Linux half; its two named builds remain its responsibility.
- The box gains a publish path (`/root/sol-publish.sh`) and a publish clone at
  `/var/lib/soverain-build/publish`, kept separate from the authority.
- A sol branch that does not apply cleanly onto main fails loudly at publish
  rather than being force-fitted.
- {<Honest limit unchanged from ADR-0032: none of this makes macOS natively enforcing. Enforcement runs on Linux; the local path stays advisory and says so. ^constraint ^honesty>}
- Reversal: user directive.
