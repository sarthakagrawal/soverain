# CONFLICTS — resolved drift across the spec corpus

> Part of the v1 normative freeze (ADR-0004, find-tradeoffs `renown-1.0-freeze`,
> 2026-07-27). One line per resolved conflict: **winner in bold**, loser noted, reason.
> The corpus documents remain historical and are NOT edited; these resolutions apply to
> the frozen copies in `specs/normative/` and to all implementation.

| # | Conflict | Resolution |
|---|---|---|
| 1 | Rag/tag identifier grammar: `renown-types.md` §3 (lowercase + `-` only) vs `renown-spec-0.9` (admits `_` separators and digit segments, e.g. `vintage-1996` one atom, `model_year1996` = `model_year`[1996]) | **v0.9 grammar wins.** v0.9 is the consolidated draft and its atom-opacity invariant depends on this grammar. renown-types-1.0 §3 carries a supersession amendment. |
| 2 | Numeric modifier storage: renown-types host `number` vs v0.9 open question 6 | **Canonical decimal strings win** (sign/int/frac digits, `-0`→`0`, trailing-zero trim; exact identity = canonical string equality). Required for cross-language digest stability with the future Rust broker; float64 mirrors are candidate-index-only with mandatory exact recheck. |
| 3 | Exact-mode canonicalization vs registry declarations (math-review defect 3: `^wink[0,1)` vs `^wink[0]` on an integer-declared tag) | **Exact mode stays registry-blind** (syntactic canonicalization; documented intensionality, matching v0.9 §6.4). Overlap/dimension modes are registry-aware. |
| 4 | "Every Markdown document is a valid host" vs CommonMark indented code blocks / container-prefixed fences (math-review defect 1) | **Lexical fence detection retained; the divergence is published and fixtured.** Not silently fixed in v1. |
| 5 | Vocabulary: `rag` vs "tag occurrence"; `--field` vs "overlap" | **"rag" stays the user-facing name** for a tag occurrence; **"overlap"** is the normative name for what earlier drafts called field matching. |
| 6 | Fifth package name: README `## Sprint` vs build-spec heading "Spectacles" (whose body describes spine/tissue) | **Package is `sprint`; "spectacle" is exclusively Memore's unit.** The build-spec heading is recorded as corrected in products-1.0. |
| 7 | Product names: build-spec `Harken/Written/Reknown/Mesmer/Print` vs analyses `Hark/Write/Reknown` | **Build-spec names win** for products; the Harken binary is **`hark`** (the analyses' CLI grammar `hark run`/`hark shell` is unchanged). npm scope `@soverain/*`. |
| 8 | `.rnd` extension: "Renowkned" authoring form (codex-analysis/rust-port) vs Reknown's note container (build-spec) | **`.rnd` = Reknown's note container** (a directory of markdown sequence documents). The rust-port "Renowkned" authoring-form idea is not part of v1; plain `.rn` files are the Renown source form (`foo.py.rn` → `foo.py` convention per README). |
| 9 | "Sprints are spectacles, which are tags, which are desks, which are scopes" (README) vs the isomorphism refutation (design_questions/isomorphic-scopes) | **Refutation wins.** Five distinct nominal sorts; explicit revision-bound adapters in `@soverain/soverain-lifts`; the only sanctioned shared kernel is kernel-1.0's five branded Forms. |
| 10 | The `^rw(editor)` "hat trick" (document text grants permission, README) | **Descriptive by default.** A document rag can define a desk/policy *template*; it becomes authority only through an authenticated external grant source designating that document+revision, then `ground()` (per rust-vs-typescript §7.3 and harkness-grounding-1.0). Implemented as a visible lift, never an implicit coercion. |
| 11 | Sequence-scoped permissions over laminar spans (README/build-spec) vs the laminar-leak finding (reknown-sequence-scoped-document-authority) | **v1 authority attaches only to disjoint governed regions.** Arbitrary nested sequences remain semantic annotations; a readable parent containing a denied child is a rejected grant shape, not a runtime filter. |
| 12 | Harkness surface: `agent({read, write, exec})` (readme-renown.md, historical) vs `scope()`/`ground()`/`workspace()` (README + grounding ADR) | **scope/ground/workspace wins**; `agent()` does not exist in v1. Harkness defines scopes around agents, not agents. |
