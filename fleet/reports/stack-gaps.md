# Stack gaps and migration pressure

Generated from a static, read-only scan at 2026-08-18T12:58:05.264Z. Paths are redacted; no sibling project code was executed.

## Verified capability ceiling

| Capability | Status | Enforcement | Limitation |
|---|---|---|---|
| kernel-ir-sqlite | implemented-and-verified | n/a | This is reusable deterministic substrate, not a complete application framework. |
| renown-r1-r4 | implemented-and-verified | n/a | The current dirty v0.4/v0.5 work and renown-rnd boundary debt prevent fleet activation until reconciled. |
| harkness-m3-advisory | implemented-and-verified | advisory | Current Harkness preflights filesystem and proc.exec decisions but does not establish an OS sandbox. |
| writ-m4 | implemented-and-verified | n/a | Writ governs Git-backed textual history and desks; it is not an application database or media store. |
| memore-m5 | unavailable | n/a | No Memore package exists. Required milestone: M5 implementation and conformance suite. |
| sprint-m6 | unavailable | n/a | No ratified, tracked Sprint implementation and conformance evidence exists; the current package directory is untracked work and cannot be treated as fleet capability. Required milestone: M6 implementation and conformance suite. |
| harken-m7 | unavailable | n/a | No Harken package exists. Required milestone: M7 implementation and conformance suite. |
| written-m8 | unavailable | n/a | No Written package exists. Required milestone: M8 implementation and conformance suite. |
| harkness-native-landlock | unavailable | n/a | The Fleet Fabric Linux sandbox is an OS control independent of current Harkness enforcement. Required milestone: M12 native Linux enforcement. |
| remote-stack-broker | unavailable | n/a | harkness-run LocalBroker is an in-process workspace authority object, not a network service. Required milestone: A separately reviewed public network service contract and implementation. |

Only `implemented-and-verified` capabilities may appear as current functionality. A missing capability is either an ordinary non-type addition or a protected-type proposal; the latter stops before implementation.

## Prioritized recurring gaps

| Gap | Consumers/briefs exerting pressure | Recurrence |
|---|---|---:|
| Native collector containment | fox-listening-7-16-26, funding-directory-8-11-26, harvard-ail-tracker-5-31-26 | 3 |
| Native containment | comms-pipeline-revive-5-23-26, darkroom-8-17-26, spine-go-live-5-23-26 | 3 |
| Durable Sprint scheduling | fox-campaign-7-16-26, spine-go-live-5-23-26 | 2 |
| Native importer containment | winnow-sarthak-v2, winnow-shreya | 2 |
| Native no-egress containment | audio-feedback-render-8-5-26, dictation-studio | 2 |
| A networked daemon and native containment are unavailable. | darkroom-8-17-26 | 1 |
| Bounded recursive processing | darkroom-8-17-26 | 1 |
| Canonical long-running daemon | darkroom-8-17-26 | 1 |
| Canonical remote broker | sovereign-ops-5-31-26 | 1 |
| Course workflow orchestration and learner memory require unavailable Sprint and Memore capabilities. | learn-haven | 1 |
| Durable claim-resolution Sprint workflows | salt-anglers-8-15-26 | 1 |
| Durable fetch-repair-match Sprint workflows | funding-directory-8-11-26 | 1 |
| Durable Sprint capture-analysis-export workflow | dictation-studio | 1 |
| Durable Sprint derivation workflows | capture-rig-8-17-26 | 1 |
| Durable Sprint diff-review-delivery workflows | winnow-sarthak-v2 | 1 |
| Durable Sprint execution | sovereign-ops-5-31-26 | 1 |
| Durable Sprint fetch-normalize-publish workflows | alaska-bound | 1 |
| Durable Sprint ingestion workflow | comms-pipeline-revive-5-23-26 | 1 |
| Durable Sprint ingestion/review workflows | winnow-shreya | 1 |
| Durable Sprint monitoring | fox-listening-7-16-26 | 1 |
| Durable Sprint refresh workflow | harvard-ail-tracker-5-31-26 | 1 |
| Durable Sprint render workflow | fox-video-7-16-26 | 1 |
| Durable Sprint transcription/render workflow | audio-feedback-render-8-5-26 | 1 |
| Future opt-in Memore and durable Sprint workflows are unavailable. | rough-harbors | 1 |
| Its game-agent lifecycle exceeds current Harkness FS/process scope. | analog-futures | 1 |
| Native Harkness containment | sovereign-ops-5-31-26 | 1 |
| Native media-tool containment | fox-video-7-16-26 | 1 |
| Native model/network containment | anti-determination-7-21-26 | 1 |
| Native network and credential containment for collectors | alaska-bound | 1 |
| Native network/action containment | fox-campaign-7-16-26 | 1 |
| Native process and filesystem containment | capture-rig-8-17-26 | 1 |
| Process, Memore, and Sprint companion contracts remain hypotheses until canonical capabilities ship. | ai-skill-creation | 1 |
| Public Renown RND boundary required by the bridge must be supplied canonically. | mita | 1 |
| Recurring Sprint measurement workflows | doctrine-engine-build-brief-link | 1 |
| Recurring Sprint monitoring workflow | funder-interest-monitor-8-5-26 | 1 |
| Recurring Sprint refresh workflow | frontier-census-5-24-26 | 1 |

Recurrence is a prioritization input, not the objective. A high-impact one-off may outrank a recurring low-value gap, and “no stack change” is valid.

## Initial migration-pressure order

1. **mita** — replace product-source imports, package-manager copies, and local canonical replicas with public current-stack boundaries.
2. **ai-skill-creation** — remove the accepted ancestor revision and keep Process/Memore/Sprint companion contracts as hypotheses.
3. **Proctor** — remove the legacy `../soverain` provider.
4. **Athena** — remove vendored Harkness/Proctor and historical Renown recreation instructions.
5. **Analog Futures** — either map observable behavior onto current advisory Harkness or rename the independent lifecycle abstraction.
6. **Capture One** — either consume a canonical non-TypeScript boundary or rename parallel Renown concepts.

External repositories remain read-only; each migration packet is guidance plus a compatibility gate, not a claim that the violation was remediated.
