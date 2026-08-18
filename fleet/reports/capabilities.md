# Machine-derived capability ledger

Generated from a static, read-only scan at 2026-08-18T12:58:05.264Z. Paths are redacted; no sibling project code was executed.

| Capability | Status | Enforcement | Evidence | Limitation |
|---|---|---|---|---|
| kernel-ir-sqlite | implemented-and-verified | n/a | packages/soverain-kernel; packages/soverain-ir; packages/soverain-sqlite; conformance/build-health.test.ts | This is reusable deterministic substrate, not a complete application framework. |
| renown-r1-r4 | implemented-and-verified | n/a | packages/renown-core; packages/renown-index; packages/renown-lsp; packages/renown-mcp; products/renown-vscode | The current dirty v0.4/v0.5 work and renown-rnd boundary debt prevent fleet activation until reconciled. |
| harkness-m3-advisory | implemented-and-verified | advisory | packages/harkness-core; packages/harkness-run; specs/contracts/m3-interfaces.md | Current Harkness preflights filesystem and proc.exec decisions but does not establish an OS sandbox. |
| writ-m4 | implemented-and-verified | n/a | packages/writ-core; specs/contracts/m4-interfaces.md | Writ governs Git-backed textual history and desks; it is not an application database or media store. |
| memore-m5 | unavailable | n/a | specs/contracts/m5-interfaces.md; DEVELOPMENT_PLAN.md | No Memore package exists. Required milestone: M5 implementation and conformance suite. |
| sprint-m6 | unavailable | n/a | specs/contracts/m6-interfaces.md; DEVELOPMENT_PLAN.md | No ratified, tracked Sprint implementation and conformance evidence exists; the current package directory is untracked work and cannot be treated as fleet capability. Required milestone: M6 implementation and conformance suite. |
| harken-m7 | unavailable | n/a | DEVELOPMENT_PLAN.md | No Harken package exists. Required milestone: M7 implementation and conformance suite. |
| written-m8 | unavailable | n/a | DEVELOPMENT_PLAN.md | No Written package exists. Required milestone: M8 implementation and conformance suite. |
| harkness-native-landlock | unavailable | n/a | DEVELOPMENT_PLAN.md; specs/normative/harkness-grounding-1.0.md | The Fleet Fabric Linux sandbox is an OS control independent of current Harkness enforcement. Required milestone: M12 native Linux enforcement. |
| remote-stack-broker | unavailable | n/a | fleet/reports/stack-gaps.md | harkness-run LocalBroker is an in-process workspace authority object, not a network service. Required milestone: A separately reviewed public network service contract and implementation. |

Presence checks are necessary but not sufficient for activation. The candidate gate also requires the full repository suite, build/typecheck, source–dist parity, a clean authority, and impacted-consumer receipts.
