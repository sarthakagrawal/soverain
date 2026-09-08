/**
 * The reviewer — the codex (gpt-5.6-sol, max) orchestrating review of an
 * engineer's staged change, and the same-scope tool review the directive
 * requires of every redesign. Writes only under `dialectic/review/`.
 */
import { role } from "./_shared.js";
export default role(
  "dialectic-reviewer",
  "Review: write review records under dialectic/review/ only.",
  ["dialectic/review"],
);
