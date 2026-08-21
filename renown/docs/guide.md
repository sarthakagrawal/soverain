# Renown — the user guide

This is the guide to Renown: a program for annotating documents with structured
claims, indexing and querying those claims, composing them algebraically,
tracking the versioned identity of the entities and propositions they refer
to, calibrating confidence against outcomes, and measuring — never assuming —
how much of a corpus's day-to-day writing was informed by an up-to-date
definition. Every normative sentence below that ends with a `(claim …)`
marker is executed against the shipped CLI by `conformance/renown-e2e/
doc-claims.ts`; §13 indexes every one of them.

## 1. What Renown is

Renown treats prose as data without leaving prose behind. You write ordinary
markdown, TypeScript, JavaScript, or Python; inside it you mark spans of text
as *sequences* and attach *rag* occurrences — references to declared names,
optionally carrying a *modifier* (a scalar, an interval, or a set of values)
and further, nested annotations. A registry declares what those names mean:
their dimension, their scale, their domain. Everything downstream — indexing,
querying, the algebra, identity, calibration, similarity — is built on that
one annotation surface and nothing else. Renown never treats a tag as
authority: a claim is a claim, not a fact, until something outside the tool
resolves it.

The program is a single CLI, `renown`, dispatching seventeen verbs. Every
machine-readable result is a JSON envelope on stdout when `--json` is given;
exit codes are load-bearing and are never ranged over loosely — a script can
switch on them.

## 2. Install and first run

Renown ships as a set of npm workspace packages inside this monorepo; there is
no separate install step beyond the workspace's own `bun install`. Because
several verbs resolve sibling packages (`@soverain/renown-profiles-code`,
`@soverain/renown-algebra`, `@soverain/renown-identity`,
`@soverain/renown-calibrate`, `@soverain/renown-embed`, `@soverain/renown-lsp`,
`@soverain/renown-mcp`) through gitignored workspace links rather than a
published registry, a clean clone needs one ritual run once from the
repository root before the router can dispatch to any of them:

```sh
mkdir -p packages/renown-index/node_modules/@soverain
for p in renown-profiles-code renown-algebra renown-identity renown-calibrate renown-embed renown-lsp renown-mcp; do
  ln -sfn ../../../$p "packages/renown-index/node_modules/@soverain/$p"
done
```

Until a package is linked (or, mid-development, until it is merged), the
router's dangling-dependency pattern prints
`renown <verb>: not yet installed (provided by @soverain/<pkg>)` to stderr and
exits `2` — a deliberately boring failure, never a crash.

First run: `renown index <path-to-corpus> --json` walks the corpus, parses
every eligible document, and reports what it found. From there, `renown
check <file>` and `renown query --written '<selector>' --root <path>` are the
two smallest useful commands — the first validates one file in isolation, the
second asks the index a question. Running the CLI with no verb, an unknown
verb, or `--help` prints usage naming every one of the program's seventeen
verbs and exits `2`, program-wide (claim C-CLI-2); across the whole CLI, exit
`0` means the operation completed cleanly, exit `1` means it completed and
reported findings (diagnostics, lint hits, rejected judgments, below-floor
statistics — itemized, never silent), and exit `2` means a usage, environment,
or IO problem stopped the operation before it could run at all
(claim C-CLI-1).

## 3. Annotating documents

The annotation grammar is deliberately small. A *sequence* is a span of prose
delimited `{<…>}`; inside it, a caret introduces an occurrence:
`^name` references a declared handle or tag by its bare name, `^name[value]`
attaches a scalar modifier, `^name[lo,hi]` (with the appropriate bracket
shapes) attaches an interval, and `^name{a,b,c}` attaches a set. Occurrences
can carry their own nested meta-tree — `^binds[0.9](def-v1,judge(recorded))`
reads a graded judgment `binds`, its likelihood, and two payload children,
`def-v1` and `judge(recorded)`. Multiple occurrences on one sequence are
comma-separated: `^prop_hull-refit-ships,confidence[0.8](judge(tidewatch))`.

