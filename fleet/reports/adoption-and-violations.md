# Soverain adoption and violations

Generated from a static, read-only scan at 2026-08-18T12:58:05.264Z. Paths are redacted; no sibling project code was executed.

## Reconciliation

- Top-level entries classified: 146/146
- First-party manifest boundaries discovered: 196
- Manifest files discovered: 215
- Entries with explicit scan errors: 0

Every deployable/package boundary inherits its project's canonical-authority decision; it may not establish an independent Soverain source.

## Current or apparent use

| Project | Entry | Lifecycle | Usage level | Evidence channels | Manifests | Violations | Scan errors |
|---|---|---|---|---|---:|---:|---:|
| ai-skill-creation | directory | active-conformance-consumer-migration-required | integrated | copied-legacy-violation; data-schema; runtime-library; spec-planned; tooling-build-ci | 2 | 3 | 0 |
| analog-futures | directory | local-operator-ready-semantic-stub | stub-legacy | copied-legacy-violation; data-schema; operations; spec-planned | 1 | 2 | 0 |
| athena | directory | preview-live-legacy-migration-required | stub-legacy | copied-legacy-violation; runtime-library; spec-planned | 23 | 4 | 0 |
| capture-one | directory | local-operator-ready-parallel-concepts | stub-legacy | copied-legacy-violation; data-schema; spec-planned | 1 | 11 | 0 |
| darkroom-8-17-26 | symlink | proposed-build-brief | planned | spec-planned | 0 | 0 | 0 |
| foxtastic | directory | brand-only-with-site-workspaces | name-only | — | 19 | 0 | 0 |
| harkness | directory | independent-name-collision | name-only | — | 1 | 0 | 0 |
| learn-haven | directory | spec-only | planned | spec-planned | 0 | 0 | 0 |
| mita | directory | active-consumer-migration-required | integrated | copied-legacy-violation; data-schema; runtime-library; spec-planned; tooling-build-ci | 8 | 3 | 0 |
| notion-automation | directory | stale-worktree-reference-only | mention | spec-planned | 0 | 0 | 0 |
| personal-jumpstart | directory | operational-reference-only | mention | operations | 0 | 0 | 0 |
| proctor | directory | legacy-consumer-migration-required | stub-legacy | copied-legacy-violation; runtime-library; spec-planned | 1 | 2 | 0 |
| rough-harbors | directory | spec-only | planned | spec-planned | 0 | 0 | 0 |
| shore | directory | unclassified-project | mention | data-schema | 0 | 0 | 0 |
| soverain | directory | legacy-provider-never-valid | stub-legacy | copied-legacy-violation; data-schema; runtime-library; spec-planned | 13 | 12 | 0 |
| soverain-bundles | directory | legacy-provider-never-valid | stub-legacy | copied-legacy-violation; data-schema; runtime-library; spec-planned | 12 | 12 | 0 |
| soverain2 | directory | canonical-stack | operational | data-schema; operations; runtime-library; spec-planned; tooling-build-ci | 21 | 1 | 0 |
| soverain3-public-website | directory | static-release-candidate-brand-only | name-only | — | 1 | 0 | 0 |

## Prohibited alternatives and violations

### ai-skill-creation

- A local lock accepts an ancestor stack revision, creating an application-specific compatibility pin.
- consumer-stack-pin at $DEV_ROOT/ai-skill-creation/soverain.lock.json:3
- consumer-stack-pin at $DEV_ROOT/ai-skill-creation/soverain.lock.json:14

### analog-futures

- Defines a local HarknessStub and explicitly avoids the canonical package.
- local-semantic-replica at $DEV_ROOT/analog-futures/src/harkness/stub.ts:9

### athena

- Vendors a 0.0.0-athena-shim Harkness implementation.
- Carries instructions to recreate Renown from historical drafts rather than public packages.
- vendored-stack-provider at $DEV_ROOT/athena/vendor/harkness
- vendored-stack-provider at $DEV_ROOT/athena/vendor/proctor

### capture-one

- Python renown-sequence selectors and anchor concepts parallel canonical Renown without importing it.
- local-semantic-replica at $DEV_ROOT/capture-one/scripts/phase6_drill.py:289
- local-semantic-replica at $DEV_ROOT/capture-one/scripts/phase6_drill.py:301
- local-semantic-replica at $DEV_ROOT/capture-one/scripts/phase6_drill.py:306
- local-semantic-replica at $DEV_ROOT/capture-one/scripts/phase6_drill.py:498
- local-semantic-replica at $DEV_ROOT/capture-one/src/capture_one/contracts.py:250
- local-semantic-replica at $DEV_ROOT/capture-one/src/capture_one/works.py:300
- local-semantic-replica at $DEV_ROOT/capture-one/tests/test_works.py:230
- local-semantic-replica at $DEV_ROOT/capture-one/tests/test_works.py:242
- local-semantic-replica at $DEV_ROOT/capture-one/tests/test_works.py:247
- local-semantic-replica at $DEV_ROOT/capture-one/verification/phase6.json:9

### mita

