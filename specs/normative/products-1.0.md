# products-1.0 — the five products and four applications (v1 contract)

> **FROZEN NORMATIVE DOCUMENT** · Source: `soverain-build-spec.md` at tag
> `spec-baseline-1.0`, with CONFLICTS.md corrections #6/#7/#8 applied · Frozen: 2026-07-27
> · ADR-0004. Package/product naming here is authoritative (DECISIONS.md 2026-07-27).

Each stack package is proven by a user-facing product that dogfoods it. Products are
**independently installable**: uninstall any product and every core workflow of each other
product must still pass (the defining test, per
`genAI-tradeoffs/analyses/write-reknown-neutral-resource-handoff.md`). Products depend on
`@soverain/*` packages only — never on each other. All v1 products are CLI-first
(`--json` on every verb, non-interactive mode available); GUI shells are post-v1.

## Package → product table

| Package | Stack guarantee (v1 scope) | Product | v1 product surface |
|---|---|---|---|
| **harkness** | Scopes as inspectable deterministic types over `{operation, resource}`; inert templates until `ground()` (harkness-grounding-1.0); fail-closed; audited. Advisory on macOS, native (Landlock) on Linux — labeled honestly (authority-model-1.0). | **Harken** (binary `hark`) | `hark run <scope> -- <cmd>` spawning any process (and its children) under a grounded scope; `hark ground / explain / audit`; `HARK_SHADOW=1` observe-only mode. |
| **writ** | Simplified version control over all governed text: auto-track rules, structured commit messages, desks as typed views with deterministic snapshots and a codegen'd `writ/desks` module; cross-repo desk commits. | **Written** | Explorer for version-controlled text: desk browsing, fast search, and a cryptographic lock manifest — hash-lock files/desks so agents are verifiably locked out (verify hook + scope integration). |
| **renown** | `{< … >}` sequences + `^rag` annotations as a soft superset of natural language (renown-spec-1.0, renown-types-1.0); strip round-trip; three query kinds; SQLite index. Standalone — depends on nothing else in Soverain. | **Reknown** | Secure local notes: `.rnd` = a directory of markdown sequence documents; per-region permissions (disjoint governed regions only, CONFLICTS #11) brokered through harkness scopes; a localhost API exposing granted sequences to agents. |
| **memore** | Agent memory as a recursive tree of **spectacles** — `{never, guarantee, guidance, modify}` — where each spectacle pairs the situation it applies to with how the situation is handled; intersection composition with clause identity. | **Mesmer** | `mesmer distill "<instruction>"` → a tree of spectacles whose situations are rags; a bundled RAG service (`mesmer match`) using the rag index as the retrieval interface to memories. |
| **sprint** *(CONFLICTS #6: the build-spec heading "Spectacles" is corrected to Sprint)* | All computations as pairs of deterministic code (**spine**) and natural-language judgement criteria (**tissue**), with `next` chaining; frozen run manifests; logged runs. | **Print** | Register scripts as sprints with a goal-check tissue; agent runs execute under harkness scopes with writ/desk-tracked state and are logged to a run DB that future agents mine to improve the spine — **improvement is proposal-only, never auto-promoted**. |

## Applications (build order per DECISIONS.md 2026-07-27)

1. **Athena** — adopt renown per `athena/renown-mvp-plan.md`: deterministic ragraph +
   typed QueryPlan over the renown index; graph scripts registered with Print; user notes
   about source documents stored in Reknown, separate from any LLM.
2. **Rough Harbors** — Reknown as the base app (.rnd notes); starred/saved messages
   processed through Mesmer into atomized spectacles (every Ship's-Log entry a Memore
   object); Written as the per-user search surface.
3. **RSG (Ready, Set, Guru)** — rebuild of the News-3.0 lineage: feeds as **desks** (not
   folders); per-source verbatim / summarize / analyze grants enforced through scopes +
   desks + sequence regions (separation-projection enforcement, not a rights string);
   attribution mandatory; user analysis preferences saved as spectacles through memore.
4. **Press** — from an idea for a software project: memore-backed knowledge of open-source
   tooling; identification of what can be deterministic; a build plan written as sprints;
   simulated users as shareable persona spectacles; debates among personas under harkness
   knowledge boundaries.

## Standing product rules

- The stack-first rule applies: a product/app task that hits a stack deficiency fails
  honestly into `stack-gaps/`; the fix lands in the stack with a generic conformance test.
- Products never re-implement stack semantics (merge-gate smell list); an app may not
  depend on another app, a product may not depend on another product.
- Every product decision that grants, denies, or locks is auditable and carries its
  `enforcement` label (authority-model-1.0).
