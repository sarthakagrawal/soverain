# Shore completion audit

This audit maps the approved Shore plan to executable evidence in the current
tree. `PASS` means the behavior exists and has a direct test or demo. `HUMAN
GATE` means repository policy reserves the required contract or authority
surface for a human-only session. `FUTURE` means the approved plan itself pins
the behavior to a later Soverain milestone.

## Build 1 — Shoreline

| Requirement | Status | Evidence |
|---|---|---|
| Node 24 standalone app, loopback only, no account/backend | PASS | `src/server.ts`; loopback refusal and Node smoke tests |
| Shore-only product name | PASS | static UI test and legacy normalization test |
| Named, frozen Writ desks only | PASS | `src/corpus.ts`; selected/unselected privacy canary |
| Generic Writ blob and history reads | HUMAN GATE | draft `@soverain/writ-core` surfaces; proposal §Project need |
| Append-only corpus grant, egress policy, revocation | PASS | store and server tests; identical requests replay idempotently; revoked identity fails closed |
| Temporary content-addressed packet outside policy root | PASS | mode-0600 packet test and demo |
| Exact packet approval before optional judge execution | PASS | clean-room fake-spawner integration test |
| Derived-cache deletion without deleting Writ history | PASS | HTTP cache test |
| Native containment claim | FUTURE | explicitly refused until M12; advisory label is tested |

## Build 2 — Soundings

| Requirement | Status | Evidence |
|---|---|---|
| Separate Shore-derived Writ/Renown corpus | PASS for storage; HUMAN GATE for canonical writer | `src/store.ts`; Renown writer ownership proposal |
| Exact Writ commit/blob/path/UTF-8 span and quote digest | PASS | Unicode exact-span and tamper tests |
| Supports, contradicts, limits | PASS | closed validator plus contradiction-retention test |
| Every published join verifies | PASS | compilation reopens every pinned blob and verifies every span |
| Coverage records visible and excluded universe | PASS | coverage tests and reading UI |
| No free-floating claim | PASS | unavailable-evidence and same-domain-support rejection |
| Quiet local evidence disclosure and search | PASS | HTTP/UI browser acceptance and selected-grant search canary |
| Raw excerpts excluded from ordinary portable data | PASS | portable reading/review tests |

## Build 3 — Sealed Reading

| Requirement | Status | Evidence |
|---|---|---|
| Frozen manifest, injected judge/spawner, run log, resume, no promotion | PASS as draft; HUMAN GATE for M6 activation | `packages/sprint-core`; Sprint tests; proposal documents terminal-attempt ambiguity |
| Extract → hypothesize → score → seal → render | PASS | `src/reading.ts` and all-build demo |
| Judge cannot score, anchor, or publish | PASS | closed output parser and unavailable-ID fixture tests |
| Deterministic support separate from bounded bet | PASS | score tests; reading leaf-mutation test |
| Three anchors and seeded remainder; bets hidden | PASS | compiler and browser UI |
| Recorded model output re-renders without live model | PASS | Writ-backed judge output and candidate/subject binding tests |
| Every digest-bearing manifest input is load-bearing | PASS | recursive manifest-draft mutation test |
| Timestamp/event envelope and durable blocked→passed attempt history | HUMAN GATE | protected M6 adjudication in proposal |

## Build 4 — Hearing

| Requirement | Status | Evidence |
|---|---|---|
| Four verdicts; only true/false score | PASS | calibration tests and UI |
| Real response time, immutable claim, successor correction | PASS | resolution, restart, and proposition-preservation property tests |
| Resolver-specific durable drafts | PASS | Writ-backed draft restart/isolation tests; no `localStorage` |
| Optional evidence challenge scoped to cited spans | PASS | API and direct protocol tests |
| Claims-only review by default; explicit excerpt opt-in | PASS | scoped pack tests and two distinct UI export actions |
| Tamper rejection and duplicate-import idempotence | PASS | bundle/pack tests and demo |
| Self/reader comparison without authority claim | PASS | disagreement UI over the same reading seal |
| Legacy REPORT, verdicts, notes, timestamps, and free edits | PASS | legacy import tests; free edits become durable self drafts |

## Build 5 — Tide Table

| Requirement | Status | Evidence |
|---|---|---|
| Stable handles and exact proposition versions | PASS for initial/clarify/narrow/widen | lineage tests and existing-handle UI selector |
| Rename, split, merge, explicit contradiction identity | HUMAN GATE | protected Renown lineage schema/writer proposal; split/merge fail closed |
| On-open queue without scheduler | PASS | unresolved, evidence change, interpretation correction, meaning change, possible user change, confidence change, poor-calibration tests |
| Calibration segmented by scorer/domain/coverage/role | PASS | independent-axis segmentation test |
| Sample floor and accessible reliability disclosure | PASS | suppressed-bin tests and conditional reliability table |
| Sealed competing hypothesis and prediction | PASS | reading seal includes both |
| Append-only future prediction outcome | HUMAN GATE | needs a protected relation/record; no field is overloaded |
| No automatic Memore/Harkness/action promotion | PASS | no import or route exists; explicit product copy and demo assertion boundary |
| Explicit Memore “adopt as practice” | FUTURE | M5 dependency, deliberately absent |

## Engineering contract

| Requirement | Status | Evidence |
|---|---|---|
| Six ArkType runtime records and TS inference | PASS as draft; HUMAN GATE for protected authorship | `src/contracts.ts` |
| Six generated JSON Schemas | HUMAN GATE | current ArkType predicates are not projectable; alternatives in proposal |
| Public `@soverain/*` imports only | PASS | import sweep; no product-side Git command |
| Public Renown append-version operation | HUMAN GATE | current demonstration writer must be replaced before activation |
| Pure schema/canonical/digest/score tests | PASS | Shore and Sprint unit suites |
| Property tests for resolver isolation/version preservation | PASS | seeded fast-check hearing suite |
| Privacy canary through packet/search/judge/report/export | PASS | corpus and clean-room suites |
| Recorded judges only in CI | PASS | fake spawner and recorded Sprint judge fixtures |
| Five-build executable demo | PASS in current tree | `demos/all.ts` prints five build gates and a final acceptance marker |
| Repository-wide regression sweep | HUMAN GATE only | 1392/1393 pass; sole red is the frozen M4 exact-export assertion rejecting the proposed Writ public read/history exports |
| Fresh-clean-checkout execution and Fleet compatibility receipt | HUMAN GATE | impossible before protected files are human-authored, committed, and activated |
| Native/advisory parity | FUTURE | M12 dependency |
| Accessibility and responsive acceptance | PASS | static checks plus final in-app browser verification at desktop and 390px: no horizontal overflow, duplicate IDs, or unnamed controls; visible 3px focus outline and captioned calibration table |

## Activation decision

The product implementation is executable, but canonical activation is not
complete while any `HUMAN GATE` remains. The authoritative request and the
smallest acceptance experiment are in
`fleet/type-change-proposals/shore-stack-boundaries.md`. No protected file is
staged, committed, signed, or promoted by this audit.
