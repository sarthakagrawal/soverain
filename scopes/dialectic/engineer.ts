/**
 * The engineer — the codex (gpt-5.6-luna, max) build spawned when an
 * experiment falsifies its null (ADR-0050 §4; his obligation 3). Writes only
 * under `dialectic/engineering/` — a staged change the sol reviewer and then
 * the synthesizer carry to its home path.
 */
import { role } from "./_shared.js";
export default role(
  "dialectic-engineer",
  "Engineering: stage the native tool change under dialectic/engineering/ only.",
  ["dialectic/engineering"],
);
