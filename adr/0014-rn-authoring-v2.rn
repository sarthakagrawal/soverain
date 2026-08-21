# ADR-0014: `.rn` authoring v2 — sugar grammar, versioned definitions, resolution panel, git gate

## Status

accepted

> Authored 2026-08-18, on top of `products/renown-vscode` v0.2.0 (ADR-0013).
> Every commit touching `products/renown-vscode/**` under this increment cites
> `[ADR-0014]`.

## Context

`design_questions/20260818_rn-authoring-sugar-and-resolution-panel.md` is the
specification this ADR authorizes against. Tiers 1-4 of the write-time sugar
(`products/renown-vscode/src/sugar.ts`, claims VSC-SUGAR-1..4) already ship. This
increment adds: whole-line wrapping (grammar v2), a corpus write path for coined
rags and versioned definition edits, the ancestor-stack commit message, a
definition-version replay lens, a two-group resolution panel, and a git gate —
all write-time tooling in `products/renown-vscode`. **No change to
`packages/renown-core` or `specs/normative/renown-spec-1.0.md`.**

The grammar facts this build is gated on were measured, not assumed, against the
real `parseDocument` (a scratch `tsx`-run copy of `packages/renown-core/src`,
per the design doc's own method) before any transform was written —
`products/renown-vscode/docs/_work/v2_step_1_grammar.json` records the
measurements. Two grammar points came out underspecified by the design doc and
were resolved by construction, both recorded there and restated in `sugar.ts`'s
own comments:

1. **Sentence attachment.** The design doc specifies that a rag list's prose
   attaches to "the sentence" before the `;` terminator and that text after the
   list's closing period starts a new sequence, but does not say what happens
   when *earlier*, unrelated prose (its own already-terminated sentence) sits
   between two list triggers on the same line (`"Two lists?; a, b. Middle
   prose. Third?; c, d."`). Resolved: every list attaches to only its own
   immediately-preceding sentence; every other sentence in the prose window —
   before or after — becomes its own untagged sequence. Verified against the
   real parser: 4 rags across 3 sequences for that exact input.
2. **Coined-name grammar.** The design doc's own `RAG_NAME` recognizer (tier 4)
   is the PARSER's rag-lexeme charset (`[a-z0-9][a-z0-9_-]*`), looser than the
   REGISTRY's `ragNamePattern` (`/^[a-z]+(?:[-_](?:[a-z]+|[0-9]+))*$/`, each
   hyphen segment pure-letter or pure-digit). A coined phrase like "b2b synergy"
   would previously coin to `b2b-synergy`, whose `b2b` segment satisfies
   neither — `registry-write.ts`'s `coinRag` would reject it. `sugar.ts`'s new
   `desugarLine` normalizes at the coining site instead (`b2b` → `b-2-b`), so a
   coined name is always one the registry can hold.

## Decision

### D1. Grammar v2 (`sugar.ts`)

