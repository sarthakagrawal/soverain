# Soverain × the 19 primitives — coverage analysis

> Written 2026-08-11 against repo HEAD (a73204e). Evidence: README.md, DEVELOPMENT_PLAN.md,
> dev_plan.md, architecture.md, specs/normative/products-1.0.md, TASK_STATUS.md,
> plans/wave-b-finish.md, packages/*.

## BLUF

Soverain is not a 19-primitive replacement — it is an industrialization of **10** of them
(STORE, VALIDATE, ROUTE, RENDER, REMEMBER, CONTAIN, REDACT, ATTEST, DELEGATE, ARBITRAGE),
taking them from script-enforced convention to type-enforced law. It **supports** 4 more
(CAPTURE, DECIDE, ESCALATE, AUDIT) by enforcing their outputs without performing them,
**hosts** 2 as workloads it disciplines but never executes (SCRAPE, JUDGE), and will
**never** enable 3 (SCHEDULE, HEAL, ADVERSARIALIZE) — each exclusion by design, not gap.
Today, with M1 gated and Wave B at 25/27 merged, 4 primitives are real at package level
(STORE, VALIDATE, RENDER, ATTEST), 6 are partial, and everything CONTAIN promises is
advisory-only until M12. Soverain also enables at least **four primitives the list of 19
doesn't contain** — COMPOSE, ANNOTATE, GRANT, and LOCK — and COMPOSE is the actual thesis
of the stack.

## Scope note: stack vs. factory

This repo contains two systems. The **stack** (packages/, products/, specs/normative/) is
what soverain *is*. The **factory** (subagent/ principality harness, conformance gates,
ADR + find-tradeoffs discipline, dogfood/, deploy/hetzner Sol loop) is your existing vault
primitives — DELEGATE, ATTEST, ADVERSARIALIZE, ESCALATE, SCHEDULE — applied to *build*
soverain. The factory's coverage doesn't count as stack coverage. The dogfood ratchet
D1–D5 is exactly the planned handover: each gate retires a factory convention in favor of
a stack guarantee (see §"What completion adds"). Where a D-gate never enters, the
corresponding primitive claim stays aspirational.

Current state (per TASK_STATUS.md 2026-07-28 + plans/wave-b-finish.md): M0 + M1 gated
green (421 tests, fixture #1 byte-identical round-trip); Wave B 25/27 tasks merged, 732
tests / 7 failing, two died-post-commit recoveries pending (`writ-core/src/git.ts` 8/25,
`harkness-run/src/spawn.ts` 12/44); m2–m4 demo gates not yet closed; no daemons, no
products, no Rust, enforcement everywhere `advisory`.

## The 19, classified

Legend — **Meant**: OWNS (the stack's reason to exist) / SUPPORTS (enforces its outputs,
doesn't perform it) / HOSTS (workload shape it disciplines) / NO (out of scope forever).
**Today**: what's merged on main as of HEAD.

| # | Primitive | Meant | Today | On completion |
|---|---|---|---|---|
| 1 | CAPTURE | SUPPORTS — writ auto-track: verbatim, zero-parse (git blobs), files-on-disk only | Partial: writ library + track rules merged, CLI-invoked; no save-watcher daemon | 24/7 daemons (`sudo soverain`); RSG feeds-as-desks (M16). Never covers comms capture (IMAP/iMessage stay vault-side) |
| 2 | STORE | OWNS | **Real**: soverain-sqlite; harkness append-only audit-store; renown SQLite index (derived, rebuildable); writ library monorepo (never-push default) | + spectacles.db (M5), frozen-manifest run DB (M6, M11), lock manifests (M8) |
| 3 | VALIDATE | OWNS — the stack's native tongue | **Real, most complete**: ArkType boundary validators; closed Rule DSL rejecting functions; validating decode fail-closed (decode→re-encode compare); `renown check` — compiles or fails loudly, no third outcome; RN/KR/IR codes; golden vectors | + typed tag declarations gating whole corpora (RN006/M2 registry), spectacle precedence laws (M5), lock verify (M8) |
| 4 | SCHEDULE | NO | none | none — cadence stays with launchd/Cowork. Soverain daemons are resident, not cadenced; Print runs are invoked, not scheduled. No cron-manifest analogue anywhere in the specs |
| 5 | SCRAPE | HOSTS | none | Sprint is the canonical scraper *shape* — the README's literal example is spine=`scrape/spine.ts` + tissue goal. Print logs the runs (M11); RSG (M16) is the feed app. The pulling itself remains user workload |
| 6 | JUDGE | HOSTS / disciplines | none | soverain-llm Judge seam (M6): every judgment frozen with `{adapter, modelId, promptHash, …}`; conformance invariant **judgment-is-never-authority**. Rags give scores a typed in-document home (`^confidence[0,1]` with declared domain). The anchored 0–4 scorecards themselves stay vault content |
| 7 | DECIDE | SUPPORTS — the enforcement half | none in stack (repo's DECISIONS/find-tradeoffs are factory) | Written hash-lock (M8/D3): committed decisions become physically binding — spec edits require unlock + ADR, even against dispatched agents. IR Definitions with revisions = content-addressed decision records. The deciding stays human |
| 8 | ROUTE | OWNS — inverted | Partial: desks as typed views + deterministic snapshots + codegen'd `writ/desks` merged | Declarative routing: queues compute themselves from predicates (RedTests = failing files; EditorQueue = docs whose own text grants `^rw(editor)`). Nothing deposits. Renown-driven desks + the hat trick via soverain-lifts (M6); Reknown region queues (M9) |
| 9 | ESCALATE | SUPPORTS — the refusal half | none | Deny+audit is the refusal boundary everywhere; Print's **proposal-only** invariant (M11) is PROPOSED_*.md as law — spine changes can only be proposal records. The human queue/review UX (apply-proposed, digests) stays vault-side |
| 10 | RENDER | OWNS | **Real**: strip byte-identical (M1's headline demo); desk codegen regeneration-idempotent; deterministic `explain`; `--json` on every verb | Written explorer + search (M8), Reknown localhost projections (M9), `query --inspect` meta-trees (M2 gate) |
| 11 | REMEMBER | OWNS — two packages exist for it | Partial: renown-index merged (3 query kinds, O(1) exact probe, R*-tree field mode, registry) | memore spectacles with lawful intersection-composition (M5); Mesmer distill + match (M10); D4: memory auto-matched into agent context per situation. The single biggest upgrade completion buys — REMEMBER goes from "index + grep" to typed, situation-matched, composition-lawful SOP injection |
| 12 | AUDIT | SUPPORTS — prevention over detection | none (harkness "audit" is receipts = ATTEST in your taxonomy) | Lock-verify drift check at pre-commit (M8), manifest-freeze invariant (M6), advisory/native parity suite (M12). Philosophy: make drift impossible rather than detect it; roaming drift-detection scripts stay vault-side |
| 13 | HEAL | NO | none | none — fail-closed philosophy: "unrepresentable policies rejected, never approximated"; deny, never repair. Nearest affordance: resumable sprint runs from the run log (M6), which is recovery, not self-repair |
| 14 | CONTAIN | OWNS — the center of gravity | Partial: scope algebra (.and/.or/.exclude), ground(), LocalBroker, Landlock-representable planner, audit binding merged; spawn.ts recovery pending; **advisory-only, honestly labeled** | M7 `hark run` (process + children under a grounded scope, HARK_SHADOW); **M12 makes it provable** (native Landlock, EPERM, one conformance suite passing identically in both modes); M13 sessions + mid-session revocation fence; D2 wraps your real dispatches |
| 15 | REDACT | OWNS — structural redaction | Partial: strip merged — one-way lossy compile, annotations removed, output guaranteed faithful | Reknown authorization-precedes-projection incl. candidates/previews/errors (M9); disjoint-region grants; RSG's verbatim/summarize/analyze per-source ladder = redaction levels as grants (M16). Identity redaction (pseudonym maps, cross-silo) stays vault-side |
| 16 | ATTEST | OWNS | **Real**: content-addressed Definitions (canonical JSON + SHA-256), golden vectors as the TS↔Rust cross-language anchor, audit records binding `{policyDigest, workspaceIdentity, groundingRevision, enforcement, …}`, byte-identical round-trips in CI | Frozen run manifests before execution (M6); judgment provenance (M6); provenance-as-law — `^author` meta-tags appended on modify (M5); Print run DB (M11/D5) |
| 17 | ADVERSARIALIZE | NO — it is the target, not the source | none | none in stack. Your adversary loop attacks soverain from outside (123 bugs in harkness v1 → frozen into these specs). M17 Press hosts persona *debates under harkness knowledge boundaries* — adversarial content with CONTAIN guarantees, the closest the stack gets |
| 18 | DELEGATE | OWNS — makes the constraint half enforceable | Partial: scopes, ground, spawnScoped (WIP) merged; no product surface | Scope = machine-checked constraint envelope; spectacle = the brief itself (guarantee enforced + guidance injected into the prompt); tissue = goals-never-answers (M6); Mesmer match assembles the brief per situation (M10/D4); `hark run … -- claude -p` (M7/D2) |
| 19 | ARBITRAGE | OWNS — the migration half | none | Sprint makes the determinism boundary a **datatype** (spine/tissue); Print's run DB is mined to improve the spine, proposal-only (M11/D5) — refactor-to-spine as a product loop instead of a skill. Judge adapter seam (`claude-cli\|lmstudio\|fake`) is the repricing seam. Leverage *scoring* stays vault-side |

## What completing the stack adds — the ratchet is a migration schedule

The dogfood gates map 1:1 onto primitive handovers; that is what they are for.

| Gate | After | Primitive handover |
|---|---|---|
| D1 | M2 | REMEMBER starts feeding DELEGATE — `renown query` context required in every TaskRequest; the stack begins reading its own program |
| D2 | M7 + 1wk clean shadow | CONTAIN wraps real delegated labor — every dispatch under `hark run` with a per-task scope, audit on every TaskReport |
| D3 | M8 | DECIDE gains enforcement — frozen specs hash-locked; edits need unlock + ADR, dispatched agents blocked at pre-commit |
| D4 | M10 | REMEMBER × DELEGATE — PMR output distilled to Mesmer spectacles, auto-matched and prepended to task context |
| D5 | M11 | ATTEST + ARBITRAGE on the factory itself — orchestrator commands registered as Print sprints; dev_status metrics from the run DB; spine improvements proposal-only |

Beyond the gates, completion buys three step-changes: **provability** (M12: CONTAIN stops
being advisory — the same conformance suite passes with the OS actually refusing),
**revocability** (M13: authority becomes a lifecycle with a mid-session fence), and
**composition across sorts** (M6 soverain-lifts: the only sanctioned cross-sort path,
named/directional/information-loss-explicit — the hat trick becomes real: a tag written in
a document defines a desk that narrows an agent's scope).

## Never enabled — all by design

- **SCHEDULE** — no cadence registry exists or is planned; daemons are resident, sprints
  are invoked. Your cron_manifest + Cowork scheduler remain the sole owners. Soverain
  gives scheduled jobs a place to be *attested* (Print), never a time to run.
- **HEAL** — antithetical to the fail-closed stance; the stack denies and audits, it never
  repairs. Drift-janitor keeps its job forever.
- **ADVERSARIALIZE** — the stack is the anvil, not the hammer. Breaker/critic/judge roles
  stay vault machinery; their findings arrive here as frozen specs and conformance suites.
- **SCRAPE / JUDGE (ownership)** — permanently hosted, never performed: soverain shapes
  the scraper (sprint) and disciplines the judge (provenance + never-authority), but pulls
  no feeds and scores no meaning itself.
- Permanently-partial halves: ESCALATE's human queue, DECIDE's deciding, AUDIT's roaming
  drift detection, CAPTURE of anything not a file on disk.

## Primitives soverain enables that the 19 don't contain

1. **COMPOSE** — lawful set-algebra over the *artifacts* of other primitives. Scopes,
   desks, tags, spectacles, and sprints are five brands over one kernel (WorkAtom);
   `.and/.or/.exclude` with decidable `subsetOf`/`sameExtension`; intersection composition
   with clause identity and precedence laws; typed lifting as the only cross-sort path.
   The vault composes by convention — scripts call scripts, files point at files; nothing
   in the 19 makes composition itself a first-class, law-governed operation. This is the
   stack's actual thesis ("sprints are spectacles, which are tags, which are desks, which
   are scopes"), and it is what makes the other 18 cheaper to wire together.
2. **ANNOTATE** — in-band typed semantics living *inside* the artifact: sequences + rags,
   upward inheritance on a containment order, O(1) exact query, declarations that gate at
   compile time. CAPTURE stores verbatim; REMEMBER indexes externally; ANNOTATE makes the
   document carry its own metadata — the ACL is a sentence in the document it protects.
   Obsoletes the frontmatter/sidecar-JSON habit across the vault.
3. **GRANT** — authority as an explicit, audited lifecycle rather than a static barrier:
   inert template → `ground()` (the *only* authority transition) → grounding revision →
   revocation fence (M13). The 19's CONTAIN covers the barrier; nothing covers the
   transition, and the transition is where soverain puts all the ceremony.
4. **LOCK** — cryptographic immutabilization of chosen artifacts on demand: Written lock
   manifests, frozen run manifests, hash-locked specs. Sits between DECIDE, CONTAIN, and
   ATTEST but reduces to none of them: it contains *artifacts against everyone, including
   you*, not labor.
5. *(candidate)* **INTERPOSE** — memore command shims: the same command the human or agent
   already uses, intercepted so policy and guidance ride it (`git rebase` refused, commit
   template injected, spectacle guidance surfaced at the moment of use). Mechanically
   distinct from CONTAIN's deny — it rewrites defaults rather than refusing actions.

## Caveats

- "Provable" CONTAIN is a Linux-only claim (M12+, Landlock). macOS stays advisory forever;
  the honest `enforcement` label is load-bearing and recorded as irreversible in
  DECISIONS.md.
- Everything from M5 outward is spec + plan, not code: memore, sprint, all five products,
  Rust, and all four apps. The intent evidence is strong (frozen normative specs, binding
  contracts through m4, milestone-mapped conformance), but 6 of the 10 OWNS rows earn
  their column only if Waves C/D and M12–M13 actually land.
- The 19's instance table already runs partly on harkness v1 and the adversary findings;
  soverain2 is the industrialization of things the vault prototyped. "Meant to enable"
  here mostly means "meant to make load-bearing what already works by convention."
