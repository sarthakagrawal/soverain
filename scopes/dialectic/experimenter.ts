/**
 * The experimenter — registers experiments and computes receipts (ADR-0050
 * §2, §4). Writes under `dialectic/experiments/` and `dialectic/receipts/`.
 */
import { role } from "./_shared.js";
export default role(
  "dialectic-experimenter",
  "Experiments and receipts: write under dialectic/experiments/ and dialectic/receipts/ only.",
  // The experimenter also runs the falsification gate's engineers and reviewers: it stages their prompts under
  // dialectic/prompts/rendered, reads their reports under dialectic/engineering and dialectic/review, and keeps its
  // own run record under dialectic/orchestration (the buterin experimenter found the grounded plan short of the
  // role prompt on 2026-09-09 — X11-scope-completeness, arm H).
  ["dialectic/experiments", "dialectic/receipts", "dialectic/engineering", "dialectic/review", "dialectic/orchestration", "dialectic/prompts/rendered"],
);
