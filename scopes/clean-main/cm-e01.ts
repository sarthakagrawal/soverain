/**
 * scopes/clean-main/cm-e01.ts — the scope of job cm-e01 (entry-map) of the clean-main program
 * (plans/PLAN_clean-main-agent-experience_20260912.rn §5). {<Reads are unrestricted; writes are
 * the named subtrees plus the standing two; enforcement on this venue is the codex
 * workspace-write sandbox (writes outside the worktree fail) and honour inside it. ^scope ^advisory>}
 */
import { role } from "../dialectic/_shared.js";
export default role("clean-main-cm-e-01", "Job cm-e01 (entry-map): write only under the named subtrees and the two standing files.", ["START.rn", "scripts", "approvals", "reviews/clean-main"]);
