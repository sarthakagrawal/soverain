/**
 * The researcher — the first of the two scoped Opus 5 agents of the
 * research-then-build pipeline (research/stack-sprints/pipeline/README.rn).
 * Reads everything; writes ONE research record under
 * research/stack-sprints/research/ and its two standing files; runs only what
 * reads (bun test, a spine with its ledger off, renown check, hark ground,
 * read-only git). It never runs cycle.ts, chains.ts or ratchet.ts — those
 * write — and never edits product code, the harness, a spine, a tissue, the
 * registry or a ledger.
 *
 * {<A researcher that could also build would be designing what it will then be
 * judged on. The write set is the record and nothing else, so that the builder
 * receives a document and not a working tree. ^invariant ^why ^a-document-not-a-tree>}
 */
import { role } from "./_shared.js";
export default role(
  "stack-sprints-researcher",
  "Research: create and write under research/stack-sprints/research/ only — one record per question, frozen by the orchestrator's commit.",
  ["research/stack-sprints/research"],
);
