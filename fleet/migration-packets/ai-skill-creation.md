# Migration packet: ai-skill-creation

Generated 2026-08-18T12:58:05.264Z. This packet is advisory and does not authorize mutation of the external project.

## Current finding

- Lifecycle: active-conformance-consumer-migration-required
- Usage level: integrated
- Evidence channels: copied-legacy-violation; data-schema; runtime-library; spec-planned; tooling-build-ci
- Violations: A local lock accepts an ancestor stack revision, creating an application-specific compatibility pin.; consumer-stack-pin at $DEV_ROOT/ai-skill-creation/soverain.lock.json:3; consumer-stack-pin at $DEV_ROOT/ai-skill-creation/soverain.lock.json:14
- Current-capability composition: renown-r1-r4; writ-m4; kernel-ir-sqlite
- Stack gaps: Process, Memore, and Sprint companion contracts remain hypotheses until canonical capabilities ship.

## Required outcome

Corpus compilation exercises the current canonical public entrypoints and rejects stale stack assumptions.

## Acceptance boundary

- Project command: bun test
- Removing the Soverain integration must make the project-specific acceptance test fail.
- Every `@soverain/*` source dependency must resolve to `SOVERAIN2_ROOT` during the coordinated build.
- No source copy, `dist` dependency copy, legacy provider, version/revision pin, deep import, product import, or local canonical type is permitted.
- Any missing canonical type boundary becomes a human-only proposal; no local shim is allowed.
