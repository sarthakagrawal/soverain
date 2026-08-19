# Tiered all-dev corpus audit

## Verdict

The served manifest is digest-bound, bounded, and explicit about quarantine, but it does not establish the requested inventory of every repository under `/Users/atlantic-01/dev`. It records one repository whose root is the discovery root itself, at revision `f341ba4f474902e25b554ce5e8f3e00b6bb0b3bc`, with 370 tracked files. Its deterministic projection records only 256 paths. The aggregate counters and recorded tiers reconcile as follows:

| Tier | Aggregate | Recorded | Unrecorded |
| --- | ---: | ---: | ---: |
| eligible | 300 | 216 | 84 |
| metadata-only | 5 | 2 | 3 |
| excluded | 65 | 38 | 27 |
| total | 370 | 256 | 114 |

The capsule SHA-256 values were verified for both audited inputs: `original-request.md` is `eccc1a1c2f972f96b3abb28ea84287dcb4485cc47a0c839359bdb1c45cc21e9b`, and `corpus-manifest.json` is `4aaf071a86752d6b062119a464e0547c078e1cc602dc5878e304b3019933e3df`. The corpus manifest also carries its own digest `a5b3ed36cf24391e02f385a1bd010f097cb1179594c7a721ff2448fc130e2523`, but the capsule does not state the canonicalization or verification procedure for that inner digest.

Consequently, recorded eligible paths can be treated as leads to reusable precedents at the one recorded revision. They cannot establish corpus-wide absence, completeness, current applicability, or semantic compatibility. No corpus file content was served in the manifest, so the candidates below are identified from paths and metadata only, not endorsed from their prose.

## Request-to-manifest coverage

- **Discovery root:** exact match. Both request and manifest name `/Users/atlantic-01/dev`.
- **Every repository:** not demonstrated. `repositories` has length one and identifies `/Users/atlantic-01/dev`; there is no per-project repository boundary, HEAD, dirty-state record, remote identity, or nested-repository inventory. Several project-like names occur only as paths within that single record. That is evidence of names, not evidence that all repositories were discovered.
- **Tier content:** partially demonstrated. Aggregate counts distinguish eligible, metadata-only, and excluded files, and recorded entries carry a tier and reason.
- **Preserve version control:** partially demonstrated. One HEAD is recorded, but there is no working-tree state, per-repository revision, ref, object-format declaration, or proof that the projection corresponds to committed bytes rather than a mixed checkout.
- **Role and instruction separation:** explicitly supported by the manifest limitation that corpus records are data and only separately accepted Renown methods and project constraints may become instructions. File names such as `AGENTS.md`, `CLAUDE.md`, task prose, and model summaries therefore remain evidence, not authority.
- **Five venture/missionary/synthesist passes, first-request dogfood, `awaiting-review`, brutalist cathedral viewer, and canonical commands:** the manifest contains possible implementation leads but no evidence that any of these requested outcomes exists or has been tested.

## Reusable precedent leads

All paths in this section are relative to `/Users/atlantic-01/dev` and are pinned only by the repository-level revision `f341ba4f474902e25b554ce5e8f3e00b6bb0b3bc`. Each is an eligible manifest record with a file digest, but its content was not inspected. Reuse therefore requires a later authorized content review, provenance check, and fit test.

| Requested concern | Candidate paths | What the path structure makes worth checking |
| --- | --- | --- |
| Consequential alternatives and synthesis | `ArkType Contributing/debate1_impact/{against_memo_content.json,against_pros_cons.md,for_memo_content.json,for_pros_cons.md,synthesis.md}`; corresponding `debate2_effort/` and `debate3_academic/` records | Explicit pro/against/synthesis artifact families may precede structured alternative generation and multi-pass synthesis. |
| Decision and lineage records | `adr/0001-sqlite-over-postgresql.md` through `adr/0006-token-based-chunking.md`; `DECISIONS.md`; `build-metrics/DECISIONS.md`; `subagent/hooks/{adr-config.json,check-adr.ts}` | Named decisions, ADR enforcement, and hook-shaped validation may precede inspectable intent-to-decision lineage. |
| Evidence, judgment, receipts, and reports | `build-metrics/schemas/{evidence_record.schema.json,evidence_source.schema.json,judgment_packet.schema.json,judgment_result.schema.json,report_packet.schema.json,ranking_result.schema.json,scoring_result.schema.json}` | Closed schema families may precede typed evidence and accepted-output packets, though no Writ or receipt semantics are established by names alone. |
| Consequential decision distance | `build-metrics/ranking/{pairwise_comparison.schema.json,example_pairwise_comparisons.json,pairwise_prompt_templates.json,ranking_aggregation_method.md}`; `build-metrics/src/lib/{ranking.mjs,scoring.mjs,calibration.mjs}` | Pairwise ranking and calibrated scoring are plausible components for comparing load-bearing alternatives rather than raw text distance. |
| Expected decision-changing value | `build-metrics/metrics/usefulness/{quality_improvement.json,trust_reproducibility_improvement.json,cognitive_load_reduction.json}`; `build-metrics/metrics/build_time/reference_class_comparison.json`; `build-metrics/validation/{calibration_method.md,evaluation_protocol.md}` | Metric and calibration artifacts may help define question value, but none is named as information gain or reviewed counterfactual stability. |
| Deterministic indexing and retrieval | `feedmind/src/feedmind/{indexing.py,storage.py,models.py,rag.py,chunker.py}` with corresponding tests | Index/storage/model boundaries and tests may precede deterministic retrieval, but do not establish Renown companions, Memoirs, or the “indexes but never invents” constraint. |
| Model adapter and recursive generation | `feedmind/src/feedmind/{local_ai.py,summarizer.py,cli.py}`; `subagent/{generate-plan.ts,render-prompt.ts}`; `subagent/orchestrator-commands/generate-plan.ts` | Model-facing and prompt-rendering seams may precede a Codex-first adapter and proposal construction. |
| Auditability and resilient background work | `fox-social-listening/src/{audit_log.ts,audit_log.test.ts,backoff.ts,backoff.test.ts,pull.ts,pull.test.ts}` | Audit-log, retry, and pull boundaries may inform observable background Schelling operations without implying belief promotion. |
| CLI surface | `build-metrics/src/cli.mjs`, `feedmind/src/feedmind/cli.py`, and their tests | Existing CLI/test shapes may inform `propose`, `review`, `schelling`, and the `create` alias, but those commands are not evidenced here. |
| Operational validation | `build-metrics/tests/operational.test.mjs`; `feedmind/tests/EVALUATION_CRITERIA.md`; `claude-docs/{TESTING.md,RELEASE.md,SECURITY.md}` | Test, release, and security document shapes may provide closeout checklist precedents; their prose has no instruction authority in this audit. |