- Uses file: dependencies that a package manager may materialize as copies.
- Deep-imports products/renown-vscode/src internals.
- Carries local Memoir/prototype type definitions adjacent to canonical concepts.

### proctor

- Depends on ../soverain/packages/adversary rather than the canonical stack.
- legacy-provider-dependency at $DEV_ROOT/proctor/package.json:33

### soverain

- Distinct legacy @soverain/stack implementation must never satisfy a dependency.
- legacy-provider-dependency at $DEV_ROOT/soverain/catalog/soverain-capabilities.v1.json:86
- legacy-provider-dependency at $DEV_ROOT/soverain/catalog/soverain-capabilities.v1.json:119
- legacy-provider-dependency at $DEV_ROOT/soverain/catalog/soverain-capabilities.v1.json:151
- legacy-provider-dependency at $DEV_ROOT/soverain/catalog/soverain-capabilities.v1.json:183
- legacy-provider-dependency at $DEV_ROOT/soverain/catalog/soverain-capabilities.v1.json:216
- legacy-provider-dependency at $DEV_ROOT/soverain/catalog/soverain-capabilities.v1.json:251
- legacy-provider-dependency at $DEV_ROOT/soverain/catalog/soverain-capabilities.v1.json:282
- legacy-provider-dependency at $DEV_ROOT/soverain/catalog/soverain-capabilities.v1.json:303
- legacy-provider-dependency at $DEV_ROOT/soverain/catalog/soverain-capabilities.v1.json:324
- legacy-provider-dependency at $DEV_ROOT/soverain/package.json:2
- legacy-provider-dependency at $DEV_ROOT/soverain/packages/canonical/src/index.ts:21

### soverain-bundles

- Distinct legacy stack tree is migration evidence only and must never satisfy a dependency.
- legacy-provider-dependency at $DEV_ROOT/soverain-bundles/catalog/soverain-capabilities.v1.json:86
- legacy-provider-dependency at $DEV_ROOT/soverain-bundles/catalog/soverain-capabilities.v1.json:119
- legacy-provider-dependency at $DEV_ROOT/soverain-bundles/catalog/soverain-capabilities.v1.json:151
- legacy-provider-dependency at $DEV_ROOT/soverain-bundles/catalog/soverain-capabilities.v1.json:183
- legacy-provider-dependency at $DEV_ROOT/soverain-bundles/catalog/soverain-capabilities.v1.json:216
- legacy-provider-dependency at $DEV_ROOT/soverain-bundles/catalog/soverain-capabilities.v1.json:251
- legacy-provider-dependency at $DEV_ROOT/soverain-bundles/catalog/soverain-capabilities.v1.json:282
- legacy-provider-dependency at $DEV_ROOT/soverain-bundles/catalog/soverain-capabilities.v1.json:303
- legacy-provider-dependency at $DEV_ROOT/soverain-bundles/catalog/soverain-capabilities.v1.json:324
- legacy-provider-dependency at $DEV_ROOT/soverain-bundles/package.json:2
- legacy-provider-dependency at $DEV_ROOT/soverain-bundles/packages/canonical/src/index.ts:21

### soverain2

- packages/renown-rnd currently deep-imports renown-core/src and exports source rather than a clean public package boundary.

## No current stack use identified

These findings are deliberate: policy compliance is not inferred from a name, a registry entry, or a generic receipt. A project may remain here until an observable benefit and removal-sensitive acceptance test exist.

