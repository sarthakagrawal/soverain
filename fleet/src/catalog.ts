import type {
  BuildBriefRecord,
  Confidence,
  ReadinessState,
  UsageChannel,
  UsageLevel,
} from "./model.ts";

export interface ProjectSeed {
  readonly usageLevel?: UsageLevel;
  readonly usageChannels?: readonly UsageChannel[];
  readonly lifecycle?: string;
  readonly readiness?: ReadinessState;
  readonly p90HumanMinutes?: number | null;
  readonly machineMinutes?: number | null;
  readonly readinessBlockers?: readonly string[];
  readonly confidence?: Confidence;
  readonly capabilities?: readonly string[];
  readonly observableOutcome?: string | null;
  readonly acceptanceCommand?: string | null;
  readonly stackGaps?: readonly string[];
  readonly violations?: readonly string[];
  readonly notes?: readonly string[];
}

const TODAY = "2026-08-18";

export const PROJECT_SEEDS: Readonly<Record<string, ProjectSeed>> = {
  soverain2: {
    usageLevel: "operational",
    usageChannels: ["runtime-library", "tooling-build-ci", "operations", "data-schema"],
    lifecycle: "canonical-stack",
    readiness: "not-qualified",
    readinessBlockers: [
      "Current checkout is dirty and contains untracked work.",
      "Protected-surface manifest is not human-ratified.",
      "Current Git history is unsigned and the configured remote is stale.",
      "renown-rnd currently violates the public-root package boundary.",
    ],
    confidence: "high",
    capabilities: ["renown-r1-r4", "harkness-m3-advisory", "writ-m4", "kernel-ir-sqlite"],
    observableOutcome: "One governed source authority can be tested against every registered consumer before activation.",
    acceptanceCommand: "bun run fleet:gate -- --candidate .",
    violations: ["packages/renown-rnd currently deep-imports renown-core/src and exports source rather than a clean public package boundary."],
  },
  mita: {
    usageLevel: "integrated",
    usageChannels: ["runtime-library", "tooling-build-ci", "copied-legacy-violation"],
    lifecycle: "active-consumer-migration-required",
    readiness: "under-three-hours-estimate-unverified",
    p90HumanMinutes: 120,
    machineMinutes: 60,
    readinessBlockers: ["Dynamic Linux verification has not run."],
    confidence: "high",
    capabilities: ["renown-r1-r4", "harkness-m3-advisory", "kernel-ir-sqlite"],
    observableOutcome: "Renown-backed bridge behavior remains available without product-source imports or local canonical type replicas.",
    acceptanceCommand: "bun test",
    stackGaps: ["Public Renown RND boundary required by the bridge must be supplied canonically."],
    violations: [
      "Uses file: dependencies that a package manager may materialize as copies.",
      "Deep-imports products/renown-vscode/src internals.",
      "Carries local Memoir/prototype type definitions adjacent to canonical concepts.",
    ],
  },
  "ai-skill-creation": {
    usageLevel: "integrated",
    usageChannels: ["runtime-library", "tooling-build-ci", "data-schema", "copied-legacy-violation"],
    lifecycle: "active-conformance-consumer-migration-required",
    readiness: "under-three-hours-estimate-unverified",
    p90HumanMinutes: 90,
    machineMinutes: 45,
    readinessBlockers: ["Dynamic Linux verification has not run."],
    confidence: "high",
    capabilities: ["renown-r1-r4", "writ-m4", "kernel-ir-sqlite"],
    observableOutcome: "Corpus compilation exercises the current canonical public entrypoints and rejects stale stack assumptions.",
    acceptanceCommand: "bun test",
    violations: ["A local lock accepts an ancestor stack revision, creating an application-specific compatibility pin."],
    stackGaps: ["Process, Memore, and Sprint companion contracts remain hypotheses until canonical capabilities ship."],
  },
  rough_harbors: {
    usageLevel: "planned",
    usageChannels: ["spec-planned"],
    lifecycle: "spec-only",
    readiness: "not-qualified",
    confidence: "high",
    capabilities: ["renown-r1-r4", "writ-m4", "harkness-m3-advisory"],
    observableOutcome: "Correspondence carries inspectable source identity and governed projections without weakening privacy boundaries.",
    acceptanceCommand: null,
    stackGaps: ["Future opt-in Memore and durable Sprint workflows are unavailable."],
  },
  "learn-haven": {
    usageLevel: "planned",
    usageChannels: ["spec-planned"],
    lifecycle: "spec-only",
    readiness: "not-qualified",
    confidence: "high",
    capabilities: ["renown-r1-r4", "writ-m4", "harkness-m3-advisory"],
    observableOutcome: "Learning materials retain source-span, rights, review, and derivation provenance.",
    acceptanceCommand: null,
    stackGaps: ["Course workflow orchestration and learner memory require unavailable Sprint and Memore capabilities."],
  },
  "darkroom-8-17-26": {
    usageLevel: "planned",
    usageChannels: ["spec-planned"],
    lifecycle: "proposed-build-brief",
    readiness: "not-qualified",
    confidence: "high",
    capabilities: ["renown-r1-r4", "harkness-m3-advisory"],
    observableOutcome: "Authors edit source-addressed Renown sequences through a dedicated graph and projection workflow.",
    acceptanceCommand: null,
    stackGaps: ["A networked daemon and native containment are unavailable."],
  },
  soverain: {
    usageLevel: "stub-legacy",
    usageChannels: ["copied-legacy-violation"],
    lifecycle: "legacy-provider-never-valid",
    readiness: "not-qualified",
    confidence: "high",
    violations: ["Distinct legacy @soverain/stack implementation must never satisfy a dependency."],
  },
  "soverain-bundles": {
    usageLevel: "stub-legacy",
    usageChannels: ["copied-legacy-violation"],
    lifecycle: "legacy-provider-never-valid",
    readiness: "not-qualified",
    confidence: "high",
    violations: ["Distinct legacy stack tree is migration evidence only and must never satisfy a dependency."],
  },
  proctor: {
    usageLevel: "stub-legacy",
    usageChannels: ["runtime-library", "copied-legacy-violation"],
    lifecycle: "legacy-consumer-migration-required",
    readiness: "under-three-hours-estimate-unverified",
    p90HumanMinutes: 120,
    machineMinutes: 30,
    readinessBlockers: ["Legacy dependency must be migrated before compliance can be claimed."],
    confidence: "high",
    violations: ["Depends on ../soverain/packages/adversary rather than the canonical stack."],
  },
  athena: {
    usageLevel: "stub-legacy",
    usageChannels: ["runtime-library", "spec-planned", "copied-legacy-violation"],
    lifecycle: "preview-live-legacy-migration-required",
    readiness: "reported-live-unverified",
    readinessBlockers: ["Live endpoint and provider state are unverified.", "Vendored Harkness and Proctor shims must be removed."],
    confidence: "high",
    violations: [
      "Vendors a 0.0.0-athena-shim Harkness implementation.",
      "Carries instructions to recreate Renown from historical drafts rather than public packages.",
    ],
  },
  "analog-futures": {
    usageLevel: "stub-legacy",
    usageChannels: ["operations", "copied-legacy-violation"],
    lifecycle: "local-operator-ready-semantic-stub",
    readiness: "under-three-hours-estimate-unverified",
    p90HumanMinutes: 60,
    machineMinutes: 30,
    readinessBlockers: ["Dynamic Linux verification has not run."],
    confidence: "high",
    violations: ["Defines a local HarknessStub and explicitly avoids the canonical package."],
    stackGaps: ["Its game-agent lifecycle exceeds current Harkness FS/process scope."],
  },
  "capture-one": {
    usageLevel: "stub-legacy",
    usageChannels: ["data-schema", "copied-legacy-violation"],
    lifecycle: "local-operator-ready-parallel-concepts",
    readiness: "under-three-hours-estimate-unverified",
    p90HumanMinutes: 90,
    machineMinutes: 30,
    readinessBlockers: ["Dynamic Linux verification has not run."],
    confidence: "high",
    violations: ["Python renown-sequence selectors and anchor concepts parallel canonical Renown without importing it."],
  },
  harkness: {
    usageLevel: "name-only",
    usageChannels: [],
    lifecycle: "independent-name-collision",
    readiness: "unknown",
    confidence: "high",
    notes: ["Package identity is donoharn; it is not the canonical Harkness implementation."],
  },
  foxtastic: {
    usageLevel: "integrated",
    usageChannels: ["runtime-library", "tooling-build-ci", "data-schema", "operations"],
    lifecycle: "wholenest-external-fleet-consumer",
    readiness: "under-three-hours-estimate-unverified",
    p90HumanMinutes: 150,
    machineMinutes: 60,
    readinessBlockers: ["Dynamic Linux rootless-Podman verification has not run."],
    confidence: "medium",
    capabilities: ["renown-r1-r4", "harkness-m3-advisory", "fleet-compatibility-receipts"],
    observableOutcome: "Wholenest can freeze, independently review, and promote an assigned static-site change while retaining canonical Renown and advisory Harkness evidence.",
    acceptanceCommand: "npm run verify:soverain",
    notes: ["The filesystem project id remains foxtastic until the checkout directory is renamed; its public product and package identity is Wholenest."],
  },
  "soverain3-public-website": {
    usageLevel: "name-only",
    usageChannels: [],
    lifecycle: "static-release-candidate-brand-only",
    readiness: "under-three-hours-estimate-unverified",
    p90HumanMinutes: 120,
    machineMinutes: 45,
    readinessBlockers: ["Deployment credentials and current target are unverified."],
    confidence: "medium",
    observableOutcome: "A release receipt makes public-site source attribution and publisher scope inspectable.",
    acceptanceCommand: "npm run build",
    capabilities: ["renown-r1-r4", "writ-m4", "harkness-m3-advisory"],
  },
  "personal-jumpstart": {
    usageLevel: "mention",
    usageChannels: ["operations"],
    lifecycle: "operational-reference-only",
    readiness: "unknown",
    confidence: "high",
  },
  notion_automation: {
    usageLevel: "mention",
    usageChannels: ["spec-planned"],
    lifecycle: "stale-worktree-reference-only",
    readiness: "unknown",
    confidence: "high",
  },
  "article.one-launch": {
    usageLevel: "none",
    usageChannels: [],
    lifecycle: "reported-live-publication",
    readiness: "reported-live-unverified",
    readinessBlockers: ["Current HTTP, DNS, and provider deployment evidence has not yet been captured."],
    confidence: "medium",
    capabilities: ["renown-r1-r4", "writ-m4", "harkness-m3-advisory"],
    observableOutcome: "Each publication artifact is traceable to its governed source snapshot and publisher authority.",
    acceptanceCommand: "npm run build",
  },
  "article.one": {
    usageLevel: "none",
    usageChannels: [],
    lifecycle: "reported-live-publication-and-preview-workspace",
    readiness: "reported-live-unverified",
    readinessBlockers: ["Current HTTP, DNS, and provider deployment evidence has not yet been captured."],
    confidence: "medium",
    capabilities: ["renown-r1-r4", "writ-m4", "harkness-m3-advisory"],
    observableOutcome: "Editorial claims, source attribution, and release snapshots remain inspectable through publication and preview builds.",
    acceptanceCommand: "npm run build",
  },
  "alaska-bound": {
    usageLevel: "none",
    usageChannels: [],
    lifecycle: "implemented-alaska-and-aurora-preview-reported-live-unverified",
    readiness: "reported-live-unverified",
    readinessBlockers: [
      "No current public preview endpoint, HTTP/DNS evidence, or provider deployment state was established.",
      "Production credentials, persistence target, email delivery, and deployment ownership remain unresolved.",
      "The documented root and standalone Aurora acceptance commands have not run in the Linux sandbox.",
    ],
    confidence: "high",
    capabilities: ["renown-r1-r4", "writ-m4", "harkness-m3-advisory"],
    observableOutcome: "Forecast and generated-page claims retain upstream NOAA source identity, freshness, transformation history, and a publisher approval boundary.",
    acceptanceCommand: "npm test && npm run build && cd aurora-forecast-mvp && npm run typecheck && npm test && npm run build",
    stackGaps: ["Durable Sprint fetch-normalize-publish workflows", "Native network and credential containment for collectors"],
  },
};