Four hosts share this one grammar: **markdown** and **text** are native;
**TypeScript/JavaScript** and **Python** are supported through a host-profile
wrapper that partitions the source into prose (comments, docstrings), opaque
program text, and exempt bytes, then runs the identical core parser over the
assembled prose stream before remapping every span back to host byte offsets.
A `.ts.rn`/`.py.rn` compound extension, or a bare `.ts`/`.py` file with
`--profile ts-js`/`--profile python`, selects the code host; markdown and text
never need a `--profile` flag.

## 4. The registry

`renown-registry.json` declares the vocabulary a corpus is allowed to use:
**dimensions** (scale, encoding, domain, and whether the dimension pools),
**tags** (which dimension a tag name draws from, whether it is required, which
modifier kinds it accepts), and, under the `renown/registry@2` schema,
**entities**, **propositions**, **adapters**, and **pool policies**. Multiple
registry layers (a machine-local user layer, a corpus layer) merge
*conjunctively*: a name declared identically in two layers merges into one
declaration; a name declared with incompatible shapes across layers is a merge
error — declarations never silently take precedence over one another.

Every occurrence of a declared tag is checked against its dimension's domain
at index time. The check is exact: a scalar or set member outside the domain,
a fractional value on an integers-only dimension, an interval not wholly
contained in the domain, or a modifier kind the tag does not declare — each is
reported as `RN006`, and indexing that document fails. The domain is
consulted as written; nothing is ever rescaled to make an out-of-range value
fit. `90` under a dimension whose domain is `[0,1]` is not quietly the same
claim as `0.9` — it is out of domain, and `RN006` fires rather than the value
being divided by a hundred behind the author's back (claim C-CORE-2).

## 5. Indexing, querying, and the dataset

`renown index <root> [--profiles code] --json` walks the corpus, parses every
eligible document, and reports `scanned`/`parsed`/`skipped`/`failed` counts
plus the list of failed documents with their diagnostics. `--profiles code`
additionally makes TypeScript/JavaScript and Python sources eligible.

