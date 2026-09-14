/**
 * The orchestrator — one of the five souled Opus 5 agents (his directive of
 * 2026-09-08 15:32). Plans, dispatches narrower scopes, folds results. Writes
 * under `dialectic/orchestration/` (its run records), `dialectic/experiments/`
 * (X1 ledger draws only), `plans/` (its track notes), and the two standing
 * directories; it never lands a rag or a soul itself — that is the
 * synthesizer's grant after the loyal opposition approves — and it never
 * writes a build, synthesis or approval directory: the lincoln synthesizer's
 * X5 found the earlier `dialectic/**` grant covered all three, which ADR-0050
 * §5 forbids.
 *
 * {<A delegation narrows: every template an orchestrator hands a subagent is
 * one of the siblings in this directory, each of which grants strictly less
 * than this one. A caller that grants more than it holds has invented
 * authority (agent-instructions-scopes.rn). ^invariant ^narrow-never-widen>}
 */
import { role } from "./_shared.js";
export default role(
  "dialectic-orchestrator",
  "Orchestrate: write run records under dialectic/orchestration/, ledger draws under dialectic/experiments/, and track notes under plans/; never write a build, synthesis or approval directory, and never land rags or souls directly.",
  // dialectic/prompts/rendered: the exact bytes of every prompt an orchestrator sends are committed there (the
  // gandhi orchestrator declared this write as an excursion on 2026-09-09 — two authorities for one grant).
  // dialectic/receipts: the separation receipt is the orchestrator's own product (role-orchestrator.md step 6 names dialectic/receipts/<run>/separation.rn); the lincoln orchestrator declared this write as an excursion on 2026-09-10 — two authorities for one grant, again.
  ["dialectic/orchestration", "dialectic/experiments", "dialectic/prompts/rendered", "dialectic/receipts", "plans"],
);