const STATIC_RELEASES = [
  "article-one-public-site-v2",
  "take5-public-website",
  "hard6-public-website",
  "ursa2-public-website",
  "where4-public-website",
  "v51",
  "sarthakagrawal.github.io",
  "sarthak.one",
] as const;

for (const id of STATIC_RELEASES) {
  (PROJECT_SEEDS as Record<string, ProjectSeed>)[id] = {
    usageLevel: "none",
    usageChannels: [],
    lifecycle: "static-release-candidate",
    readiness: "under-three-hours-estimate-unverified",
    p90HumanMinutes: 120,
    machineMinutes: 45,
    readinessBlockers: ["Current build and deployment credentials have not been verified in the Linux sandbox."],
    confidence: "medium",
    capabilities: ["renown-r1-r4", "writ-m4", "harkness-m3-advisory"],
    observableOutcome: "Build-time source provenance and publisher scope are inspectable without shipping a Soverain runtime solely for compliance.",
    acceptanceCommand: "npm run build",
  };
}

const APP_CANDIDATES = ["435-news", "handlethis", "intoindrasnet", "hermes"] as const;
for (const id of APP_CANDIDATES) {
  (PROJECT_SEEDS as Record<string, ProjectSeed>)[id] = {
    usageLevel: "none",
    usageChannels: [],
    lifecycle: "application-deployment-candidate",
    readiness: "under-three-hours-estimate-unverified",
    p90HumanMinutes: 150,
    machineMinutes: 90,
    readinessBlockers: ["Credentials, provider state, and dynamic Linux verification remain unverified."],
    confidence: "medium",
    capabilities: ["renown-r1-r4", "writ-m4", "harkness-m3-advisory"],
    observableOutcome: "Collectors and publication decisions retain attributable sources while operator commands are scoped and receipted.",
    acceptanceCommand: "npm run build",
  };
}

