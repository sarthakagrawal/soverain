# Soverain Design Review

Status: living review ledger · Created 2026-08-12 · Companion to [README.md](README.md)

The README is the spec; this file is its review ledger. It records what the 2026-08-12
design review found, which rulings were made and applied in place, and which design
questions remain open and need an explicit ruling before test suites encode an answer
by accident.

## 1. Rulings applied to the README (2026-08-12)

- **Writ coexists with git.** The library is writ's own monorepo with its `.git` under
  `~/.soverain`; user repositories are never touched; `writ init <desk>` (with
  confirmation) promotes a desk to a standalone repo, seeding it with history replayed
  from the library. The old never-push-vs-push-walkthrough contradiction is gone.
- **Maximal permissiveness.** Every dimension a definition does not name is maximally
  permissive, across all Soverain types. Permissiveness is a property of templates,
  never authority: nothing is enforceable until `ground()`, and grounded scopes decide
  nothing beyond their workspace.
- **Composition algebra.** `.or()` widens grants (`rw = tag(read.or(write))`);
  `.and()` conjoins constraints dimension-wise. The deploy-checklist example was
  rebuilt with operations-only roles (Editor / Deployer / Reviewer) so each
  `allows()` outcome is attributable to exactly one rule; permission-tagged documents
  are closed to roles their tags do not name.
- **Process = five coordinates.** The Quickstart defines the canonical `process` type
  (valid syntax), the constraint reading as the default (coordinate-wise
  intersection), and the runnable reading as the `enact()` projection, which fills
  unnamed coordinates with the value's own derived defaults. The enacted rag may
  write exactly its own tag and meta-tags — never sequence text.
- **One supertype: process, not scope.** The "sprints are spectacles are tags are
  desks are scopes" chain is replaced: all five are processes, one type seen from
  five coordinates. `tdd.extends(scope)` is now shown as `false`;
  `tdd.extends(process)` is `true`. Standing law: **the broker enforces any
  process's scope projection** — the coordinates that name operations and resources.
- **Spine = pinned evaluator.** A content-addressed deterministic artifact — a sealed
  script or a model frozen with its decoding parameters. Position rule: composed as a
  constraint (a spectacle's guarantee) a pinned artifact may only deny; enacted as a
  spine, it acts. Tissue is interpreted by the **ambient judge** (`sva-judge` sugar,
  soverain default); a sprint whose work is judgement has the judge as its spine.
- **Policy root is never groundable.** `ground()` refuses workspaces overlapping
  `~/.soverain` or the sva folder; the Harkness quickstart example moved from
  `~/sva` to `~/dev/new_search_engine` (`SvaBuilder` → `EngineBuilder`).
- **The audit loop (new subsection in Writ).** Every `allows()` decision — allow or
  deny — is a writ record on the writing it concerned (workspace-level for
  `process.spawn`), carrying the asking scope, the action, the deciding branch, and
  the policy pin. Decisions are desk-filterable metadata (`decisions:` field);
  `desk(sprint)` and memore's `^author` provenance read off the same record.
- **Vocabulary and casing.** The soft half is `guidance` everywhere. Casing standard:
  everything the libraries ship — and ambient sva defaults, including command-bound
  names like `git` — is lowercase; user-named types may take the upper case
  (`Builder`, `Editor`, `RedTests`). `ScopeType` → `scope` (the constructor is the
  canonical type); `GroundedScope` prose-ified. TS type-level declarations
  (`Sequence`, `RagId`) stay PascalCase as language idiom.
- **Sealed guarantees.** The `[link to script]` placeholder became a path-string
  guarantee pinned by content hash, deny-only, per the sealed-script design (see §4).
- **Smaller repairs.** Install: `npm install -g`, per-primitive daemon subsets
  (`sudo soverain harkness writ`), init target-directory semantics, TS-config-plus-CLI
  claim, containment note grammar. Renown rebilled "context & annotation". Document
  exec defined: exec on a writing grants exactly its fenced code blocks.
  `merge()` defined at use site. RedTests redefinition noted as the `writ/desks`
  export. ArkType compile-time vs daemon run-time attribution. Git-shim overclaim
  softened (conflicts still surface; strategy questions do not). `svaProcess` method
  is now `redGreen`, matching its TDD theme. Micro-bugs: date flag `-01022003`,
  underscore filenames, `^posh ^comedy`, `^confidence0.95` bare scalar, footnote
  modifiers = scalar/interval/finite set, LLMs, arrows/dashes, assorted typos.

## 2. Open design questions — need a ruling

**Q1. Permission tags vs upward inheritance (highest priority).** Tags flow upward,
so `^rw(editor)` on one paragraph propagates to the document root; combined with the
closure rule, one stray permission tag locks the whole file to one role. Also
unspecified whether meta-tags travel with inherited tags — for `^rw(editor)` the
meta-tag *is* the meaning. *Recommendation:* scope-valued tags are interior-scoped —
they govern their span and its descendants, nearest-enclosing grant wins, upward
inheritance explicitly cancelled for them.

**Q2. Union discipline.** Under maximal permissiveness, `.or()` across mismatched
coordinates explodes (`Builder.or(tdd)` ≈ everything-but-rebase); union of
never-spectacles keeps only shared bans; union of spectacle-carrying desks leaves the
winning spectacle undefined. *Recommendation:* aligned-union rule — `.or()` errors or
lints unless operands constrain the same coordinate set; spectacles refuse `.or()`
without explicit opt-in.

**Q3. Revocation latency.** Grants and revocations both wait for the next
`ground()`; deleting a tag revokes nothing until someone re-grounds.
*Recommendation:* grant lazily, revoke eagerly — writ's watcher / the audit loop
triggers re-grounding of affected scopes on library change; or epochs/TTLs on
grounded scopes.

**Q4. Sequence-granular desks.** Desks select files, but `tag(poetry)` claims a span
and `enact()` speaks of "the desk of sequences." *Recommendation:* a writing's root
sequence is the file; desks select at either granularity.

**Q5. Writ's two commit models.** The library auto-tracks (cadence, authorship,
message format all unspecified) while `Accountable` requires deliberate annotated
commits; `writ init` replay inherits the answer. *Recommendation:* ambient
auto-commits by default; desks with `commit:` requirements switch their paths to
deliberate-commit mode — the refuse/prompt behavior on unannotated change needs the
ruling.

