# Migration packet: athena

Generated 2026-08-18T12:58:05.264Z. This packet is advisory and does not authorize mutation of the external project.

## Current finding

- Lifecycle: preview-live-legacy-migration-required
- Usage level: stub-legacy
- Evidence channels: copied-legacy-violation; runtime-library; spec-planned
- Violations: Vendors a 0.0.0-athena-shim Harkness implementation.; Carries instructions to recreate Renown from historical drafts rather than public packages.; vendored-stack-provider at $DEV_ROOT/athena/vendor/harkness; vendored-stack-provider at $DEV_ROOT/athena/vendor/proctor
- Current-capability composition: —
- Stack gaps: —

## Required outcome

No meaningful Soverain outcome has been demonstrated. Do not add ceremonial integration; present the policy conflict for human review.

## Acceptance boundary

- Project command: Not yet established; project cannot enter the impacted-consumer gate.
- Removing the Soverain integration must make the project-specific acceptance test fail.
- Every `@soverain/*` source dependency must resolve to `SOVERAIN2_ROOT` during the coordinated build.
- No source copy, `dist` dependency copy, legacy provider, version/revision pin, deep import, product import, or local canonical type is permitted.
- Any missing canonical type boundary becomes a human-only proposal; no local shim is allowed.