`desugarLine` (new, pure, exported) implements the decided grammar: every line
becomes one or more `{<…>}` sequences; a `;` after a second punctuation mark
opens a comma list that runs to the next period or end of line and attaches to
its one preceding sentence; a leading `^` on a list item is tolerated and
stripped; every rag list is emitted space-separated. `desugarListLine` (tier 4)
is UNCHANGED — it is its own narrower, already-pinned contract (VSC-SUGAR-4,
`test/sugar.test.ts`'s "a line with no list … is left alone" case) — `desugarLine`
is the new tier the v2 wiring calls, superseding it in the wiring only.

`wrapDocument` (new, pure, exported) sweeps a whole document. The exclusion set
is derived, not hand-written: `exemptLineNumbers` calls the SAME
`markdownProfile.partition` the real parser runs, so fenced/indented code is
whatever the host profile says it is; `isStructuralLine` recognizes markdown
headings and list markers; `isEntityCardSource` recognizes the entity-card
template (`@soverain/renown-identity`'s `scaffoldCardSource` shape) and disables
wrapping for the whole file. A line already carrying `{<`/`>}` is left alone,
which is also the idempotence proof: a second pass changes nothing.

The keystroke hook (Enter) and a NEW paste hook (any insertion whose text
contains a newline) share one code path, driven by how many lines the change
completed. A NEW `workspace.onWillSaveTextDocument` sweep runs `wrapDocument`
over the whole file, catching a paste's own final unterminated line and a
file's last line when it has no trailing newline — cases the keystroke hook
structurally cannot reach.

### D2. The registry write path (`registry-write.ts`, new file)

`coinRag(corpusRoot, handle, kind)`: writes `entities/<handle>.rn` (definition
literally `undefined`, no version atom) FIRST, then the registry entry — a
failure between the two steps leaves an orphan card, never a dangling registry
reference. `mintDefinitionVersion(corpusRoot, handle, cardRelPath, text,
editKind)`: operates on the card's raw text at the section level ("Current
definition:" / "History:"); the ONE `^def-vN(active)` modifier that stops being
active gets `superseded_by(def-v{N+1})` (+ `edit(kind)`, default `"clarify"`,
the one kind `edits.ts`'s lint accepts with no `drift(…)` subtree) appended to
IT and only it; every other byte — every already-historical entry, every word
of prose — is copied verbatim. This is what "no existing version atom is ever
mutated" means operationally.

Every write goes through `writeFileAtomic` (temp file, then `renameSync`):
never a half-written card or registry file. Failure modes are named,
non-throwing `WriteFailure` values: `invalid-name`, `name-collision`,
`registry-unreadable`, `registry-malformed`, `registry-unwritable`,
`card-unreadable`, `card-unwritable`, `not-a-directory`.

### D3. The ancestor stack (`ancestry.ts`, new file)

`buildAncestorStack` walks the parent chain already in `graph.sequences` from a
rag occurrence outward to (not including) the document's virtual root, slicing
the ORIGINAL SOURCE TEXT at each ancestor's own span rather than re-serializing
structured fields — every ancestor's text in the commit message is
byte-identical to what the author wrote. `formatCommitMessage` renders the
design doc's worked example verbatim in shape.

### D4. The git gate (`git-gate.ts`, new file) — scope decided empirically

**The gate guards ONLY the authoring write path** (`coinRag`,
`mintDefinitionVersion`, the resolution panel's save) — never `activate()`,
never the pre-existing read-only surfaces. This was checked against both
corpus-staging conventions already live in this repo's own suites, not
assumed:

- `conformance/renown-e2e/harness.ts`'s `stageCorpus()` DOES `git init` its
  staged `mkdtemp` corpus and commits it twice.
- `conformance/renown-e2e/vscode-doc-claims.ts`'s OWN fixture corpora
  (`mkdtempSync(join(tmpdir(), "vsc-doc-claim-corpus-"))` etc.) do NOT `git
  init`, and MANIFEST_CLAIMS/CARD_CLAIMS/AUDIT_CLAIMS/SETTINGS_CLAIMS all
  exercise a real `activate()` against them.

A gate on `activate()` would pass the first suite and break the second scoping
the gate to the write path passes both, and matches the design doc's own
framing precisely: "a definition edit that cannot be committed is an unrecorded
change of meaning" — the gate protects edits, not reads.

`checkGitGate` runs one `git rev-parse --is-inside-work-tree`. Outside a
repository, the write shows one blocking `showErrorMessage` with an
"Initialize Repository" button (`initGitRepo`, one `git init`) — the shortest
path back to working, one step.

### D5. The definition-version lens (`version-lens.ts`, new file)

`buildVersionLens` is built on what already exists, per the design doc's own
constraint: the write-time pin from `.renown/receipts/{lsp,mcp}.jsonl`
(`defVersion`, keyed by document + byte span), the versions already in each
card (`readCard`'s `versions[]`), and the corpus graph (`graph.ragIds`) for
every occurrence's handle and span. **No git-history reconstruction is
attempted.** An occurrence never served through completion (typed directly, or
receipts were off) has no recorded write-time version; the lens says so
(`pinSource: "none"`) and `selectVersionText`'s `"as-written"` choice falls back
to the card's current active version for that occurrence, rather than guessing
one from git blame. This is a stated limitation (open question 1 in the build
report), not a silent wrong answer.

### D6. The resolution panel (`resolution-panel.ts`, new file)

`computePanelRows` (pure-ish, read-only IO) lists every distinct rag handle
used in the open document, split into `needs-resolution` (card is still the
literal `undefined`) and `defined` (card has an active version). `saveResolutionPanel`
runs the git gate, then `mintDefinitionVersion`, then builds the ancestor stack
for the occurrence in the open document and does `git add` + `git commit` as
ONE action — any early return leaves nothing written and nothing committed. The
webview itself (`renderPanelHtml`, `createResolutionPanelHandler`) cannot be
exercised without a running editor — residual risk, carried from the design
doc into the v2 plan and now into this ADR.

### D7. Manifest and contract bookkeeping (pinned surface, ADR-0013 D3/D5 widened)

Two new commands, registered — like every existing command — in
`src/extension.ts` only (never inside `sugar.ts` or `resolution-panel.ts`):
one designated registration site, so `test/packaging.test.ts`'s
`registeredCommandIds()` scan (which reads `src/extension.ts` alone) stays a
true bidirectional pin.

| command id | title |
|---|---|
| `renown.showVersionLens` | `Renown: Show Version Lens` |
| `renown.showResolutionPanel` | `Renown: Show Resolution Panel` |

One new setting:

| key | type | default | semantics |
|---|---|---|---|
| `renown.authoring.enabled` | `boolean` | `true` | `false` turns off grammar-v2 whole-line wrapping, coining, and the resolution-panel/version-lens commands' write path; the three original typing shortcuts (tiers 1-3) and every ADR-0013 read-only surface keep working. The prudent escape hatch for "coining a rag writes to the corpus during ordinary typing." |

`products/renown-vscode/package.json` `version` → `0.3.0`. `contributes.languages`
and `activationEvents` (D1 of ADR-0013) are UNCHANGED. `test/packaging.test.ts`'s
two ADR-0013 manifest tests are updated in place (six commands, four settings,
0.3.0) in the SAME commit as this ADR, per the project's own rule that a pinned
assertion is a tripwire landed with its authorizing ADR, never worked around.

**Zero new npm dependencies.** `registry-write.ts`, `ancestry.ts`,
`version-lens.ts`, and the parts of `sugar.ts`/`resolution-panel.ts` that read
corpus state import `@soverain/renown-core`, `@soverain/renown-index`, and
`@soverain/renown-identity` by RELATIVE PATH into their `src/*.ts`
(`../../../packages/<name>/src/...`), the SAME convention `server-main.ts`
already uses for `@soverain/renown-lsp` — not via a package-name import,
because this workspace's `node_modules/@soverain/*` symlinks are a `bun
install` product this build environment does not have (no `bun`, so `bun
install` never ran here to create them); the relative-path convention was
already the established way to avoid depending on that. `package.json`
`dependencies` is unchanged from v0.2.0.

## Consequences

**Positive.** The authoring layer described in the design doc ships: canonical
renown is always in the buffer, coined rags reach the registry immediately,
definition history is append-only with a provable ancestor-stack commit trail,
and an author can replay their own writing under any definition version.

**Negative and residual risks, ranked.**

1. **The webview panel's rendering and interaction are untested from this
   build environment** (no running editor here) — `computePanelRows` and
   `saveResolutionPanel`'s git/mint/commit sequencing are the tested surface;
   the HTML/postMessage wiring is not.
2. **`exemptLineNumbers` re-partitions the whole document on every eligible
   keystroke** (Enter, paste) rather than incrementally. Acceptable at
   write-time document sizes; a hot path for a very large `.rn` file is a
   follow-on performance concern, not a correctness one.
3. **The version lens has no git-history fallback.** An occurrence with no
   matching receipt has no recorded write-time pin; "as written" degrades to
   "as it reads now" for that occurrence rather than a value this build did
   not verify it could compute correctly.
4. **`renown.authoring.enabled` is activation-time only**, matching D2's
   existing precedent for the other three settings (`renown.restartServer`
   picks up a change).

## References

- ADR-0013 — renown-vscode local usability (document reach, configuration,
  self-sufficient commands); this ADR's D3/D5 widen ADR-0013's pinned command
  and configuration sets without touching D1's selector/activationEvents pin.
- ADR-0010 — renown write-time surface (receipts, the `renown-receipt/1` shape
  this ADR's version lens reads).
- `design_questions/20260818_rn-authoring-sugar-and-resolution-panel.md` — the
  specification.
- `products/renown-vscode/docs/_work/v2_step_1_grammar.json` — the measured
  grammar facts this build is gated on.