**Q6. Agent identity / ground() authentication.** Nothing defines how the broker
binds a running process to a grounded scope. *Recommendation:* broker-mediated spawn
with sandbox-and-identity inheritance across `exec` (the typed-shell front door);
write it into Harkness.

**Q7. Execution API.** `enact()` yields a runnable process; nothing shows running
one. *Recommendation:* `ground(enact(x), workspace(...)).run()` plus a
`soverain run` CLI; one Quickstart block.

**Q8. Resource patterns: regex vs globs.** Full regex algebra
(intersection/complement/canonicalization) makes "canonical policy data"
research-grade. *Recommendation:* globs + literal sets in v1; document the
restriction.

**Q9. `matches()` → `explain()`.** Boolean `matches()` is nearly always true on
sparse templates (`tdd.matches(anything-not-rebase)`). *Recommendation:* structured
explain — which coordinates constrained, which branch decided; doubles as the policy
debugger.

**Q10. Unprivileged-first enforcement + platform honesty.** `sudo soverain` as entry
price vs Landlock/seccomp per spawn (no root, Linux ≥ 5.13); Harkness never states
macOS/Windows behavior. *Recommendation:* unprivileged tier by default, sudo as
escalation; add an enforced-vs-advisory platform table.

**Q11. Promised but unshown surfaces.** The composed application (Overview) has no
section; renown's collaboration story is one Postgres table row. *Recommendation:*
build the sections or trim the promises.

## 3. Standing laws (tests should encode these)

1. Unnamed dimensions are maximally permissive; authority exists only via `ground()`
   and ends at the workspace boundary.
2. Failed or unknown decisions are denied; the policy root is never groundable.
3. Sealed artifacts are pinned by content hash; in constraint position they may only
   deny; enacted, they act.
4. Permission-tagged documents are closed to roles their tags do not name
   (interacts with Q1 — flow direction still open).
5. Grants snapshot at grounding; existing grounded scopes are immutable
   (revocation cadence is Q3).
6. Every broker decision is a writ record (the audit loop); decisions are
   desk-filterable metadata.
7. Tissue is interpreted by the ambient judge (`sva-judge`, soverain default).
8. The soft half is named `guidance`; casing: shipped/ambient lowercase, user-named
   may be uppercase.
9. Constraint reading composes by intersection; `enact()` is the runnable
   projection and its derived defaults only ever narrow.

## 4. Direction notes (discussed, not yet in the README)

- **Sealed-script tooling.** Guarantees/spines as separate `.ts` files, pinned by
  hash, validated by a determinism lint (no `Date.now`, `Math.random`, network, or
  undeclared fs), executed in a sandboxed deterministic runtime; a VS Code extension
  provides peek/CodeLens into the script, pin status, drift badges, and det-lint
  diagnostics. Deny-only composition keeps the static algebra sound.
- **The typed shell.** The harkness broker's front door as a typed shell (TS surface
  over a Rust core, Nushell-adjacent): command lines are proposed-action values
  type-checked before exec, completions are type-directed, spectacle shims resolve
  in-shell; the guarantee rides each spawn via Landlock + seccomp inheritance, which
  also softens the sudo/daemon requirement (see Q10).

## 5. Build estimate (excluding renown, from the 2026-08-12 review)

Roughly 30–60 person-months (~2.5–5 engineer-years) for a production-credible
Linux-first v1: 12–20 months for 3–4 senior engineers; a demo-grade cut in 6–10
person-months; the agent-fleet modality ≈ 3–6 months of sustained operation with
human review bandwidth governing. Dominant risks: the harkness broker and visibility
model, the scope algebra over regexes (Q8), sprint-loop safety, and — before any of
it — the open rulings in §2, since red suites written against ambiguity encode the
ambiguity.
