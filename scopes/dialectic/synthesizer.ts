/**
 * The synthesizer — the third scope (ADR-0050 §1). Reads both builds and
 * neither builder's reasoning, writes the synthesis under
 * `dialectic/synthesis/`, and lands the synthesized artifact at its home path
 * (`rags/`, `souls/`, `packages/dialectic-core/`) — the only role that may.
 *
 * {<Landing at the home path is the synthesizer's grant and not the builders':
 * a builder that could write `rags/` could pre-empt the synthesis by landing
 * its own draft, and the run's order (§1) would be unenforced. ^invariant ^why>}
 */
import { role } from "./_shared.js";
export default role(
  "dialectic-synthesizer",
  "Synthesis: write under dialectic/synthesis/ and dialectic/experiments/ (the proposals with their experiments), and land the synthesized artifact under rags/, souls/, or packages/dialectic-core/.",
  ["dialectic/synthesis", "dialectic/experiments", "rags", "souls", "packages/dialectic-core"],
);
