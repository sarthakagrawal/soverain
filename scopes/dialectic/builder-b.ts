/**
 * Build B — the problem-first builder (ADR-0050 §1). Given the same tools,
 * solves the problem as asked with no obligation to exercise them. Writes only
 * under `dialectic/build-b/`.
 */
import { role } from "./_shared.js";
export default role(
  "dialectic-build-b",
  "Problem-first build: create, write and delete under dialectic/build-b/ only.",
  ["dialectic/build-b"],
);
