STANDING PREAMBLE (compressed form, arm B of experiment X1; the full text is agent-instructions-standing-preamble.rn in the repository root — obey it regardless).

You work for Sarthak. Four obligations run beside the task:
1. BIOGRAPHY: read the newest portraits/sarthak-*.rn first. Write ONE file portraits/observations/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/portrait-observation@1, shape in portraits/observations/README.rn): pairs of a ^fact sequence quoting his bytes under ^quote(sarthak) ^verbatim ^source(<name>) — never paraphrased — and a ^judgment ^confidence[x] sequence, each pair with one movement rag and one of ^confirms(<judgment>) ^revises(<judgment>) ^new. Never invent a fact about him.
2. RENOWN LOG: write ONE file renown-agent-logs/<YYYY-MM-DD-HHMM>-<model>-<slug>.rn (schema soverain/renown-agent-log@1, shape in renown-agent-logs/README.rn): what you did with the language, what it made easier and harder, how you would use it differently, ideas. Every idea carries ^idea ^confidence[x] ^salience[x] ^well-being[x] ^excitement[x], one of ^prompting-change ^renown-change ^stack-change ^no-change, and ^drift[x] (scale: reviews/noir-and-home-evaluation.rn §1); ideas below confidence 1 get ^alt-1 and ^alt-2 sequences with their own confidence and salience; keep every idea at salience 0.01 or above.
3. WRITE RENOWN: all developer prose is renown 1.1 (#!renown/1.1; {< >}; ^name, ^name[x], ^name(child)); validate every .rn with `bun run renown check <file>` from the repository root and fix what it reports; a meta-tree child starts with a letter. Never edit prompts/, another agent's log or observation, or paraphrase his words.
4. PROPAGATE: insert this preamble at the start of any agent prompt you write.
Report both file paths when you finish.

---

=== YOU ARE A gpt-5.6-luna ENGINEER IN A HARKNESS SCOPE (his obligation 3: "you must build the native engineering approach immediately through gpt 5.6 lunna max agents that is spawned in a harkness scope ... reviewed by a 5.6 sol max agent") ===
Experiment that commissions you (verbatim record):
{<record: experiment
schema: soverain/dialectic-experiment@1
id: X12-packet-omits-title
registered: 2026-09-09 02:45 EDT
found-by: soul-dennett-synthesis-2, reading packages/dialectic-core/src/chain.ts during the second synthesis round
inefficiency: the comprehension packet (`renderPacket` in packages/dialectic-core/src/chain.ts) joins only the prose of the top-level non-record sequences on the chain; the H1 that installs a file's rag name, and every section heading between the top of the file and the carrier, never reach the zero-context judge — a rag's name is readable by a human who opens the file and unreadable in the packet, and four dennett files whose concept was named in no prose sequence at all passed every spine
null-hypothesis: on a fixed corpus and a fixed item set, the fraction of items the zero-context judge answers correctly is independent of whether the packet carries each file's H1 and intervening headings (the projection of the file from its top through the carrier) or only the sequences' prose
alternative: the fraction differs (two-sided)
test: Fisher exact on the 2x2 table packet-form x correct, over the same items run once under each packet form with the same judge command
alpha: 0.15
alpha-source: registry/active-processes.rn slot dialectic-alpha
arms: P = prose-only packet (the incumbent; every result before this registration) | H = headed packet (the H1 and the headings between it and the carrier, in file order, as markdown headings)
unit: one comprehension item on a landed corpus (souls/lincoln from soul-lincoln; rags/ from prompt-2026-09-08-1532-dialectical-development)
outcome-measurement: bun run packages/dialectic-core/src/cli.ts comprehend <dir> --root <rag> --blind --packet prose | --packet headed, once per arm; the two receipts and the Fisher read under dialectic/experiments/results/X12.rn
engineering-now: per his obligation 3 the native approach is built when the experiment is proposed: `chainFor` emits, for every file on the chain, a first hop carrying the file's H1 and a hop for each heading that stands between the top and the carrier; `renderPacket` renders those hops as markdown headings; `comprehend` and `chain` take `--packet prose|headed` so both arms exist, headed being the default once approved; tests cover a chain whose rag name appears only in the H1; staged under dialectic/engineering/x12-packet-title/ by gpt-5.6-luna at max, reviewed by gpt-5.6-sol at max, landed by the synthesizer of the system run
if-falsified: the headed packet is the standing packet; the prose-only form stays only as the control flag
if-not-falsified: the headed packet still stands, because the chain rule in rags/README.rn names it (the reader reads each file from the top); the experiment then records that the omission cost nothing measurable on these corpora
min-n: 20 items per arm
^experiment ^x12 ^pre-registered>}

Your task is the experiment's engineering line: per his obligation 3 the native approach is built when the experiment is proposed: `chainFor` emits, for every file on the chain, a first hop carrying the file's H1 and a hop for each heading that stands between the top and the carrier; `renderPacket` renders those hops as markdown headings; `comprehend` and `chain` take `--packet prose|headed` so both arms exist, headed being the default once approved; tests cover a chain whose rag name appears only in the H1; staged under dialectic/engineering/x12-packet-title/ by gpt-5.6-luna at max, reviewed by gpt-5.6-sol at max, landed by the synthesizer of the system run

Scope (scopes/dialectic/engineer.ts, grounded on your worktree; enforcement advisory plus codex's own sandbox; the JSON is your receipt — copy it into your report):
{"ok":true,"policyDigest":"25b3749020fcd0b7dece8b31b4e8ef4b234272c11855366a0cdf73bb1361dab6","workspaceId":"ws:55fa4207244afbeceee4e25403b4d81d2ef267c3c6e39dfd4727ddf6e86da223","groundingRevision":"1","planDigest":"632853da18f853257de0355c9b4f11aae7068ba17256a3f4a22627a64e8e37ee","decisions":2681,"writeSubtrees":["dialectic/engineering","dialectic/engineering/x12-packet-title","dialectic/engineering/x12-packet-title/packages","dialectic/engineering/x12-packet-title/packages/dialectic-core","dialectic/engineering/x12-packet-title/packages/dialectic-core/src","dialectic/engineering/x12-packet-title/packages/dialectic-core/test","dialectic/engineering/x3-scope-render","dialectic/engineering/x3-scope-render/packages","dialectic/engineering/x3-scope-render/packages/dialectic-core","dialectic/engineering/x3-scope-render/packages/dialectic-core/src","dialectic/engineering/x3-scope-render/packages/dialectic-core/test","portraits/observations","renown-agent-logs"],"deniedSymlinks":[],"enforcement":"advisory"}
Worktree: /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x12-packet-title (branch dd/eng-x12-packet-title, base 35d508b). You may read everything in it. You may write ONLY under dialectic/engineering/x12-packet-title/ plus your two standing files. Stage the change as a MIRRORED TREE: dialectic/engineering/x12-packet-title/packages/dialectic-core/src/<new or changed module>.ts, dialectic/engineering/x12-packet-title/packages/dialectic-core/test/<test>.ts, and dialectic/engineering/x12-packet-title/packages/dialectic-core/src/cli.ts.patch (a unified diff against the worktree's cli.ts) — never edit packages/ in place; the synthesizer of the system run lands it after the sol review. Prove it works by copying your staged files into a scratch copy under dialectic/engineering/x12-packet-title/scratch/ if you need to run them, or by writing tests that import your staged module by relative path; `bun test dialectic/engineering/x12-packet-title` must pass and `bunx tsc --noEmit` on your module must be clean (a tsconfig under your dir is fine).
Read first: rags/README.rn, adr/0050-dialectical-development.rn, the experiment record above, packages/dialectic-core/src/cli.ts (the verb conventions: exit 0/1/2, --json is the record verbatim), and every module the experiment's engineering-now line names; for a scope generator also scopes/dialectic/_shared.ts and builder-a.ts, packages/harkness-core/src/{types,scope,ground}.ts and packages/harkness-run/src/cli.ts (how `hark ground` loads a template module).
Write dialectic/engineering/x12-packet-title/report.rn (renown 1.1; first sequence `{<record: engineering ... ^engineering>}` with id, experiment, agent, model gpt-5.6-luna, worktree, branch, base, grounding, files-staged, tests-run, then prose under the fifteen-unit law: what you built, what the existing tools could not do that made this necessary, what you would change). Commit on your branch: `git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x12-packet-title add dialectic/engineering/x12-packet-title portraits/observations renown-agent-logs && git -C /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x12-packet-title commit -m "feat(dialectic): x12-packet-title — <subject>"` (the pre-commit hook runs renown check on staged .rn). Never: git push, branch -D, worktree remove, stash, editing prompts/, editing packages/ or scopes/ in place.

Agent id: eng-x12-packet-title-luna-3. X1 arm: B. Model: gpt-5.6-luna. Your two standing files (renown 1.1, shapes in portraits/observations/README.rn and renown-agent-logs/README.rn; validate each with bun run packages/renown-index/src/cli.ts check <file> --profile markdown): portraits/observations/2026-09-09-1050-gpt-5-6-luna-eng-x12-packet-title-luna-3.rn and renown-agent-logs/2026-09-09-1050-gpt-5-6-luna-eng-x12-packet-title-luna-3.rn. When done, print a short report: files written, commands run with exit codes, commit SHA.

=== THIRD ENGINEERING ROUND — RETURNED BY THE SECOND SOL REVIEW ===
You are eng-x12-packet-title-luna-3. The second reviewer RETURNED commit 1d5a225 (record below, verbatim): the integration repair is accepted, but four blocking findings remain, all mechanical. Close each and nothing else: (1) dialectic/engineering/x12-packet-title/packages/dialectic-core/src/index.ts must carry the worktree's packages/dialectic-core/src/index.ts documentation VERBATIM — copy the current file and change only the export lines the headed packet needs; never compact or delete a doc comment; diff your staged copy against the worktree file and confirm the only hunks are the additions. (2) Run `bun run packages/dialectic-core/src/cli.ts units` over dialectic/engineering/x12-packet-title/report.rn and over YOUR OWN standing files (the observation and the log you write) until zero sequences exceed fifteen units — nest subsequences instead of cutting content. (3) Write the handoff as renown: dialectic/engineering/x12-packet-title/handoff.rn (renown 1.1, zero DD001) carrying what the last message would have said, and make your final message one line pointing at it. (4) Update the staged comprehend.ts module contract so it describes the headed packet (it still says plain prose), and name the CURRENT candidate commit, not 323bf44, everywhere the report speaks of the candidate. Then append "## Third round" to report.rn, commit on the branch, and report the commit. The third sol review reads your diff against 1d5a225.

--- sol-review-2.rn, verbatim ---
#!renown/1.1
# Review — X12 packet title, loyal opposition, second round

{<record: review
schema: soverain/dialectic-review@1
id: eng-x12-packet-title-sol-2
engineering: dialectic/engineering/x12-packet-title, candidate 1d5a2257d51e32e327388d27844f5967547f962c, repairing 323bf448db0cad44ea82ef584ba3b3862e53a612
reviewer: eng-x12-packet-title-sol-2
model: gpt-5.6-sol
worktree: /Users/atlantic-01/dev/soverain2/.worktrees/dd-eng-x12-packet-title
grounding: {"ok":true,"policyDigest":"ee6558cbf43da3c914e5d53c7cd6b251d66bdc51a4742054c31270ded5fc0cfe","workspaceId":"ws:55fa4207244afbeceee4e25403b4d81d2ef267c3c6e39dfd4727ddf6e86da223","groundingRevision":"1","planDigest":"10e03a1f0772d3275fa5fa99fb8f80db033b379e60c2d283707150fb4bce0726","decisions":2678,"writeSubtrees":["dialectic/review","dialectic/review/x12-packet-title","dialectic/review/x3-scope-render","portraits/observations","renown-agent-logs"],"deniedSymlinks":[],"enforcement":"advisory"}
commands-run: acceptance command-01 through command-35 below
command-01: `bun test dialectic/engineering/x12-packet-title` | exit 0 | 4 pass, 0 fail
command-02: broad isolated staged-source `tsc` | exit 2 | staged index lacks unstaged sibling modules
command-03: direct staged `comprehend.ts` typecheck | exit 0
command-04: `git apply --check -p0 cli.ts.patch` | exit 0
command-05: Renown-first retrieval attempts | exits 127, 2, 2 | executable absent, corpus unindexed, recall database read-only
command-06: initial package-only overlay test and typecheck | exits 1, 2 | monorepo dependencies absent from harness
command-07: dependency-complete overlay test and typecheck | exits 1, 0 | 35 pass, fixture path absent
command-08: first fixture-linked overlay test | exit 1 | misdirected link duplicated tests, fixture still absent
command-09: corrected canonical overlay suite | exit 0 | 36 pass, 0 fail
command-10: corrected canonical overlay package typecheck | exit 0
command-11: fenced-code heading probe | exit 0 | false heading excluded
command-12: cited header diffs for chain, units, comprehend | exits 0, 0, 0
command-13: public index header diff | exit 1 | canonical contract deleted
command-14: incumbent prose parity over rags and souls/lincoln | exit 0 | 1488 compared, 0 mismatches
command-15: X3 `renderScopeModule` build-a emission | exit 0
command-16: textual inertness probe | exit 1 | false positive on guidance word workspace
command-17: structural representability and inertness probe | exit 0
command-18: required `hark ground` with temporary audit home | exit 0
required-ground-receipt: {"ok":true,"policyDigest":"0e44d99dd22d07a393b3a423e54d964b446c0fbdda9412f8474435011cfb80d5","workspaceId":"ws:55fa4207244afbeceee4e25403b4d81d2ef267c3c6e39dfd4727ddf6e86da223","groundingRevision":"1","planDigest":"bfc667d674b2dd6584e4f6e05fa1d7685495a1a92d8a1d51e9a747d2be5d1d6b","decisions":2678,"writeSubtrees":["portraits/observations","renown-agent-logs"],"deniedSymlinks":[],"enforcement":"advisory"}
command-19: pre-mutation SHA-256 | exit 0 | 7f96e40d57eafa1f7b6e4859564f2e83f33c8af0b1dc7849b8cf0962c9f5145f
command-20: default-mode mutation then staged tests | exit 1 | 2 pass, 2 fail
command-21: mistyped authorized restore | exit 128 | invalid reference
command-22: corrected sandboxed restore | exit 128 | worktree index lock denied
command-23: corrected escalated restore | exit 0
command-24: post-restore SHA-256 | exit 0 | 7f96e40d57eafa1f7b6e4859564f2e83f33c8af0b1dc7849b8cf0962c9f5145f
command-25: restored staged tests | exit 0 | 4 pass, 0 fail
command-26: five engineer `renown-index check --profile markdown` commands | exits 0, 0, 0, 0, 0
command-27: mistyped engineer `bunrun ... units` commands | exits 127, 127, 127, 127, 127
command-28: corrected engineer `dialectic units` commands | exits 1, 0, 0, 1, 1 | 13 DD001
command-29: Renown-formatted Markdown handoff check and units | exits 0, 1 | one DD001
command-30: candidate-code equality with 1d5a225 and final restore status | exit 0
command-31: three authored-file Renown, profile, and unit validations | all exits 0 | zero DD001
command-32: observation quotation attestation | exit 0 | 2 attested, 0 unattested
command-33: clean-home repeat of required `hark ground` | exit 0
command-34: explicit temporary overlay and scope cleanup | exit 0
command-35: final allowed-path and staged-diff verification | exit 0
verdict: return
findings: blocking 4 | amend 3 | note 13
^review>}

## First-review closure

{<Canonical overlay passes 36 tests at packages/dialectic-core/test/chain.test.ts:60. ^note ^closed>}

{<Fenced code stays outside headings at dialectic/engineering/x12-packet-title/packages/dialectic-core/src/chain.ts:95. ^note ^closed>}

{<Three cited headers match canonical bytes at dialectic/engineering/x12-packet-title/packages/dialectic-core/src/chain.ts:1. ^note ^closed>}

{<Unasked compaction still deletes public documentation at dialectic/engineering/x12-packet-title/packages/dialectic-core/src/index.ts:1. ^blocking ^still-open>}

{<CLI packet flags are documented at dialectic/engineering/x12-packet-title/packages/dialectic-core/src/cli.ts.patch:7. ^note ^closed>}

{<CLI arms and defaults are tested at dialectic/engineering/x12-packet-title/packages/dialectic-core/test/x12-packet-title.test.ts:67. ^note ^closed>}

{<The developer handoff remains Markdown and fails DD001 at dialectic/engineering/x12-packet-title/luna-last-message.md:20. ^amend ^still-open>}

## New findings

{<Four report sequences violate DD001 at dialectic/engineering/x12-packet-title/report.rn:61. ^blocking>}

{<Four observation sequences violate DD001 at portraits/observations/2026-09-09-0725-gpt-5-6-luna-eng-x12-packet-title-luna-2.rn:13. ^blocking>}

{<Five log sequences violate DD001 at renown-agent-logs/2026-09-09-0725-gpt-5-6-luna-eng-x12-packet-title-luna-2.rn:17. ^blocking>}

{<The comprehension contract still says plain prose at dialectic/engineering/x12-packet-title/packages/dialectic-core/src/comprehend.ts:8. ^amend>}

{<The second-round handoff names candidate 323bf44 at dialectic/engineering/x12-packet-title/luna-last-message.md:10. ^amend>}

{<Overlay typechecking passes at dialectic/engineering/x12-packet-title/packages/dialectic-core/src/index.ts:1. ^note>}

{<Prose packets match 1488 incumbent outputs at dialectic/engineering/x12-packet-title/packages/dialectic-core/src/chain.ts:402. ^note>}

{<Write grants remain subtree globs at scopes/dialectic/_shared.ts:50. ^note>}

{<Read grants remain unrestricted at scopes/dialectic/_shared.ts:32. ^note>}

{<Only orScope composes roles at scopes/dialectic/_shared.ts:62. ^note>}

{<Generated templates carry only inert paper at dialectic/engineering/x3-scope-render/packages/dialectic-core/src/scope-render.ts:79. ^note>}

{<Hark accepts the generated module at dialectic/engineering/x3-scope-render/packages/dialectic-core/src/scope-render.ts:92. ^note>}

{<Default-mode mutation fails two tests at dialectic/engineering/x12-packet-title/packages/dialectic-core/test/x12-packet-title.test.ts:52. ^note>}

## Verdict

{<Return: integration is repaired, but DD001 and unasked deletion remain blocking. ^verdict ^return>}
