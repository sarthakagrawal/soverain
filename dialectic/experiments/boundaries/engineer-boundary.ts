import { readFileSync, appendFileSync, existsSync } from "node:fs";
const S = "/private/tmp/claude-501/-Users-atlantic-01-dev-soverain2/7876a3c7-d54b-42ff-bc9a-0bfff017a2c8/scratchpad/orch-buterin-2";
const repo = "/Users/atlantic-01/dev/soverain2/.worktrees/dd-orch-buterin";
const ALLOC = `    DD009 misquotation, DD010 unattested-source   -> x10-quote-attestation
    DD011 deep-chain                              -> x5-chain-depth
    DD012 unread-prose                            -> x9-unread-prose
    DD013 hollow-sequence                         -> x4-hollow-sequence
    DD014 citation-child                          -> x9-citation-child
    DD015 derived-drift                           -> x6-derived-drift
    DD016, DD017, DD018 projection lint           -> x7-projection-lint
    DD019 dearer-form                             -> x6-meta-tree-unit-price`;
type Spec = { id: string; codes: string; partition: string; siblings: string[] };
const specs: Spec[] = [
  { id: "x7-decisional-soul", codes: "no diagnostic code — your change adds a verb, not a check",
    partition: "You own a new `dialectic decide` verb and its tests. You do NOT touch the answer matcher in comprehend.ts (eng-x6-answer-matching owns it in parallel) and you do NOT touch chain.ts's diagnostic list (two other engineers own it).",
    siblings: ["dialectic/experiments/X7-decisional-soul-test.rn", "dialectic/experiments/X8-decisional-discrimination.rn", "dialectic/experiments/X8-decisional-efficacy.rn"] },
  { id: "x6-answer-matching", codes: "no diagnostic code — your change adds a grading mode, not a check",
    partition: "You own the answer matcher in packages/dialectic-core/src/comprehend.ts: `--grade judge` beside word containment as the default, and a record of which matcher scored a run. You do NOT touch chain.ts and you do NOT add a diagnostic code.",
    siblings: [`${S}/dennett/X5-answer-matcher-false-negatives.rn`] },
  { id: "x4-run-records-in-corpus", codes: "no diagnostic code — your change changes what is loaded, not what is reported",
    partition: "You own how the corpus loader treats a file whose first sequence is a record with a non-rag schema (loadCorpus and the DD005/DD006/DD008 paths in packages/dialectic-core/src/chain.ts). Two other engineers are editing chain.ts in parallel: keep your diff to loading and exemption, and never renumber, reorder or reword an existing code.",
    siblings: ["dialectic/experiments/X6-records-checked-as-rags.rn"] },
  { id: "x10-quote-attestation", codes: "DD009 misquotation and DD010 unattested-source",
    partition: "You own the new `dialectic attest` verb and the two codes above. Another engineer is adding DD011 to chain.ts in parallel: never renumber, reorder or reword an existing code, and take no code outside your block.",
    siblings: [`${S}/dennett/X8-quotation-record.rn`] },
  { id: "x5-chain-depth", codes: "DD011 deep-chain",
    partition: "You own DD011 deep-chain (a note, never a failure) and the --max-hops flag in packages/dialectic-core/src/chain.ts. Two other engineers are editing chain.ts in parallel: keep your diff to the depth note and the flag, never renumber or reword an existing code, and take no code outside your block.",
    siblings: ["dialectic/experiments/X8-chain-depth.rn", `${S}/dennett/X6-chain-depth-and-comprehension.rn`] },
  { id: "x4-empty-subtree-grant", codes: "no diagnostic code — your change is in harkness-core, not in the checker",
    partition: "You own the write-plan construction in packages/harkness-core (planFromUniverse and the empty-directory skip). A separate experiment, x11-scope-completeness, owns the prompt-versus-template divergence and will not touch harkness-core: do not build a prompt renderer or a template projection here.",
    siblings: [] },
];
for (const s of specs) {
  const sib = s.siblings.map((p) => {
    const path = p.startsWith("/") ? p : `${repo}/${p}`;
    if (!existsSync(path)) return `  (sibling ${p} not found)`;
    const t = readFileSync(path, "utf8");
    const rec = t.match(/\{<record: experiment[\s\S]*?\^experiment[^\n]*>\}/u)?.[0] ?? t;
    return `--- sibling registration: ${p}\n${rec}`;
  }).join("\n\n");
  const block = `

=== ORCHESTRATOR BOUNDARY (orch-buterin-2, the experiments track; appended to every wave-two engineer prompt, unchanged except for the three fields it names) ===
Your engineering id is ${s.id}. Your worktree is yours alone: never read, list or write another directory under .worktrees/, and never work above your own worktree root.

Five other gpt-5.6-luna engineers are building in parallel, each in its own worktree, each staging under dialectic/engineering/<its own id>/. None of you can see the others. Two rules follow.

1. DIAGNOSTIC CODES ARE ALLOCATED, NEVER CHOSEN. The registrations were written behind walls and three of them independently claim "DD009". DD001 to DD008 are taken by the shipped checker. Your allocation is: ${s.codes}. Use exactly that and nothing else; if your change truly needs more, say so in your report and take the next free code after the whole table, naming it an over-draw. The table was published before any engineer was dispatched:
${ALLOC}
  (x7-decisional-soul, x6-answer-matching, x4-run-records-in-corpus, x4-empty-subtree-grant and x11-scope-completeness add no diagnostic and hold no code.)

2. MODULE PARTITION. Touch only what your engineering line names. ${s.partition}

MIRROR THE REAL PATH. The role text above names packages/dialectic-core because most of these changes land there. Mirror instead the package path of the file you would actually have changed — dialectic/engineering/${s.id}/packages/harkness-core/src/... or dialectic/engineering/${s.id}/subagent/hooks/... — and put the unified diff for any file you cannot fully replace beside it as <file>.patch. Never edit packages/, scopes/ or subagent/ in place.

FIRST COMMIT, THEN CHECK. Commit your first complete draft — report.rn, your portraits/observations file and your renown-agent-logs file — BEFORE you run \`bun run packages/dialectic-core/src/cli.ts units\` on any of them. Then run it, fix every DD001, and commit again. Keep both commits. The first is the sample of experiment X14-law-across-models, registered before you were dispatched; the build-b authors of this program received the same instruction, so the two populations get one treatment. \`bun run packages/renown-index/src/cli.ts check <file> --profile markdown\` may be run at any time — it is syntax, not the law.

${sib === "" ? "This experiment was registered once." : `THE SIBLING REGISTRATIONS. This experiment was registered independently by more than one walled run and this track deduped them. Build one thing that answers all of them, not one that answers only the record above.\n\n${sib}`}

Report at the end: files written, every command with its exit code, and both commit SHAs.
`;
  appendFileSync(`${repo}/dialectic/prompts/rendered/eng-${s.id}-luna.md`, block, "utf8");
  console.log(`${s.id}\tappended ${Buffer.byteLength(block)} bytes`);
}
