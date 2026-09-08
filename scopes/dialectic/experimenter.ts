/**
 * The experimenter — registers experiments and computes receipts (ADR-0050
 * §2, §4). Writes under `dialectic/experiments/` and `dialectic/receipts/`.
 */
import { role } from "./_shared.js";
export default role(
  "dialectic-experimenter",
  "Experiments and receipts: write under dialectic/experiments/ and dialectic/receipts/ only.",
  ["dialectic/experiments", "dialectic/receipts"],
);