| Project | Entry | Lifecycle | Usage level | Evidence channels | Manifests | Violations | Scan errors |
|---|---|---|---|---|---:|---:|---:|
| cestpenguin | directory | unclassified-project | none | — | 0 | 0 | 0 |
| ds-store | file | non-project-entry | none | — | 0 | 0 | 0 |
| git | directory | excluded-infrastructure | none | — | 0 | 0 | 0 |
| gitignore | file | non-project-entry | none | — | 0 | 0 | 0 |
| subagent-config-json | file | non-project-entry | none | — | 0 | 0 | 0 |
| worktrees | directory | excluded-infrastructure | none | — | 0 | 0 | 0 |
| 1912-home-dev | directory | unclassified-project | none | — | 0 | 0 | 0 |
| 435-news | directory | application-deployment-candidate | none | — | 1 | 0 | 0 |
| 8-14-26-web-analytics | file | non-project-entry | none | — | 0 | 0 | 0 |
| accordance | directory | unclassified-project | none | — | 7 | 0 | 0 |
| adr | directory | unclassified-project | none | — | 0 | 0 | 0 |
| agents-md | file | non-project-entry | none | — | 0 | 0 | 0 |
| ai-dev | directory | unclassified-project | none | — | 0 | 0 | 0 |
| ai-enabled-tasks | directory | unclassified-project | none | — | 1 | 0 | 0 |
| aiops | directory | unclassified-project | none | — | 1 | 0 | 0 |
| alaska-bound | directory | implemented-alaska-and-aurora-preview-reported-live-unverified | none | — | 6 | 0 | 0 |
| anti-determination-7-21-26 | symlink | non-project-entry | none | — | 0 | 0 | 0 |
| arktype-contributing | directory | unclassified-project | none | — | 0 | 0 | 0 |
| article-one-public-site-v2 | directory | static-release-candidate | none | — | 1 | 0 | 0 |
| article-one | directory | reported-live-publication-and-preview-workspace | none | — | 11 | 0 | 0 |
| article-one-launch | directory | reported-live-publication | none | — | 2 | 0 | 0 |
| article-one-public-site-deprecated | directory | unclassified-project | none | — | 0 | 0 | 0 |
| audio-feedback-render-8-5-26 | symlink | non-project-entry | none | — | 0 | 0 | 0 |
| build-metrics | directory | local-operator-ready-candidate | none | — | 1 | 0 | 0 |
| bun-lock | file | non-project-entry | none | — | 0 | 0 | 0 |
| capture-rig-8-17-26 | symlink | non-project-entry | none | — | 0 | 0 | 0 |
| cestpenguin | directory | unclassified-project | none | — | 1 | 0 | 0 |
| cinder | directory | unclassified-project | none | — | 1 | 0 | 0 |
| claude-docs | directory | unclassified-project | none | — | 0 | 0 | 0 |
| claude-md | file | non-project-entry | none | — | 0 | 0 | 0 |
| combine-json-files | directory | local-operator-ready-candidate | none | — | 1 | 0 | 0 |
| comms-pipeline-revive-5-23-26 | symlink | non-project-entry | none | — | 0 | 0 | 0 |
| cosmo | directory | unclassified-project | none | — | 2 | 0 | 0 |
| decisions-md | file | non-project-entry | none | — | 0 | 0 | 0 |
| delphi | directory | unclassified-project | none | — | 4 | 0 | 0 |
| dependency-registry-json | file | non-project-entry | none | — | 0 | 0 | 0 |
| dev-plan-md | file | non-project-entry | none | — | 0 | 0 | 0 |
| dev-status-md | file | non-project-entry | none | — | 0 | 0 | 0 |
| development-plan-md | file | non-project-entry | none | — | 0 | 0 | 0 |
| dictation-studio | symlink | non-project-entry | none | — | 0 | 0 | 0 |
| doctrine-engine | directory | unclassified-project | none | — | 1 | 0 | 0 |
| doctrine-engine-build-brief-link | symlink | non-project-entry | none | — | 0 | 0 | 0 |
| draft-preview | directory | local-operator-ready-candidate | none | — | 1 | 0 | 0 |
| feedmind | directory | unclassified-project | none | — | 1 | 0 | 0 |
| fox-campaign-7-16-26 | symlink | non-project-entry | none | — | 0 | 0 | 0 |
| fox-listening-7-16-26 | symlink | non-project-entry | none | — | 0 | 0 | 0 |
| fox-social-listening | directory | unclassified-project | none | — | 0 | 0 | 0 |
| fox-video-7-16-26 | symlink | non-project-entry | none | — | 0 | 0 | 0 |
| frontier-census-5-24-26 | symlink | non-project-entry | none | — | 0 | 0 | 0 |
| funder-interest-monitor-8-5-26 | symlink | non-project-entry | none | — | 0 | 0 | 0 |
| funding-directory-8-11-26 | symlink | non-project-entry | none | — | 0 | 0 | 0 |
| gap-analysis-md | file | non-project-entry | none | — | 0 | 0 | 0 |
| generate-docs | directory | unclassified-project | none | — | 0 | 0 | 0 |
| generate-docs-workspace | directory | unclassified-project | none | — | 0 | 0 | 0 |
| golive | directory | local-operator-ready-candidate | none | — | 12 | 0 | 0 |
| google-keyword-extraction | directory | unclassified-project | none | — | 0 | 0 | 0 |
| handlethis | directory | application-deployment-candidate | none | — | 2 | 0 | 0 |
| hard6-public-website | directory | static-release-candidate | none | — | 1 | 0 | 0 |
| harvard-ail-tracker-5-31-26 | symlink | non-project-entry | none | — | 0 | 0 | 0 |
| hermes | directory | application-deployment-candidate | none | spec-planned | 2 | 0 | 0 |
| hermes-local-backup-20260811t213348z | directory | unclassified-project | none | — | 0 | 0 | 0 |
| hr | directory | local-operator-ready-candidate | none | — | 1 | 0 | 0 |
| intoindrasnet | directory | application-deployment-candidate | none | — | 1 | 0 | 0 |
| langfuse | directory | unclassified-project | none | — | 12 | 0 | 0 |
| lauren-proposals-8-26 | directory | unclassified-project | none | — | 0 | 0 | 0 |
| local-ai-setup | directory | unclassified-project | none | — | 0 | 0 | 0 |
| local-search-engine | directory | unclassified-project | none | — | 3 | 0 | 0 |
| lonely-runners | directory | unclassified-project | none | — | 0 | 0 | 0 |
| maine-meme-analysis | directory | unclassified-project | none | — | 0 | 0 | 0 |
| moneyshot | directory | unclassified-project | none | — | 2 | 0 | 0 |
| mystic-depot-evaluation-md | file | non-project-entry | none | — | 0 | 0 | 0 |
| mystic-depot-requirements-md | file | non-project-entry | none | — | 0 | 0 | 0 |
| news-3-0 | directory | unclassified-project | none | — | 0 | 0 | 0 |
| node-modules | directory | excluded-infrastructure | none | — | 0 | 0 | 0 |
| openclaw-dev-json | file | non-project-entry | none | — | 0 | 0 | 0 |
| package-lock-json | file | non-project-entry | none | — | 0 | 0 | 0 |
| package-json | file | non-project-entry | none | — | 0 | 0 | 0 |
| performer-policy-engine | directory | unclassified-project | none | — | 1 | 0 | 0 |
| plan-llm-backend-md | file | non-project-entry | none | — | 0 | 0 | 0 |
| proposals | directory | unclassified-project | none | — | 0 | 0 | 0 |
| rapid-prototype-tooling | directory | unclassified-project | none | — | 0 | 0 | 0 |
| readme-md | file | non-project-entry | none | — | 0 | 0 | 0 |
| rh-public-site-7-22-26 | symlink | non-project-entry | none | — | 0 | 0 | 0 |
| salt-anglers-8-15-26 | symlink | non-project-entry | none | — | 0 | 0 | 0 |
| sarthak-one-lenses-8-15-26 | symlink | non-project-entry | none | — | 0 | 0 | 0 |
| sarthak-one-recovery-8-11-26 | symlink | non-project-entry | none | — | 0 | 0 | 0 |
| sarthak-one | directory | static-release-candidate | none | — | 4 | 0 | 0 |
| sarthakagrawal-github-io | directory | static-release-candidate | none | — | 1 | 0 | 0 |
| soc | directory | unclassified-project | none | — | 0 | 0 | 0 |
| soulsofsoldiers | directory | unclassified-project | none | — | 0 | 0 | 0 |
| soverain-improve-sh | file | non-project-entry | none | — | 0 | 0 | 0 |
| sovereign-ops-5-31-26 | symlink | non-project-entry | none | — | 0 | 0 | 0 |
| spectastic | directory | unclassified-project | none | — | 1 | 0 | 0 |
| spine-go-live-5-23-26 | symlink | non-project-entry | none | — | 0 | 0 | 0 |
| stand-with-service-dogs | directory | unclassified-project | none | — | 7 | 0 | 0 |
| strategy-md | file | non-project-entry | none | — | 0 | 0 | 0 |
| subagent | directory | unclassified-project | none | — | 0 | 0 | 0 |
| subagent-tasks-sqlite | file | non-project-entry | none | — | 0 | 0 | 0 |
| subagent-tasks-sqlite-wal | file | non-project-entry | none | — | 0 | 0 | 0 |
| take5-public-website | directory | static-release-candidate | none | — | 1 | 0 | 0 |
| task-a2-storage-json | file | non-project-entry | none | — | 0 | 0 | 0 |
| task-a3-feed-parser-json | file | non-project-entry | none | — | 0 | 0 | 0 |
| task-a4-content-extractor-json | file | non-project-entry | none | — | 0 | 0 | 0 |
| task-a5-ingestion-json | file | non-project-entry | none | — | 0 | 0 | 0 |
| task-b1-chunker-json | file | non-project-entry | none | — | 0 | 0 | 0 |
| task-b2-embeddings-json | file | non-project-entry | none | — | 0 | 0 | 0 |
| task-b3-vector-store-json | file | non-project-entry | none | — | 0 | 0 | 0 |
| task-b4-indexing-json | file | non-project-entry | none | — | 0 | 0 | 0 |
| task-c1-summarizer-json | file | non-project-entry | none | — | 0 | 0 | 0 |
| task-c2-rag-json | file | non-project-entry | none | — | 0 | 0 | 0 |
| task-d1-cli-json | file | non-project-entry | none | — | 0 | 0 | 0 |
| task-d2-cli-integration-json | file | non-project-entry | none | — | 0 | 0 | 0 |
| task-d3-packaging-json | file | non-project-entry | none | — | 0 | 0 | 0 |
| taskwarrior-optimize-md | file | non-project-entry | none | — | 0 | 0 | 0 |
| term-of-art | directory | local-operator-ready-candidate | none | — | 1 | 0 | 0 |
| the-recursive-self | directory | unclassified-project | none | — | 3 | 0 | 0 |
| timeline-md | file | non-project-entry | none | — | 0 | 0 | 0 |
| trust | directory | unclassified-project | none | — | 6 | 0 | 0 |
| ursa2 | directory | unclassified-project | none | — | 1 | 0 | 0 |
| ursa2-public-site-brief | directory | unclassified-project | none | — | 2 | 0 | 0 |
| ursa2-public-website | directory | static-release-candidate | none | — | 1 | 0 | 0 |
| v51 | directory | static-release-candidate | none | — | 2 | 0 | 0 |
| where4-public-website | directory | static-release-candidate | none | — | 1 | 0 | 0 |
| winnow | directory | unclassified-project | none | — | 0 | 0 | 0 |
| winnow-sarthak | directory | unclassified-project | none | — | 0 | 0 | 0 |
| winnow-sarthak-v2 | symlink | non-project-entry | none | — | 0 | 0 | 0 |
| winnow-shreya | symlink | non-project-entry | none | — | 0 | 0 | 0 |
| yes-auntie | directory | local-operator-ready-candidate | none | — | 1 | 0 | 0 |

