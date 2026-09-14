/**
 * scopes/clean-main/cm-x01b.ts — the scope of job cm-x01b (maturity-staleness) of the clean-main program
 * (plans/PLAN_clean-main-agent-experience_20260912.rn §5). {<Reads are unrestricted; writes are
 * the named subtrees plus the standing two; enforcement on this venue is the codex
 * workspace-write sandbox (writes outside the worktree fail) and honour inside it. ^scope ^advisory>}
 */
import { role } from "../dialectic/_shared.js";
export default role("clean-main-cm-x-01-b", "Job cm-x01b (maturity-staleness): write only under the named subtrees and the two standing files.", ["fleet/src", "fleet/test", "fleet/schemas", "maturity.json", "adr", "approvals"]);
