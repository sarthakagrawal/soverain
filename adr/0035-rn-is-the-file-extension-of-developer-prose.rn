# ADR-0035: `.rn` is the extension of developer prose; what stays `.md`, and why

## Status

Accepted (user directive 2026-08-20: "confirm that .rn files have all the same
properties as markdown except for making renown first class, then make all the
.md files .rn files")

## Context

ADR-0030 made renown the language of developer prose but changed no filenames;
the authoring rule in `DEVELOPMENT_PLAN.md` said new prose is `.rn` while
existing `.md` is annotated in place. The result was a corpus authored as
renown but named as markdown, and a standing question: does the extension cost
anything?

### Finding — `.md` and `.rn` are the same document to this stack

{<`profileForPath` in `packages/renown-core/src/tokens.ts` maps `.md`, `.markdown`, and `.rn` to the SAME object — `markdownProfile` — so partitioning, prose/exempt regions, sequence and rag recognition, diagnostics, indexing, query, and strip round-trip are not merely equivalent but literally the same code path. ^evidence ^parity>}

{<Verified empirically rather than by reading: the same bytes saved as `sample.rn` and `sample.md` (headings, a table, a `{<… ^rag>}` sequence, a fenced code region) produce `check` → `{"ok":true,"diagnostics":[]}` for both, and `ast --json` output that is byte-identical after normalizing the filename. Markdown structure is preserved exactly, because the markdown profile IS what `.rn` uses. ^evidence>}

The differences are all outside the parser, and all but one favour `.rn`:

- {<VS Code gives `.rn` the language id `renown`, and the extension's write-time authoring path admits ONLY `file`+`renown` and `reknown-rnd` documents (claim VSC-AUTHOR-SCOPE-1). Markdown gets read-only reach — diagnostics and hovers, no write-time wrapping, no completed-rag registration, no generated definition pins, no save-history commits. Renaming a document to `.rn` is therefore what makes renown authoring first class FOR THAT FILE; it is not cosmetic. ^evidence ^first-class>}
- {<A document's identity in this stack IS its path (`documentId = file`), so a rename changes document identity. Nothing in the current corpus keys a frozen digest on a renamed path, but the property is why the exclusions below are drawn where they are. ^constraint ^hazard>}
- {<Cost, stated plainly: GitHub, npm, and the VS Code marketplace render `.md` and show `.rn` as plain text. That is the whole of the loss, and it applies only to documents an outside reader reaches through those surfaces. ^constraint ^honesty>}
- {<Compound forms (`.ts.rn`, `.py.rn`) are deliberately NOT dispatchable — `profileForPath` returns null for them pending H11 conformance and a new ADR. Source files keep their own extensions and carry renown in comments (ADR-0030). ^constraint>}

## Decision

{<Every tracked `.md` file becomes `.rn`, except for six enumerated classes where the extension is load-bearing for something other than reading. ^decision ^rename>}

**What stays `.md`, and why each one must:**

1. {<**Governance** — `README.md`, `AGENTS.md`. Outside the agent route entirely; only direct human authorship may move them. ^constraint ^governance>}
2. {<**Frozen normative** — `specs/normative/**`. Frozen provenance under ADR-0004; may not be rewritten, and a rename is a rewrite of identity. ^constraint>}
3. {<**Named in the protected authority record** — the six documents and five interface contracts listed in `specs/normative/renown-authority.json`, including `adr/0004` and `adr/0021`. Renaming them requires editing a protected file, which is a receipt-gated or direct-human act, not a sweep. ^constraint ^protected>}
4. {<**Frozen fixture corpora** — `conformance/fixtures/**`. Test inputs whose identity is the fixture. ^constraint>}
5. {<**Ecosystem-mandated** — every package/product `README.md`. npm and the VS Code marketplace resolve that exact name; the authoring rule already exempts ecosystem-mandated files. ^constraint>}
6. {<**End-user documentation** — `products/renown-vscode/docs/user-guide.md`, `docs/ste-controlled-vocabulary.md`, `renown/docs/guide.md`, `renown/docs/misconceptions.md`. ADR-0030 excludes text shown to an app's end user, and these four are exactly that, pinned by the documentation-claim bijections. ^constraint ^carve-out>}

{<Where a document that MOVES is pointed to by a frozen artifact that may not be edited, the pointer is preserved by `specs/rename-ledger.rn` — a queryable old→new record — rather than by declining the rename or by rewriting a frozen document. ^decision ^ledger>}

{<The ADR harness pin moves with the corpus: `subagent/hooks/check-adr.ts` accepts `NNNN-title.rn` and continues to accept `.md` for the two authority-named ADRs. ^decision ^harness>}

## Consequences

- The corpus an agent must read to orient itself — decisions, plans, contracts,
  handoffs, analyses, ADRs — is now uniformly renown-first, and every one of
  those documents becomes writable-with-authoring-features in the editor.
- {<Two ADRs and five interface contracts remain `.md` inside otherwise-`.rn` directories. This is visible inconsistency with a recorded cause, which is preferable to a sweep that quietly edits a protected authority record. Queued: fold them into an R-ceremony that updates `renown-authority.json` under signature. ^risk ^queued>}
- Reversal: `git mv` in the other direction; the ledger records every pair.
