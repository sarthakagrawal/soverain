# Migration packet: proctor

Generated 2026-08-18T12:58:05.264Z. This packet is advisory and does not authorize mutation of the external project.

## Current finding

- Lifecycle: legacy-consumer-migration-required
- Usage level: stub-legacy
- Evidence channels: copied-legacy-violation; runtime-library; spec-planned
- Violations: Depends on ../soverain/packages/adversary rather than the canonical stack.; legacy-provider-dependency at $DEV_ROOT/proctor/package.json:33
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