## Discovered project boundaries

| Boundary | Project | Kind | Manifests | Independent authority |
|---|---|---|---|---|
| $DEV_ROOT/435-news | 435-news | package | node-package | prohibited |
| $DEV_ROOT/accordance | accordance | deployable | container-compose; node-package | prohibited |
| $DEV_ROOT/accordance/apps/bot | accordance | package | node-package | prohibited |
| $DEV_ROOT/accordance/apps/web | accordance | package | node-package | prohibited |
| $DEV_ROOT/accordance/packages/api | accordance | package | node-package | prohibited |
| $DEV_ROOT/accordance/packages/core | accordance | package | node-package | prohibited |
| $DEV_ROOT/accordance/packages/db | accordance | package | node-package | prohibited |
| $DEV_ROOT/ai-enabled-tasks | ai-enabled-tasks | package | python-project | prohibited |
| $DEV_ROOT/ai-skill-creation | ai-skill-creation | package | node-package | prohibited |
| $DEV_ROOT/ai-skill-creation/broker | ai-skill-creation | package | rust-package | prohibited |
| $DEV_ROOT/aiops | aiops | package | python-project | prohibited |
| $DEV_ROOT/alaska-bound | alaska-bound | deployable | node-package; vercel-deploy | prohibited |
| $DEV_ROOT/alaska-bound/aurora-forecast-mvp | alaska-bound | package | node-package | prohibited |
| $DEV_ROOT/alaska-bound/aurora-forecast-mvp/.vercel/output/functions/_render.func | alaska-bound | package | node-package | prohibited |
| $DEV_ROOT/alaska-bound/packages/cli/tool-generator | alaska-bound | package | node-package | prohibited |
| $DEV_ROOT/alaska-bound/sites/alaska-pulse/.vercel/output/functions/_render.func | alaska-bound | package | node-package | prohibited |
| $DEV_ROOT/analog-futures | analog-futures | package | node-package | prohibited |
| $DEV_ROOT/article.one-launch | article-one-launch | package | node-package | prohibited |
| $DEV_ROOT/article.one-launch/article.one-public-website | article-one-launch | package | node-package | prohibited |
| $DEV_ROOT/article-one-public-site-v2 | article-one-public-site-v2 | package | node-package | prohibited |
| $DEV_ROOT/article.one/alaska-bridge | article-one | deployable | node-package; vercel-deploy | prohibited |
| $DEV_ROOT/article.one/civic_tech_radar | article-one | package | node-package | prohibited |
| $DEV_ROOT/article.one/federal_rfc_tracker | article-one | deployable | node-package; vercel-deploy | prohibited |
| $DEV_ROOT/article.one/glenfarne-lng-tracker | article-one | deployable | node-package; vercel-deploy | prohibited |
| $DEV_ROOT/article.one/grounded-tutor-engine | article-one | deployable | node-package; vercel-deploy | prohibited |
| $DEV_ROOT/article.one/public-website | article-one | package | node-package | prohibited |
| $DEV_ROOT/article.one/v51 | article-one | package | node-package | prohibited |
| $DEV_ROOT/athena | athena | package | node-package | prohibited |
| $DEV_ROOT/athena/apps/cg-api | athena | package | node-package | prohibited |
| $DEV_ROOT/athena/apps/cg-runtime | athena | package | node-package | prohibited |
| $DEV_ROOT/athena/apps/cg-web | athena | package | node-package | prohibited |
| $DEV_ROOT/athena/apps/cg-worker | athena | package | node-package | prohibited |
| $DEV_ROOT/athena/packages/cg-ai | athena | package | node-package | prohibited |
| $DEV_ROOT/athena/packages/cg-analysis | athena | package | node-package | prohibited |
| $DEV_ROOT/athena/packages/cg-auth | athena | package | node-package | prohibited |
| $DEV_ROOT/athena/packages/cg-cases | athena | package | node-package | prohibited |
| $DEV_ROOT/athena/packages/cg-config | athena | package | node-package | prohibited |
| $DEV_ROOT/athena/packages/cg-contracts | athena | package | node-package | prohibited |
| $DEV_ROOT/athena/packages/cg-db | athena | package | node-package | prohibited |
| $DEV_ROOT/athena/packages/cg-domain | athena | package | node-package | prohibited |
| $DEV_ROOT/athena/packages/cg-models | athena | package | node-package | prohibited |
| $DEV_ROOT/athena/packages/cg-observability | athena | package | node-package | prohibited |
| $DEV_ROOT/athena/packages/cg-provenance | athena | package | node-package | prohibited |
| $DEV_ROOT/athena/packages/cg-quality | athena | package | node-package | prohibited |
| $DEV_ROOT/athena/packages/cg-reasoning | athena | package | node-package | prohibited |
| $DEV_ROOT/athena/packages/cg-reasoning-engine | athena | package | node-package | prohibited |
| $DEV_ROOT/athena/packages/cg-review | athena | package | node-package | prohibited |
| $DEV_ROOT/athena/packages/cg-sources | athena | package | node-package | prohibited |
| $DEV_ROOT/athena/packages/cg-storage | athena | package | node-package | prohibited |
| $DEV_ROOT/athena/packages/cg-testkit | athena | package | node-package | prohibited |
| $DEV_ROOT/build-metrics | build-metrics | package | node-package | prohibited |
| $DEV_ROOT/capture-one | capture-one | package | python-project | prohibited |
| $DEV_ROOT/cestpenguin | cestpenguin | package | python-project | prohibited |
| $DEV_ROOT/cinder/cinder-web-app | cinder | package | node-package | prohibited |
| $DEV_ROOT/combine_json_files | combine-json-files | package | node-package | prohibited |
| $DEV_ROOT/cosmo/backend | cosmo | package | python-requirements | prohibited |
| $DEV_ROOT/cosmo/frontend | cosmo | package | node-package | prohibited |
| $DEV_ROOT/delphi | delphi | deployable | container-compose; python-project; python-requirements | prohibited |
| $DEV_ROOT/delphi/dashboard | delphi | package | node-package | prohibited |
| $DEV_ROOT/doctrine-engine | doctrine-engine | package | python-project | prohibited |
| $DEV_ROOT/draft-preview | draft-preview | package | node-package | prohibited |
| $DEV_ROOT/feedmind | feedmind | package | python-project | prohibited |
| $DEV_ROOT/foxtastic | foxtastic | package | node-package | prohibited |
| $DEV_ROOT/foxtastic/article-one | foxtastic | package | node-package | prohibited |
| $DEV_ROOT/foxtastic/circumpolar.is | foxtastic | package | node-package | prohibited |
| $DEV_ROOT/foxtastic/hard6 | foxtastic | package | node-package | prohibited |
| $DEV_ROOT/foxtastic/packages/astro | foxtastic | package | node-package | prohibited |
| $DEV_ROOT/foxtastic/packages/cli | foxtastic | package | node-package | prohibited |
| $DEV_ROOT/foxtastic/packages/core | foxtastic | package | node-package | prohibited |
| $DEV_ROOT/foxtastic/packages/create-foxtastic | foxtastic | package | node-package | prohibited |
| $DEV_ROOT/foxtastic/packages/design-space | foxtastic | package | node-package | prohibited |
| $DEV_ROOT/foxtastic/packages/federation | foxtastic | package | node-package | prohibited |
| $DEV_ROOT/foxtastic/packages/policy | foxtastic | package | node-package | prohibited |
| $DEV_ROOT/foxtastic/packages/profiles | foxtastic | package | node-package | prohibited |
| $DEV_ROOT/foxtastic/packages/studio | foxtastic | package | node-package | prohibited |
| $DEV_ROOT/foxtastic/rough-harbors | foxtastic | package | node-package | prohibited |
| $DEV_ROOT/foxtastic/sarthak-one | foxtastic | package | node-package | prohibited |
| $DEV_ROOT/foxtastic/soverain | foxtastic | package | node-package | prohibited |
| $DEV_ROOT/foxtastic/take5 | foxtastic | package | node-package | prohibited |
| $DEV_ROOT/foxtastic/ursa2 | foxtastic | package | node-package | prohibited |
| $DEV_ROOT/foxtastic/where4 | foxtastic | package | node-package | prohibited |
| $DEV_ROOT/golive | golive | package | node-package | prohibited |
| $DEV_ROOT/golive/packages/cli | golive | package | node-package | prohibited |
| $DEV_ROOT/golive/packages/config | golive | package | node-package | prohibited |
| $DEV_ROOT/golive/packages/contracts | golive | package | node-package | prohibited |
| $DEV_ROOT/golive/packages/crypto | golive | package | node-package | prohibited |
| $DEV_ROOT/golive/packages/keychain | golive | package | node-package | prohibited |
| $DEV_ROOT/golive/packages/local-broker | golive | package | node-package | prohibited |
| $DEV_ROOT/golive/packages/orchestration | golive | package | node-package | prohibited |
| $DEV_ROOT/golive/packages/persistence | golive | package | node-package | prohibited |
| $DEV_ROOT/golive/packages/provider-github | golive | package | node-package | prohibited |
| $DEV_ROOT/golive/packages/provider-supabase | golive | package | node-package | prohibited |
| $DEV_ROOT/golive/packages/provider-vercel | golive | package | node-package | prohibited |
| $DEV_ROOT/handlethis | handlethis | deployable | cloudflare-deploy; node-package | prohibited |
| $DEV_ROOT/hard6-public-website | hard6-public-website | package | node-package | prohibited |
| $DEV_ROOT/harkness | harkness | package | node-package | prohibited |
| $DEV_ROOT/hermes | hermes | deployable | node-package; vercel-deploy | prohibited |
| $DEV_ROOT/hr | hr | package | node-package | prohibited |
| $DEV_ROOT/intoindrasnet | intoindrasnet | package | node-package | prohibited |
| $DEV_ROOT/langfuse | langfuse | deployable | container-compose; node-package | prohibited |
| $DEV_ROOT/langfuse/.claude/hooks | langfuse | package | node-package | prohibited |
| $DEV_ROOT/langfuse/.devcontainer | langfuse | deployable | container-build | prohibited |
| $DEV_ROOT/langfuse/ee | langfuse | package | node-package | prohibited |
| $DEV_ROOT/langfuse/packages/config-eslint | langfuse | package | node-package | prohibited |
| $DEV_ROOT/langfuse/packages/config-typescript | langfuse | package | node-package | prohibited |
| $DEV_ROOT/langfuse/packages/shared | langfuse | package | node-package | prohibited |
| $DEV_ROOT/langfuse/web | langfuse | deployable | container-build; node-package | prohibited |
| $DEV_ROOT/langfuse/worker | langfuse | deployable | container-build; node-package | prohibited |
| $DEV_ROOT/local-search-engine | local-search-engine | deployable | container-compose | prohibited |
| $DEV_ROOT/local-search-engine/search-proxy | local-search-engine | deployable | container-build; node-package | prohibited |
| $DEV_ROOT/mita | mita | package | node-package | prohibited |
| $DEV_ROOT/mita/app | mita | package | node-package | prohibited |
| $DEV_ROOT/mita/packages/agents | mita | package | node-package | prohibited |
| $DEV_ROOT/mita/packages/memore-prototype | mita | package | node-package | prohibited |
| $DEV_ROOT/mita/packages/partnership | mita | package | node-package | prohibited |
| $DEV_ROOT/mita/packages/renown-bridge | mita | package | node-package | prohibited |
| $DEV_ROOT/mita/packages/runtime | mita | package | node-package | prohibited |
| $DEV_ROOT/mita/packages/work | mita | package | node-package | prohibited |
| $DEV_ROOT/moneyshot | moneyshot | deployable | container-compose; python-project | prohibited |
| $DEV_ROOT/performer-policy-engine | performer-policy-engine | package | python-project | prohibited |
| $DEV_ROOT/proctor | proctor | package | node-package | prohibited |
| $DEV_ROOT/sarthak.one | sarthak-one | package | node-package | prohibited |
| $DEV_ROOT/sarthak.one/enlarger | sarthak-one | package | node-package | prohibited |
| $DEV_ROOT/sarthak.one/packages/astro-lens | sarthak-one | package | node-package | prohibited |
| $DEV_ROOT/sarthak.one/.vercel/output/functions/_render.func | sarthak-one | package | node-package | prohibited |
| $DEV_ROOT/sarthakagrawal.github.io | sarthakagrawal-github-io | package | node-package | prohibited |
| $DEV_ROOT/soverain-bundles | soverain-bundles | package | node-package | prohibited |
| $DEV_ROOT/soverain-bundles/packages/adversary | soverain-bundles | package | node-package | prohibited |
| $DEV_ROOT/soverain-bundles/packages/bundle-factory | soverain-bundles | package | node-package | prohibited |
| $DEV_ROOT/soverain-bundles/packages/canonical | soverain-bundles | package | node-package | prohibited |
| $DEV_ROOT/soverain-bundles/packages/coo | soverain-bundles | package | node-package | prohibited |
| $DEV_ROOT/soverain-bundles/packages/doctrine-engine | soverain-bundles | package | node-package; python-project | prohibited |
| $DEV_ROOT/soverain-bundles/packages/harkness | soverain-bundles | package | node-package | prohibited |
| $DEV_ROOT/soverain-bundles/packages/harkness/tools/harkness-landlock-run | soverain-bundles | package | rust-package | prohibited |
| $DEV_ROOT/soverain-bundles/packages/principality | soverain-bundles | package | node-package | prohibited |
| $DEV_ROOT/soverain-bundles/packages/soverain | soverain-bundles | package | node-package | prohibited |
| $DEV_ROOT/soverain-bundles/packages/spine-refactor | soverain-bundles | package | node-package | prohibited |
| $DEV_ROOT/soverain | soverain | package | node-package | prohibited |
| $DEV_ROOT/soverain/packages/adversary | soverain | package | node-package | prohibited |
| $DEV_ROOT/soverain/packages/bundle-factory | soverain | package | node-package | prohibited |
| $DEV_ROOT/soverain/packages/canonical | soverain | package | node-package | prohibited |
| $DEV_ROOT/soverain/packages/coo | soverain | package | node-package | prohibited |
| $DEV_ROOT/soverain/packages/doctrine-engine | soverain | package | node-package; python-project | prohibited |
| $DEV_ROOT/soverain/packages/draft-warehouse | soverain | package | node-package | prohibited |
| $DEV_ROOT/soverain/packages/harkness | soverain | package | node-package | prohibited |
| $DEV_ROOT/soverain/packages/harkness/tools/harkness-landlock-run | soverain | package | rust-package | prohibited |
| $DEV_ROOT/soverain/packages/principality | soverain | package | node-package | prohibited |
| $DEV_ROOT/soverain/packages/soverain | soverain | package | node-package | prohibited |
| $DEV_ROOT/soverain/packages/spine-refactor | soverain | package | node-package | prohibited |
| $SOVERAIN2_ROOT | soverain2 | package | node-package | prohibited |
| $SOVERAIN2_ROOT/conformance | soverain2 | package | node-package | prohibited |
| $SOVERAIN2_ROOT/packages/harkness-core | soverain2 | package | node-package | prohibited |
| $SOVERAIN2_ROOT/packages/harkness-run | soverain2 | package | node-package | prohibited |
| $SOVERAIN2_ROOT/packages/renown-algebra | soverain2 | package | node-package | prohibited |
| $SOVERAIN2_ROOT/packages/renown-calibrate | soverain2 | package | node-package | prohibited |
| $SOVERAIN2_ROOT/packages/renown-core | soverain2 | package | node-package | prohibited |
| $SOVERAIN2_ROOT/packages/renown-embed | soverain2 | package | node-package | prohibited |
| $SOVERAIN2_ROOT/packages/renown-identity | soverain2 | package | node-package | prohibited |
| $SOVERAIN2_ROOT/packages/renown-index | soverain2 | package | node-package | prohibited |
| $SOVERAIN2_ROOT/packages/renown-lsp | soverain2 | package | node-package | prohibited |
| $SOVERAIN2_ROOT/packages/renown-mcp | soverain2 | package | node-package | prohibited |
| $SOVERAIN2_ROOT/packages/renown-profiles-code | soverain2 | package | node-package | prohibited |
| $SOVERAIN2_ROOT/packages/renown-rnd | soverain2 | package | node-package | prohibited |
| $SOVERAIN2_ROOT/packages/soverain-ir | soverain2 | package | node-package | prohibited |
| $SOVERAIN2_ROOT/packages/soverain-kernel | soverain2 | package | node-package | prohibited |
| $SOVERAIN2_ROOT/packages/soverain-sqlite | soverain2 | package | node-package | prohibited |
| $SOVERAIN2_ROOT/packages/sprint-core | soverain2 | package | node-package | prohibited |
| $SOVERAIN2_ROOT/packages/writ-core | soverain2 | package | node-package | prohibited |
| $SOVERAIN2_ROOT/products/renown-vscode | soverain2 | package | node-package | prohibited |
| $SOVERAIN2_ROOT/products/shore | soverain2 | package | node-package | prohibited |
| $DEV_ROOT/soverain3-public-website | soverain3-public-website | package | node-package | prohibited |
| $DEV_ROOT/spectastic | spectastic | package | node-package | prohibited |
| $DEV_ROOT/stand-with-service-dogs | stand-with-service-dogs | package | python-project | prohibited |
| $DEV_ROOT/stand-with-service-dogs/packages/docs_engine | stand-with-service-dogs | package | python-project | prohibited |
| $DEV_ROOT/stand-with-service-dogs/packages/image_pipeline | stand-with-service-dogs | package | python-project | prohibited |
| $DEV_ROOT/stand-with-service-dogs/packages/moderation | stand-with-service-dogs | package | python-project | prohibited |
| $DEV_ROOT/stand-with-service-dogs/packages/orchestrator | stand-with-service-dogs | package | python-project | prohibited |
| $DEV_ROOT/stand-with-service-dogs/packages/posting | stand-with-service-dogs | package | python-project | prohibited |
| $DEV_ROOT/stand-with-service-dogs/packages/web | stand-with-service-dogs | package | node-package | prohibited |
| $DEV_ROOT/take5-public-website | take5-public-website | package | node-package | prohibited |
| $DEV_ROOT/term_of_art | term-of-art | package | node-package | prohibited |
| $DEV_ROOT/the_recursive_self | the-recursive-self | package | node-package; swift-package | prohibited |
| $DEV_ROOT/the_recursive_self/apps/web | the-recursive-self | package | node-package | prohibited |
| $DEV_ROOT/trust | trust | package | rust-package | prohibited |
| $DEV_ROOT/trust/crates/vibe-shell-cli | trust | package | rust-package | prohibited |
| $DEV_ROOT/trust/crates/vibe-shell-core | trust | package | rust-package | prohibited |
| $DEV_ROOT/trust/crates/vibe-shell-guest | trust | package | rust-package | prohibited |
| $DEV_ROOT/trust/crates/vibe-shell-providers | trust | package | rust-package | prohibited |
| $DEV_ROOT/trust/crates/vibe-shell-runner | trust | package | rust-package | prohibited |
| $DEV_ROOT/ursa2-public-site-brief | ursa2-public-site-brief | build-brief | build-brief | prohibited |
| $DEV_ROOT/ursa2-public-site-brief/work/ursa2-redesign/brief/source-docs | ursa2-public-site-brief | build-brief | build-brief | prohibited |
| $DEV_ROOT/ursa2-public-website | ursa2-public-website | package | node-package | prohibited |
| $DEV_ROOT/ursa2/ursa2-public-site/brief/source-docs | ursa2 | build-brief | build-brief | prohibited |
| $DEV_ROOT/v51 | v51 | deployable | cloudflare-deploy; node-package | prohibited |
| $DEV_ROOT/where4-public-website | where4-public-website | package | node-package | prohibited |
| $DEV_ROOT/yes-auntie | yes-auntie | package | node-package | prohibited |
