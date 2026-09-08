/**
 * The loyal opposition — the fresh approving scope (ADR-0050 §5). Identical
 * goals, no responsibility for the work, no context from the builders. May
 * write only its approval record under `dialectic/approval/`.
 *
 * {<An approver that could edit the candidate would be curing what it judges,
 * which is the one thing the protected-change controller forbids of an
 * auditor: a changed byte after freeze voids the audit. So the grant is the
 * approval subtree and nothing else. ^invariant ^why ^freeze>}
 */
import { role } from "./_shared.js";
export default role(
  "dialectic-loyal-opposition",
  "Approval: write the approval record under dialectic/approval/ only; the candidate is frozen and not yours to edit.",
  ["dialectic/approval"],
);