`renown query (--written <selector> | --scope <selector>) --root <path> --json`
answers a selector against the index: `--written` looks only at level-0
occurrences; `--scope` looks at the full inherited set a sequence carries,
including what its descendants contributed. `renown ast <file> --json` renders
one document's full occurrence graph without touching the index at all — the
same shape the indexer stores. `renown adopt <file>... --json` reports
digraph/escape collisions that would corrupt a naive adoption of existing
prose into Renown's grammar, and `--write` repairs what it safely can.
`renown compile <file> [--map <path>] --json` strips a document to its host
output and, when asked, emits a line map pairing every output line to its
source line. `renown export --out <dir> --root <path> --json` reads the
*indexed* corpus (never re-parsing) into a portable dataset — sqlite and JSONL
tables that every downstream package (algebra's SQL oracle, calibrate,
identity's report/audit) can consume without touching program internals.

A file that carries no Renown markup at all strips through `renown strip
<file> --json` to bytes byte-identical to the input — there is nothing to
strip, so nothing changes (claim C-CORE-1). And because the code-host wrapper
never removes or reorders a line (only markdown's own collapse rule ever
does), `renown compile` over an annotated TypeScript or Python source produces
a line map that is exactly the identity — the source and stripped output share
line numbers one-for-one (claim C-CORE-3).

## 6. The query algebra

The algebra composes two layers. **Layer one** is boolean predicates over one
occurrence at a time: `exact`, `overlap`, `dimension`, `and`/`or`/`not`, and
`meta` (true when some node in an occurrence's meta-tree satisfies a nested
predicate). **Layer two** is set expressions over sequences: `written(pred)`,
`scope(pred)`, `carrier(pred)`, `all()`, `union`/`intersect`, and
`difference`. There is exactly one way to spell "sequences absent from a set":
`all() \ x`. There is no bare, unary negation at the sequence level — only the
binary difference `left \ right` exists, and an attempt to write a leading
`\` with no left operand is a parse error, not a silently-accepted expression
(claim C-ALG-1).

Every evaluated expression reports its own **fragment classification**:
`monotone` when the AST contains no `difference` and no `all()` (a streaming
engine could in principle evaluate it incrementally), `terminal` otherwise.
The classification rides every `renown-algebra-result/1` envelope's
`plan.fragment` field, never omitted, never inferred by the caller
(claim C-ALG-2).

The algebra has a mechanical translation to SQL over the exported dataset —
the conformance oracle that keeps the hand-written evaluator honest — and it
is a hard, contract-level law that neither the AST, the infix grammar, nor
the evaluator admits any similarity, embedding, or judge-shaped construct.
Hybrid retrieval composes algebra results with similarity as an *outer*
pipeline (`renown algebra … --json` piped through `--filter` into `renown
similar`); it is never a node inside an algebra expression itself, and an AST
document that tries to name one is rejected before evaluation ever begins
(claim C-ALG-3).

## 7. Versioned identity

Identity in Renown is definitional, by construction. An **entity card** is an
ordinary Renown document at a registry-declared path; it carries one sequence
per definition version (`def-v1`, `def-v2`, …), exactly one `active` marker
(unless the handle is frozen), and, on every superseded version, exactly one
`edit(<kind>)` record — `clarify`, `narrow`, `widen`, `split`, or `merge`. A
**clarify** edit means the same referent is being described more precisely:
it keeps the whole run of versions in one identity **class**. Every other edit
kind starts a new class (claim C-ID-1).

A superseded version whose edit kind is not `clarify` must also carry a
`drift(…)` annotation naming a declared drift kind, a likelihood, and a
`judge(…)` provenance child — the record of *why* the meaning moved and how
confident that assessment is. A superseded version missing that record fails
lint with a `missing-drift` finding; the identity audit reports it as an
error, not a warning that can be ignored (claim C-ID-2).

`split-into`/`merged-into` judgments on a card **freeze** the handle: once
frozen, any further corpus occurrence of that handle outside its own card is
quarantined as a `frozen-handle-use` finding unless git history proves the
occurrence predates the freeze (or, without git, the occurrence carries an
explicit `(def-vN)` pin). A frozen handle's old identity does not silently
keep absorbing new uses — new uses are lint-flagged until an author resolves
them (claim C-ID-3).

Write-time binding resolves *which* version an occurrence meant at the moment
it was written, from git history when available; `.renown/lock.json` records
the effective active version per handle, computed purely from card bytes and
the registry (no timestamps — `entities refresh` is idempotent). The
**identity audit**, `renown entities audit --root <path> --json`, is where all
of this becomes a measurement: with no `.renown/receipts/` directory present
it reports `receipts: null` and `informedUseRate: null` plus an explanatory
note — never a fabricated zero, because zero would claim something the
program has no evidence for (claim C-ID-4). Once receipts exist, an
occurrence counts as **informed** only when a well-formed receipt matches its
handle and document — preferring span containment when the receipt carries a
span, falling back to document-level matching otherwise — and the audit names
which join grain it used for each handle, so "informed" never means anything
looser than "receipt-matched" (claim C-ID-5).

The **judge** is the one place the program consults a model, and it is never
trusted blindly: judge output is validated against a closed vocabulary (the
declared drift kinds, the structural atoms, provenance payloads) before
acceptance, and anything outside that vocabulary is rejected in full — the
card keeps its exact prior bytes, and the rejection is itemized in the
envelope rather than silently discarded (claim C-JUDGE-1). CI never invokes a
live model to produce that output: the default provider replays a recorded
fixture keyed on the request, and the one seam that would shell out to a real
model is interlocked behind an explicit `RENOWN_JUDGE=claude` environment
variable that no automated run ever sets (claim C-JUDGE-2).

## 8. The write-time surface

Two servers make the identity claim measurable in practice rather than only
in principle. `renown lsp` speaks the Language Server Protocol over stdio: it
serves the active definition of a declared handle as completion documentation
the moment an author starts typing it, and a client that accepts the
completion (any LSP client that honors `CompletionItem.command` does, VS Code
among them) triggers a receipt — a `renown-receipt/1` record appended to
`.renown/receipts/lsp.jsonl` naming the handle, the version served, and the
span the accepted text landed at. Completion is never presented for a handle
Renown cannot resolve, and acceptance is exactly the event a receipt records
(claim C-LSP-1).

`renown mcp` speaks a hand-rolled newline-delimited JSON-RPC subset for
agent-facing writers. Its `check`/`compile` tools apply a **serve-before-accept**
gate: the first time a session's submitted text names a resolvable, unserved
declared handle, the call is rejected with the definition attached — the
rejection *is* the serving, and it is receipted atomically with the response.
The identical retry then passes. A proactive `definition` call serves the same
way without waiting for a rejection, but — because a serve is not a use — it
never carries a document or a span, so it can never masquerade as an informed
occurrence (claim C-MCP-1).

The VS Code extension is a thin client over the LSP server: hover, go-to-card,
inlay hints for scalar modifiers, near-atom hints sourced from
`.renown/near-atoms.json`, an audit status-bar item, and a card preview panel
all ride the server's custom `renown/audit` and `renown/card` requests. All
language intelligence lives server-side; the extension contributes editor
wiring only.

## 9. Calibration and pooling

`renown calibrate --dimension <d> --outcome <d> --dataset <dir> --root <path>
--json` joins, for every declared proposition handle, same-sequence confidence
occurrences against same-sequence outcome occurrences, and scores the
resolved binary predictions: reliability bins, Brier score, log loss, and
expected calibration error, with an explicit `belowFloor` flag on any bin
under the minimum sample count rather than a statistic quietly computed on too
little data. A prediction that turns out to be a 0-or-1 outcome scored wrong
makes one term of the log-loss sum infinite; the program reports `logLoss` as
`null` and counts the offending term in `logLossInfinite` rather than clamping
the infinity into something that looks like an ordinary number
(claim C-CAL-1).

`renown pool --policy <name> --dataset <dir> --root <path> --json` reduces a
proposition's multiset of same-dimension values under a **registry-declared**
pool policy only — `max` or `sum`, by exact decimal arithmetic, never floats.
An undeclared policy name, or a policy whose reduction is declared `none`, is
refused outright (`RC003`, exit `2`) rather than silently defaulting to some
built-in reduction (claim C-CAL-2). Every pooled value is reported alongside
its full multiset, each entry's originating occurrence, and the policy's named
independence assumption — a pooled number never travels without the evidence
and the assumption behind it.

`renown report calibration|review-queue|unresolved-propositions …` composes
these primitives into three canned reports; `calibration --segments <file>`
takes a `renown-entities-report/1` envelope and segments the same metrics by
identity class, the one place the calibrate and identity streams meet — as a
pinned file format, never a library import between the two packages.

## 10. Similarity and near-atoms

Similarity is a deliberately separate, adapter-stamped surface. `renown
similar <text> --root <path> --json` embeds a query and ranks corpus sequences
by cosine similarity over two channels (`bag`, the sequence's inherited
occurrence multiset; `prose`, its stripped text), fused by reciprocal-rank
fusion. Every result carries the embedding adapter's name and model identity
alongside its score, so a similarity score can never be mistaken for a match
produced by the deterministic core — nothing in this package's output can be
fed back into the algebra as if it were one (claim C-EMB-1).

`renown similar --near-atoms --json` is a different use of the same adapter:
it ranks every distinct pair of occurrence *names* in the corpus by embedding
distance and reports the pairs closer than a threshold — a lint against
accidental fragmentation (`buyers-remorse` and `buyers_regret` drawing
separate, disconnected annotation histories purely because they are spelled
differently). Finding any such pair is treated as a finding: the command
exits `1`, exactly the way any other lint in this program does
(claim C-EMB-2).

## 11. The identity audit and the published numbers

Renown publishes exactly one identity claim, and only in the conditional,
measured form `renown/renown-implementation-plan.rn` §1.3 states: versioned
identity holds for the demo corpus *as measured* — strict within (handle,
identity-class, informed use), graded across class boundaries, and bounded
exactly as far as its receipts and its corpus support, not one word further.
The frozen artifact that carries that measurement is
`renown/docs/identity-audit.json`: every number inside it is either copied
verbatim from a frozen `renown-entities-audit/1` envelope or a strict receipt
line count, every metric whose supporting input is absent is published as
`null` with a machine-readable reason rather than defaulted to a number that
would overstate the evidence, and the whole artifact is required to
byte-reproduce under regeneration from the same corpus and the same drive.
This guide does not restate any of those numbers inline — they live in that
one file, at that one path, and nowhere else, so there is exactly one place
they can ever drift out of date (claim C-AUD-1).

The artifact ships with its review section marked `queued`; the program's
sign-off checkpoint for exactly this claim is **C5**, delivered as a human
review of `renown/docs/identity-audit.json` against the corpus and receipts
that produced it. A future change to the published claim's wording, scope, or
number is a new architectural decision, never a silent edit to this guide or
to that file.

## 12. Envelope and exit-code reference

Every envelope-bearing `--json` result carries a versioned `schema` string,
and the set of strings that appear is exactly the frozen freeze lists below —
except the four m1/m2 core shapes, `check`, `strip`, `index`, and `query`,
which predate the versioning convention and are pinned to stay unversioned
forever rather than being retrofitted (claim C-CLI-3). One row below per
public envelope `schema` string frozen across the program. "Verb" names the
CLI surface that emits the schema; "Exit-code law" states, in prose, the
meaning of `0`/`1`/`2` for that surface (claim C-CLI-4).

| Schema | Verb | Exit-code law |
|---|---|---|
| `renown-ast/1` | `ast` | 0 ok · 1 diagnostics (parse/partition failure) · 2 usage/IO/missing profile |
| `renown-adopt/1` | `adopt` | 0 no collisions · 1 collisions reported (or `--write` leaves an unresolvable remainder) · 2 usage/IO/partition failure |
| `renown-compile/1` | `compile` | 0 ok · 1 diagnostics · 2 usage/IO/missing profile |
| `renown-linemap/1` | `compile --map` | carried inside `compile`'s own envelope; shares its exit law |
| `renown-export/1` | `export` | 0 ok · 1 one or more failed documents excluded · 2 usage/RX-class (not indexed, bad `--out`, bad `--format`) |
| `renown-dataset/1` | `export` (the on-disk sqlite/JSONL tables + manifest) | shares `export`'s exit law |
| `renown-algebra/1` | `algebra --ast` (the input document form) | an input shape, not itself a result; a malformed document surfaces inside `renown-algebra-result/1` |
| `renown-algebra-result/1` | `algebra` | 0 evaluated, even with zero matches · 1 never (findings do not exist at this layer) · 2 usage/parse/environment |
| `renown-lock/1` | `entities refresh` (the `.renown/lock.json` it writes) | 0 ok · 2 usage/environment |
| `renown-entities-list/1` | `entities list` | 0 ok · 2 usage/environment (an indexed corpus is required) |
| `renown-entities-scaffold/1` | `entities scaffold` | 0 ok, even when nothing was missing to scaffold · 2 usage/environment |
| `renown-entities-refresh/1` | `entities refresh` | 0 ok · 2 usage/environment |
| `renown-entities-report/1` | `entities report` | 0 ok · 2 usage/environment |
| `renown-entities-audit/1` | `entities audit` | 0 no error-grade finding and no frozen-handle violation · 1 otherwise, itemized · 2 usage/environment |
| `renown-judge/1` | `judge` | 0 accepted, or nothing emitted · 1 output rejected (itemized) · 2 operational (bad provider, bad fixture) |
| `renown-identity-query/1` | `query --expand-same-as` / `query --identity-class` | shares the base query's exit law, widened by the identity flags · 2 on bad flag usage |
| `renown-receipt/1` | written by the write-time surface (§8), read by `entities audit` | not itself a CLI result envelope |
| `renown-calibrate/1` | `calibrate` | 0 computed · 1 computed with warnings (below-floor bins, conflicted/non-binary propositions, doctrine-lint hits) · 2 RC-class |
| `renown-pool/1` | `pool` | 0 ok · 2 refusal (undeclared policy name, or a `none` reduction) |
| `renown-report/1` | `report review-queue` / `report unresolved-propositions` / `report calibration` | 0 ok · 1 report-specific warnings · 2 RC-class |
| `renown-embed/1` | the adapter manifest `similar` reads | not itself a CLI result; an invalid manifest surfaces as `RE001` |
| `renown-similar/1` | `similar` | 0 ok · 2 RE-class (no adapter, ambiguous default, bad `--filter`) |
| `renown-near-atoms/1` | `similar --near-atoms` | 0 no pairs found · 1 pairs reported (a lint) · 2 RE-class |
| `renown-mcp-check/1` | the MCP `check` tool result | success/failure rides the tool's own content payload, never a JSON-RPC-level error |
| `renown-mcp-compile/1` | the MCP `compile` tool result | shares `renown-mcp-check/1`'s law |
| `renown-mcp-serve/1` | the MCP serve gate's rejection | always `isError: true` — the rejection is the serving, not a failure to be retried blindly |
| `renown-mcp-definition/1` | the MCP `definition` tool result | `ok: true` on a resolvable handle, else the uniform MCP failure envelope |
| `renown-mcp-transcript/1` | the recorded MCP session fixtures | a fixture format replayed by conformance, not a live CLI result |
| `renown-e2e-expected/1` | the frozen e2e demo-corpus expectation | a committed conformance artifact, not a CLI result |
| `renown-audit-publication/1` | `renown/docs/identity-audit.json` (§11) | the published audit artifact; frozen at R4 close, byte-reproducible on regeneration |

## 13. Claims appendix

Every machine-checked claim this guide makes, in the order it appears above.

| ID | Section | Claim |
|---|---|---|
| C-CLI-2 | §2 | an unknown verb (or no verb, or `--help`) exits 2 and lists all seventeen verbs |
| C-CLI-1 | §2 | exit 0 means clean, exit 1 means findings were reported, exit 2 means usage/environment/IO stopped the operation |
| C-CORE-2 | §4 | a value outside a dimension's domain is rejected by RN006, never rescaled to fit |
| C-CORE-1 | §5 | a file with no Renown markup strips byte-identically to itself |
| C-CORE-3 | §5 | compiling an annotated code host produces a line map that is exactly the identity |
| C-ALG-1 | §6 | `all() \ x` is the only spelling of sequence-level absence; no bare set negation exists |
| C-ALG-2 | §6 | every algebra result reports its fragment classification (monotone or terminal) |
| C-ALG-3 | §6 | the algebra schema admits no similarity, embedding, or judge construct |
| C-ID-1 | §7 | a clarify chain is one identity class; a non-clarify edit starts a new one |
| C-ID-2 | §7 | a non-clarify edit without a drift annotation fails lint (missing-drift) |
| C-ID-3 | §7 | split/merge freezes a handle; new unpinned uses are quarantined |
| C-ID-4 | §7 | an audit with no receipts reports null, never a fabricated zero |
| C-ID-5 | §7 | informed means receipt-matched, and the audit names its join grain |
| C-JUDGE-1 | §7 | out-of-vocabulary judge output is rejected whole; the card is left untouched |
| C-JUDGE-2 | §7 | CI never invokes a live judge model; the interlock requires RENOWN_JUDGE=claude |
| C-LSP-1 | §8 | completion serves the active definition; acceptance writes a validated receipt |
| C-MCP-1 | §8 | serve-before-accept: the first use is rejected with the definition attached, the retry passes, and a proactive serve carries no document or span |
| C-CAL-1 | §9 | a wrong 0/1 prediction makes logLoss null and counted, never clamped |
| C-CAL-2 | §9 | pooling refuses undeclared policies rather than defaulting a reduction |
| C-EMB-1 | §10 | every similarity result is stamped with the adapter and model identity |
| C-EMB-2 | §10 | the near-atom report is a lint: any pair found exits 1 |
| C-AUD-1 | §11 | the published identity claim is exactly as far as receipts and corpus support, carried by one frozen, byte-reproducible artifact |
| C-CLI-3 | §12 | every envelope-bearing `--json` result carries a versioned schema string except the unversioned m1/m2 core shapes |
| C-CLI-4 | §12 | this table names every frozen envelope schema string once |
| M-1 | misconceptions.md | a meta-tag does not make the text sequence searchable by that name |
| M-2 | misconceptions.md | inheritance does not copy a meta-tree |
| M-3 | misconceptions.md | `buyers_regret` is not shorthand for `buyer(regret)` |
| M-4 | misconceptions.md | `vintage-1996` is not automatically equivalent to model year 1996 plus a vintage probability |
| M-5 | misconceptions.md | a probability interval is not a probability distribution |
| M-6 | misconceptions.md | two confidence values are not automatically averaged or added |
| M-7 | misconceptions.md | a scalar is not automatically a vector coefficient |
| M-8 | misconceptions.md | Renown never computes an embedding |
| M-9 | misconceptions.md | opaque byte invariance is not a universal same-program theorem |