const LOCAL_READY = ["yes-auntie", "hr", "term_of_art", "golive", "draft-preview", "build-metrics", "combine_json_files"] as const;
for (const id of LOCAL_READY) {
  (PROJECT_SEEDS as Record<string, ProjectSeed>)[id] = {
    usageLevel: "none",
    usageChannels: [],
    lifecycle: "local-operator-ready-candidate",
    readiness: "under-three-hours-estimate-unverified",
    p90HumanMinutes: 120,
    machineMinutes: 45,
    readinessBlockers: ["Dynamic Linux verification has not run."],
    confidence: "medium",
    observableOutcome: null,
    acceptanceCommand: null,
    notes: ["No meaningful Soverain integration has yet been demonstrated; policy conflict requires human review if no outcome emerges."],
  };
}

export const FALSE_POSITIVE_PROJECTS = new Set([
  "yes-auntie",
  "langfuse",
  "spectastic",
  "hermes",
  "article.one-public-site-deprecated",
  "cosmo",
  "delphi",
  "the_recursive_self",
]);

interface BriefSeed {
  readonly relationship: BuildBriefRecord["relationship"];
  readonly matchedProjects: readonly string[];
  readonly usableNow: readonly string[];
  readonly ordinaryStackGaps: readonly string[];
  readonly protectedTypeProposals?: readonly string[];
  readonly developmentHypothesis: string;
  readonly userHypothesis: string;
  readonly acceptanceExperiment: string;
}