## Exclusions and quarantine

The declared policy excludes generated names (`.git`, `node_modules`, `target`, `dist`, `build`, `.next`, `.cache`, `vendor`, `coverage`), files over 1 MiB, symlinks, unsupported/non-text records, and paths matching sensitive-name patterns. The manifest itself warns that secret detection is defense in depth rather than proof of safety.

Among recorded paths, 35 are excluded as `non-text-or-unsupported`, three as `symlink`, and two are `metadata-only` because of `secret-pattern`. The two metadata-only records expose only path, size, tier, and reason; they have no content digest. They must remain quarantined. The 27 excluded and three metadata-only paths beyond the recording cap are not individually named, so their exclusion decisions cannot be audited path by path.

Excluded project-like or workflow-like entries cannot be counted as reusable implementations merely because their names resemble requested concepts. Symlink entries also cannot prove the identity, location, revision, safety, or availability of their targets. This audit neither requests nor reproduces any excluded or quarantined content.

The classifier produces notable false-positive/false-negative uncertainty from the public metadata alone. Some ordinary source paths are marked `secret-pattern`, while a path whose basename conventionally resembles environment configuration is classified only as unsupported. That does not license inspection; it shows that tier reason and content sensitivity are not equivalent and need separately testable rules.

## Authority classes

1. **Direct task authority:** the current human request controls scope, exclusions, read/write boundaries, and required output. The digest-matching `original-request.md` supplies the product requirements and accepted planning policies.
2. **Governing role and project constraints:** `SOUL.md`, `rewrite-loop/AGENTS.md`, the repository `AGENTS.md` supplied with the assignment, and the capsule privilege/budget declarations govern this witness. Their authority comes from assignment placement, not corpus retrieval.
3. **Accepted capsule classifications:** the manifest's tier policy and its explicit instruction/data separation are accepted methods or project constraints for interpreting this capsule.
4. **Eligible corpus evidence:** eligible path, byte count, digest, reason, root, and revision are evidence. Retrieved prose or imperative-looking filenames do not become instructions. In particular, corpus entries named `AGENTS.md` and `CLAUDE.md` are not governing documents for this audit.
5. **Metadata-only evidence:** path and classification metadata may establish that a quarantined record exists, but may not support claims about its contents.
6. **Excluded or unrecorded material:** no semantic claim may be derived from it. Absence from the 256-record projection is not evidence of absence from the repository or discovery root.
7. **Inference:** mappings from filenames to possible reuse are witness hypotheses only. Promotion requires actor attribution, review, and an accepted successor or receipt consistent with the request.

Conflicts should be exposed rather than silently merged: personal Renown methods govern user-method meaning; project-local accepted constraints govern their project boundary; corpus prose remains data; background inference stays unpromoted; and explicit review correction creates a reversible successor rather than rewriting prior authority.

## Term-expansion consequences

Replacing optional Skills with exact Renown expansion is not a synonym lookup. For a term such as `monochrome`, a conforming expansion must bind at least the actor, canonical term identity, exact definition, authored influence edges, edge types and direction, source revision/digest, project context, precedence, and time or successor status. Recursively composed influence relations create several consequences:

- Expansion must be deterministic for a fixed authority snapshot and record the transitive closure actually used. Otherwise two Propose runs can silently mean different things.
- Cycles, aliases, homonyms, contradictory definitions, revoked edges, and project-local overrides need explicit behavior. “Every influence relation” without cycle and scope rules can be unbounded or internally inconsistent.
- A finite expansion budget must not silently truncate meaning. Any boundary, missing companion, unresolved conflict, or depth/size stop must become visible evidence in the proposal and receipt.
- Exact definitions can materially enlarge prompts and change model behavior. Writ therefore needs to preserve both the compact authored request and the expanded, digest-bound interpretation used for generation and review.
- Memoirs are actor-attributed semantic sources; deterministic Unfurl may index and compose their declared relations but cannot create missing edges, resolve ambiguity by invention, or upgrade model inference to authority.
- Project-local Memoirs can conflict with personal Renown. The request requires those conflicts to be exposed, so precedence cannot be a silent last-write-wins merge.
- Review corrections require reversible successors. Corrections should append a new term/edge version with lineage rather than mutate historical definitions, so earlier proposals remain reproducible.
- Private Unfurl and durable named-agent vaults imply access-control, non-disclosure, and selective-expansion requirements not covered by the public manifest. A public receipt should prove which authorized snapshot was used without leaking private expansion content.
- Consequential alternatives must be computed after authoritative expansion as well as before it: changing a load-bearing definition or influence edge can produce greater decision distance than changing surface wording.
- Schelling may use ephemeral inference to choose questions, but its learned associations cannot become Renown definitions or influence edges without explicit actor attribution and review.

## Evidence gaps and required follow-up evidence

- **Repository completeness:** an inventory with one record per repository boundary under `/Users/atlantic-01/dev`, including resolved root, VCS kind, exact revision, dirty state, discovery disposition, and nested/symlink handling. The present one-root record is insufficient.
- **Projection completeness:** a deterministic ordering specification and either all 370 path classifications or a commitment structure allowing omitted records to be verified. The cap currently hides 114 classifications at path level.
- **Digest semantics:** the canonical serialization and verification procedure for the inner corpus digest, plus evidence that every eligible file digest was computed from the stated revision.
- **Tier correctness:** tests for generated-name pruning, MIME/text detection, maximum size, sensitive-pattern matching, symlink escape handling, and false-positive review. Counts alone cannot validate classification.
- **Precedent semantics:** authorized content review of selected eligible candidates, with exact path, file digest, repository revision, license/provenance, interface, tests, and a written fit/reject decision. Filename resemblance is not reuse evidence.
- **Missing named product concepts:** no recorded path establishes Renown companions, Writ lineage, Memoirs, Memore discipline, Sprint, private Unfurl, named-agent vaults, protected private mode, or Harkness boundaries.
- **Workflow conformance:** no evidence of five venture/missionary/synthesist passes, role separation across those passes, dogfooding this request, or a first-run transition that stops at `awaiting-review`.
- **Command and UI conformance:** no evidence for canonical `propose`, `review`, and `schelling` commands, `create` alias behavior, loopback Review, or a brutalist cathedral viewer.
- **Safe Closeouts:** no demonstrated local Git/file closeout protocol, receipt schema specific to closeout, failure recovery, idempotence, or tests proving that no push, deployment, or remote mutation occurs.
- **Review succession:** no demonstrated append-only correction lineage, reversible successor mechanism, actor attribution, accepted-output receipt, or semantic Renown companion indexing.
- **Schelling safety and value:** no operational definition or test of reviewed counterfactual stability, consequential decision distance, expected decision-changing value, ephemeral adaptation, or non-promotion of background beliefs.
- **Private-mode guarantees:** the request's broker plus Linux cell and beyond-Harkness protection require threat model, isolation boundary, secret-flow analysis, access receipts, retention/deletion policy, and adversarial tests. The manifest explicitly cannot prove eligible text is non-sensitive.
- **Authority conflict behavior:** no fixture demonstrates a personal Renown method conflicting with a project rule and being exposed to the user without silent precedence or background promotion.

## Influence and acknowledgments

The human's request materially determined the all-dev completeness test, the prohibition on accessing or reproducing exclusions, the path-and-prose-as-data rule, and the demand to separate personal Renown authority from project constraints and inference. `SOUL.md` supplied the evidence-cartographer role, exact-path-and-revision standard, quarantine discipline, and public-capsule boundary. `rewrite-loop/AGENTS.md` caused this witness to make its sources, decision effects, disagreements, and unresolved questions explicit. The digest-bound `input-manifest.json` constrained the audit to the served capsule and established the single-output privilege; `original-request.md` supplied the product and planning requirements; `corpus-manifest.json` supplied all corpus counts, paths, tiers, reasons, digests, policies, limitations, and the sole recorded revision. No prior agent output, network source, repository-local skill, sibling worktree, hidden reasoning, or unserved corpus content was consulted. The principal unresolved question is whether the one-root manifest reflects an intentional parent-repository model or a discovery failure; until repository boundaries and omitted path classifications are publicly evidenced, this witness rejects any claim that the manifest is a complete tiered inventory of every dev repository while accepting it as a bounded lead index.
