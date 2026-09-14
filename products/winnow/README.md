# Winnow

**Status:** alpha — survey suite 27 pass / 0 fail / 6 skip; 0 gates; 0 consumers; README present in survey, measured 2026-09-14T08:11:12.580Z at fd29d2450a96abc68a6fc98b1effeb649a35f818.

A local workbench for following a claim back to its sources, preserving every document edition, and seeing when the evidence changes.

Purpose: make source provenance, edition change, and evidentiary limits inspectable locally.

Start reading at `src/model.ts`; run `bun test products/winnow/test/core.test.ts --test-name-pattern "Writ preserves versions"` from repository root. Its one pass and zero failures prove versioned core records.

Winnow combines the existing legislative analysis engine with Renown document structure, Writ history, Harkness read decisions, and established citation styles. Citation Machine informed the citation workflow; this product is independent of citationmachine.net.

## Start

Run from the canonical Soverain2 checkout. This checkout's existing dependencies must be available. The tested tools are Bun 1.3.10, Python 3.12, uv, Git, and Pandoc 3.10.2 with citeproc.

```sh
bun products/winnow/scripts/setup.ts
bun products/winnow/src/main.ts serve --demo
```

Open [Winnow locally](http://127.0.0.1:4387/). The guided example uses explicitly synthetic sources. Create your own investigation to begin collecting documents.

Python adapters install under the ignored `fleet/.local/winnow-runtime/` directory. Setup requires uv and Pandoc to be installed; it does not change the repository's root dependency manifests. `WINNOW_BASE_PYTHON` selects the Python used for a new adapter environment. Python 3.11 or newer is required.

To enable selected Renown folders:

```sh
bun products/winnow/src/main.ts serve --allow-root /absolute/path/to/a/selected/folder
```

The service listens only on `127.0.0.1`. The default library is `fleet/.local/winnow/workspace`; use `--data /absolute/path/to/a/workspace` for another dedicated library and `--port` for another local port. `SOVERAIN2_ROOT` selects the canonical stack root. `WINNOW_PYTHON` and `WINNOW_PANDOC` may select existing runtimes.

## Follow an investigation

1. **Capture sources.** Add a public URL, DOI, a congressional identifier such as `119:hr:1:ih`, a document file, pasted text, or a permitted Renown folder. Each capture preserves original bytes, an extracted reading layer, metadata, and their digests.
2. **Record claims.** Write an assertion or select an exact passage and use **Record source claim** to retain where the assertion originated.
3. **Connect evidence.** Select or paste an exact quotation. Identify whether it supports, contradicts, contextualizes, quotes, or derives a claim. Record who reviewed it and why. Repeated quotations require an exact selection.
4. **Add an edition.** Bring revised content, refresh a public source, or correct its metadata. Earlier editions and citations remain available. Changes show exact text and bibliographic differences.
5. **Review the consequences.** Citations to earlier editions are flagged for review. An unchanged quotation may be explicitly confirmed in the new edition; its earlier link remains in history.
6. **Trace and export.** The provenance map connects the document that states a claim with the documents supplying its evidence. References supports APA, MLA, and Chicago. Export a bibliography, BibTeX, RIS, CSL-JSON, a Renown record, a readable HTML report, or a complete evidence bundle.

Search `^evidence` or another Renown selector to retrieve written passages across the selected investigation's preserved editions and records. Ordinary text search covers the latest captured source editions. Public search uses Crossref; `WINNOW_SEARCH_URL` optionally enables a public SearXNG endpoint. Public queries are sent only when requested.

The legislative reader retains **bill against baseline**, **amendment against bill**, and **XML version comparison** modes. It runs over explicitly selected XML captures and preserves the original engine's ambiguity, baseline, and coverage information.

## Portable records and recovery

Complete bundles contain source bytes, extracted text, records, edition lineage, exact quotations, and integrity digests. Import verifies these before writing. Keep a downloaded bundle as a portable backup.

Every recorded operation also has a Writ commit in the app's dedicated library. Original source folders are never committed or changed. Indexes are derived and can be rebuilt by querying again.

If a write is interrupted or a commit fails, Winnow stops further writes and reports pending changes. Run `verify` against that workspace and preserve it for inspection. Winnow does not silently discard or complete pending data. A known-good bundle can be imported into a fresh `--data` workspace; the original workspace remains available for recovery.

```sh
bun products/winnow/src/main.ts --help
bun products/winnow/src/main.ts verify
bun products/winnow/src/main.ts query --selector '^evidence'
bun products/winnow/src/main.ts export --case INVESTIGATION_ID --format bundle > evidence.json
bun products/winnow/src/main.ts import-bundle --data /path/to/a/fresh/workspace --file evidence.json
```

## Coverage

Renown, UTF-8 text/Markdown, inert HTML, legislative XML, and text-bearing PDFs are supported. PDF evidence addresses the extracted text layer; the original PDF is needed to inspect layout and images. Scanned, encrypted, malformed, unsupported, or unavailable sources produce explicit errors or gaps. DOI resolution captures bibliographic metadata; it does not pretend to have retrieved the article's full text. Source links are reviewable candidates and are never automatically treated as supporting evidence.

Integrity checks establish that retained bytes, quotations, and references agree. They do not establish factual truth, source authorship, or current legal effect. Authority and currency remain separately recorded. Harkness enforcement is advisory.

This is a working **local source-run preview**. It uses canonical public exports but has not received Fleet registration, package qualification, or activation receipts. Nothing is publicly deployed or automatically published.

## Development records

- [Implementation plan](../../plans/PLAN_citationmachine-one-shot_20260910.rn)
- [Architecture and contracts](ARCHITECTURE.rn)
- [Verification record](VERIFICATION.rn)
- [Original Winnow adapter provenance](legislation/DONOR.rn)
- [Citation style provenance](styles/PROVENANCE.rn)

```sh
bun node_modules/typescript/bin/tsc -p products/winnow/tsconfig.json
bun test products/winnow/test
HYPOTHESIS_STORAGE_DIRECTORY=fleet/.local/winnow-runtime/hypothesis PYTHONPATH=products/winnow/legislation fleet/.local/winnow-runtime/python/bin/python -m pytest products/winnow/legislation/tests -q
```

HTTP integration tests temporarily bind a loopback port. No test executes the sibling Winnow project.

## Documentation contract

Winnow exports local capture, query, verification, import, export, and portable evidence workflows. It promises integrity, not truth, authorship, currency, or legal effect.

With installed dependencies, run the entry command; expect 1 pass, 16 filtered, and 0 fail. A nonzero exit marks a core regression.

Owner: unknown; no product authority names an accountable maintainer or contact. Changes use repository review records under `reviews/gates/`.

This project has no child projects.