export const BRIEF_SEEDS: Readonly<Record<string, BriefSeed>> = {
  "anti-determination-7-21-26": {
    relationship: "in-build",
    matchedProjects: [],
    usableNow: ["Renown source-span and transformation identity", "Writ journal/mirror revision receipts", "advisory Harkness local-versus-cloud model scopes"],
    ordinaryStackGaps: ["Native model/network containment"],
    developmentHypothesis: "The built deterministic antonym spine can become a regression consumer for source-addressed transformations without moving model judgment into the record.",
    userHypothesis: "A writer can inspect exactly which noun changed, its source span, candidate set, selection evidence, and whether any text left the machine.",
    acceptanceExperiment: "For a journal fixture, reproduce every noun replacement from the original span, WordNet candidates, selected antonym, and an egress receipt while leaving unsupported nouns byte-identical.",
  },
  "audio-feedback-render-8-5-26": {
    relationship: "shipped",
    matchedProjects: [],
    usableNow: ["Renown audio/transcript/feedback span identity", "Writ draft and correction history", "advisory Harkness local transcription scopes"],
    ordinaryStackGaps: ["Native no-egress containment", "Durable Sprint transcription/render workflow"],
    developmentHypothesis: "The shipped pipeline can pressure-test verbatim lineage across audio, transcript corrections, compression, and rendered feedback.",
    userHypothesis: "A reviewer can trace every published feedback phrase to an exact transcript/audio span and see every ASR correction.",
    acceptanceExperiment: "Render one fixture clip and prove every output phrase is a source substring or a recorded correction with an inspectable derivation chain.",
  },
  "dictation-studio": {
    relationship: "greenfield",
    matchedProjects: [],
    usableNow: ["Renown argument-unit spans, tags, and source identity", "Writ session/export/correction history", "advisory Harkness microphone, model, and export scopes"],
    ordinaryStackGaps: ["Durable Sprint capture-analysis-export workflow", "Native no-egress containment"],
    developmentHypothesis: "A local dictation app tests whether Renown can preserve stable unit identity while transcripts and user-authored rewrites evolve independently.",
    userHypothesis: "A speaker can move from audio to arguments, ratings, rewrites, and exports without losing the original words or confusing model tags with personal judgment.",
    acceptanceExperiment: "Kill the local model mid-session and verify transcription continues, units retain source spans, user ratings remain human-only, and export history is reproducible.",
  },
  "capture-rig-8-17-26": {
    relationship: "greenfield",
    matchedProjects: [],
    usableNow: ["Writ-governed media manifests and transcript revisions", "Renown timeline/transcript anchors", "advisory Harkness recorder/transcriber scopes"],
    ordinaryStackGaps: ["Durable Sprint derivation workflows", "Native process and filesystem containment"],
    developmentHypothesis: "Immutable media stays outside Writ while derived artifacts gain stable provenance and bounded transformation steps.",
    userHypothesis: "A user can navigate from a transcript claim to the exact recording interval and derivation receipt.",
    acceptanceExperiment: "Given a transcript sentence, resolve its source interval and reproduce its derivation without granting the transcriber write access to media originals.",
  },
  "darkroom-8-17-26": {
    relationship: "greenfield",
    matchedProjects: [],
    usableNow: ["Renown parsing, graph/index/query, identities, LSP/MCP, and VS Code authoring", "advisory Harkness scope templates"],
    ordinaryStackGaps: ["Canonical long-running daemon", "Bounded recursive processing", "Native containment"],
    developmentHypothesis: "Darkroom becomes the strongest direct pressure test for clean public Renown authoring and projection boundaries.",
    userHypothesis: "An author can edit source-addressed semantic sequences and inspect every generated Markdown projection.",
    acceptanceExperiment: "Edit one Renown sequence and verify deterministic graph, diagnostics, and Markdown projection changes from public APIs only.",
  },
  "doctrine-engine-build-brief-link": {
    relationship: "greenfield",
    matchedProjects: ["doctrine-engine"],
    usableNow: ["Renown doctrine/evidence identities and calibration", "Writ version history", "advisory Harkness checks"],
    ordinaryStackGaps: ["Recurring Sprint measurement workflows"],
    developmentHypothesis: "Doctrine changes become explicit, attributable, and measurable rather than silently editing operational guidance.",
    userHypothesis: "Operators can see what doctrine changed, why, and which measurements support it.",
    acceptanceExperiment: "Change a doctrine statement and produce a reproducible diff, evidence links, calibration result, and bounded evaluation receipt.",
  },
  "funding-directory-8-11-26": {
    relationship: "greenfield",
    matchedProjects: [],
    usableNow: ["Renown field-level provenance", "Writ collector/config snapshots", "advisory Harkness collectors"],
    ordinaryStackGaps: ["Durable fetch-repair-match Sprint workflows", "Native collector containment"],
    developmentHypothesis: "Every normalized funding field remains traceable to a source and repair decision.",
    userHypothesis: "A researcher can inspect why an opportunity matched and verify every populated field.",
    acceptanceExperiment: "For a sampled opportunity, trace each high-value field and match score to fetched evidence and deterministic normalization steps.",
  },
  "salt-anglers-8-15-26": {
    relationship: "greenfield",
    matchedProjects: [],
    usableNow: ["Renown claim identity, lineage, calibration, and evidence relations", "Writ freeze-before-evidence receipt", "advisory Harkness resolution scopes"],
    ordinaryStackGaps: ["Durable claim-resolution Sprint workflows"],
    developmentHypothesis: "Freezing claims before evidence reduces hindsight rewriting while preserving inspectable resolution lineage.",
    userHypothesis: "Users can distinguish the original claim, later evidence, calibration, and final resolution.",
    acceptanceExperiment: "Freeze a claim, add conflicting evidence, and prove the original bytes, evidence lineage, calibration, and resolution remain independently inspectable.",
  },
  "sovereign-ops-5-31-26": {
    relationship: "greenfield",
    matchedProjects: [],
    usableNow: ["Advisory Harkness command allowlists", "Writ command/output receipts", "Renown command provenance"],
    ordinaryStackGaps: ["Native Harkness containment", "Durable Sprint execution", "Canonical remote broker"],
    developmentHypothesis: "High-risk remote operations give concrete, measurable pressure for native Linux enforcement and trustworthy receipts.",
    userHypothesis: "An operator can issue a constrained command and inspect the authority, source, output, and recovery path.",
    acceptanceExperiment: "Attempt allowed and denied remote actions in a disposable Linux host and prove OS denial, append-only receipts, and a tested recovery path.",
  },
  "comms-pipeline-revive-5-23-26": {
    relationship: "revive-extension",
    matchedProjects: [],
    usableNow: ["Renown source identity", "Writ configuration history", "advisory Harkness import/export scopes"],
    ordinaryStackGaps: ["Durable Sprint ingestion workflow", "Native containment"],
    developmentHypothesis: "A revived communications silo can preserve message provenance and isolate import/export privileges.",
    userHypothesis: "Operators can audit where a message came from and which process handled it without exposing the full archive.",
    acceptanceExperiment: "Import a fixture message, trace its source and transformations, and prove an export worker cannot read unrelated conversations.",
  },
  "frontier-census-5-24-26": {
    relationship: "revive-extension",
    matchedProjects: [],
    usableNow: ["Renown evidence identity and calibration", "Writ census snapshots", "advisory Harkness collectors"],
    ordinaryStackGaps: ["Recurring Sprint refresh workflow"],
    developmentHypothesis: "A shipped census can become a regression consumer for evidence lineage and repeatable refreshes.",
    userHypothesis: "Readers can inspect the evidence and uncertainty behind every capability rating.",
    acceptanceExperiment: "Refresh one provider entry and reproduce the rating change from source evidence and calibration rules.",
  },
  "funder-interest-monitor-8-5-26": {
    relationship: "shipped",
    matchedProjects: [],
    usableNow: ["Renown source and match provenance", "Writ snapshot receipts", "advisory Harkness collectors"],
    ordinaryStackGaps: ["Recurring Sprint monitoring workflow"],
    developmentHypothesis: "The shipped monitor is a regression consumer, not a greenfield justification for speculative types.",
    userHypothesis: "A funder-fit alert explains which current evidence caused the match.",
    acceptanceExperiment: "For one alert, reproduce its match from source evidence and confirm an evidence change updates the explanation.",
  },
  "sarthak-one-lenses-8-15-26": {
    relationship: "revive-extension",
    matchedProjects: ["sarthak.one"],
    usableNow: ["Renown content/lens identities", "Writ publication snapshots", "advisory Harkness publisher scopes"],
    ordinaryStackGaps: [],
    developmentHypothesis: "Lens projections can be generated from one governed source without becoming divergent content forks.",
    userHypothesis: "Readers can switch lenses while retaining the same source identity and provenance.",
    acceptanceExperiment: "Render two lenses from one source and prove their shared source identity, distinct projection receipts, and deterministic rebuilds.",
  },
  "sarthak-one-recovery-8-11-26": {
    relationship: "revive-extension",
    matchedProjects: ["sarthak.one"],
    usableNow: ["Writ recovery snapshots", "Renown source provenance", "advisory Harkness release scopes"],
    ordinaryStackGaps: [],
    developmentHypothesis: "Recovery and release become one governed, reproducible path rather than a one-off restoration.",
    userHypothesis: "The recovered site can show which source state produced the live artifact.",
    acceptanceExperiment: "Rebuild the release from its governed source snapshot and compare the resulting artifact digest.",
  },
  "spine-go-live-5-23-26": {
    relationship: "revive-extension",
    matchedProjects: [],
    usableNow: ["Writ operational receipts", "Renown job provenance", "advisory Harkness script scopes"],
    ordinaryStackGaps: ["Durable Sprint scheduling", "Native containment"],
    developmentHypothesis: "Existing launchd jobs become inspectable inputs to the Linux-first recurring-work pressure test.",
    userHypothesis: "The operator can see what ran, under which source state, and why a retry or recovery occurred.",
    acceptanceExperiment: "Run one fixture job and reproduce its input, authority, output, retry, and recovery evidence without modifying the original project.",
  },
  "fox-campaign-7-16-26": {
    relationship: "in-build",
    matchedProjects: ["foxtastic"],
    usableNow: ["Renown account/post/source provenance", "Writ approval and publication history", "advisory Harkness publish allowlists"],
    ordinaryStackGaps: ["Native network/action containment", "Durable Sprint scheduling"],
    developmentHypothesis: "The built approval harness is a concrete pressure test for separating authored content, approval authority, and publishing effects.",
    userHypothesis: "The operator and audience can inspect authorship, disclosure, approval, and publication lineage for every persona post.",
    acceptanceExperiment: "Prove no route can publish without human approval or create engagement between operator-owned accounts, while every posted artifact retains source and approval receipts.",
  },
  "fox-listening-7-16-26": {
    relationship: "revive-extension",
    matchedProjects: ["fox-social-listening"],
    usableNow: ["Renown source/mention identity and calibration", "Writ crawl and review snapshots", "advisory Harkness collector scopes"],
    ordinaryStackGaps: ["Durable Sprint monitoring", "Native collector containment"],
    developmentHypothesis: "Listening data can remain attributable through collection, deduplication, triage, and reply drafting without allowing collectors to become publishers.",
    userHypothesis: "An operator can see why an item needs attention and trace it to the exact public source before approving any response.",
    acceptanceExperiment: "Collect a fixture corpus, reproduce deduplication and triage, and prove the collector/reply-drafter cannot publish or read unrelated data.",
  },
  "fox-video-7-16-26": {
    relationship: "greenfield",
    matchedProjects: [],
    usableNow: ["Renown scene, caption, and source-asset anchors", "Writ render manifests and editorial history", "advisory Harkness render scopes"],
    ordinaryStackGaps: ["Durable Sprint render workflow", "Native media-tool containment"],
    developmentHypothesis: "A video pipeline can demonstrate stable semantic identity across scripts, scenes, assets, captions, and regenerated renders.",
    userHypothesis: "An editor can trace a rendered frame or caption to its source asset, script span, and approved editorial decision.",
    acceptanceExperiment: "Regenerate one fixture video and resolve sampled frames/captions back to source identities with matching render receipts and no mutation of master assets.",
  },
  "harvard-ail-tracker-5-31-26": {
    relationship: "greenfield",
    matchedProjects: [],
    usableNow: ["Renown source/citation identity and calibration", "Writ monitoring snapshots", "advisory Harkness collectors"],
    ordinaryStackGaps: ["Durable Sprint refresh workflow", "Native collector containment"],
    developmentHypothesis: "A public-information tracker tests evidence freshness, source replacement, and calibrated claims without requiring new canonical types.",
    userHypothesis: "A reader can inspect which current source supports each tracked assertion and when it was last verified.",
    acceptanceExperiment: "Change one upstream fixture and prove the tracker updates the affected claim, retains prior evidence history, and marks stale unsupported claims.",
  },
  "rh-public-site-7-22-26": {
    relationship: "revive-extension",
    matchedProjects: ["rh-public-site-7-22-26"],
    usableNow: [],
    ordinaryStackGaps: [],
    developmentHypothesis: "The brief is superseded and should not drive stack development unless a current owner reactivates it.",
    userHypothesis: "No current user hypothesis is claimed for a superseded build.",
    acceptanceExperiment: "Require a human reactivation decision and current project owner before any Soverain integration work is admitted.",
  },
  "ursa2-public-site-brief": {
    relationship: "revive-extension",
    matchedProjects: ["ursa2-public-website"],
    usableNow: ["Renown content/source and cross-venture identity", "Writ publication snapshots", "advisory Harkness publisher scopes"],
    ordinaryStackGaps: [],
    developmentHypothesis: "Existing Ursa implementations become build-time provenance consumers rather than another runtime stack host.",
    userHypothesis: "A public page can show which governed content snapshot and human approval produced it without adding client-side stack weight.",
    acceptanceExperiment: "Build the canonical implementation twice from one source snapshot and verify identical content identity, artifact digest, accessibility checks, and publisher receipt.",
  },
  "winnow-sarthak-v2": {
    relationship: "revive-extension",
    matchedProjects: ["winnow", "winnow-sarthak"],
    usableNow: ["Writ exact bill/version snapshots", "Renown provision/change/source identity", "advisory Harkness import and analysis scopes", "kernel/IR deterministic relevance rules"],
    ordinaryStackGaps: ["Durable Sprint diff-review-delivery workflows", "Native importer containment"],
    developmentHypothesis: "Winnow is a high-value pressure test for deterministic identity, exact quotations, transparent relevance rules, and refusal when authoritative text is unavailable.",
    userHypothesis: "A legislative user can inspect every displayed change against authoritative text and understand why it ranks for them without model prose in the record.",
    acceptanceExperiment: "For an official XML fixture, reproduce provision identities, exact inserted/struck spans, rule-based ranking, and honest refusal for an unresolved baseline.",
  },
  "winnow-shreya": {
    relationship: "in-build",
    matchedProjects: ["winnow-shreya"],
    usableNow: ["Writ immutable provenance cache history", "Renown provision/change/source identity", "advisory Harkness import scopes", "kernel/IR deterministic rankings"],
    ordinaryStackGaps: ["Durable Sprint ingestion/review workflows", "Native importer containment"],
    developmentHypothesis: "The implemented reader can serve as the immediate compatibility fixture for exact source identity and deterministic ranking before broader Winnow architecture work.",
    userHypothesis: "A staffer can verify every shown line against official text and see an explicit reason for its member-specific rank.",
    acceptanceExperiment: "Pass the official comparative-print fidelity suite and human relevance review while every shown line resolves to authoritative text bytes.",
  },
};

export function defaultReadiness(seed: ProjectSeed | undefined) {
  return {
    state: seed?.readiness ?? "unknown" as const,
    p90HumanMinutes: seed?.p90HumanMinutes ?? null,
    machineMinutes: seed?.machineMinutes ?? null,
    blockers: seed?.readinessBlockers ?? ["No evidence-backed readiness assessment has been completed."],
    confidence: seed?.confidence ?? "low" as const,
    evidenceDate: TODAY,
  };
}
