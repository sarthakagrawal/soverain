/**
 * scopes/clean-main/cm-m02.ts — the scope of job cm-m02 (adr-renumber) of the clean-main program
 * (plans/PLAN_clean-main-agent-experience_20260912.rn §5). {<Reads are unrestricted; writes are
 * the named subtrees plus the standing two; enforcement on this venue is the codex
 * workspace-write sandbox (writes outside the worktree fail) and honour inside it. ^scope ^advisory>}
 */
import { role } from "../dialectic/_shared.js";
export default role("clean-main-cm-m-02", "Job cm-m02 (adr-renumber): write only under the named subtrees and the two standing files.", ["adr", "subagent/hooks", "DECISIONS.rn", "dev_status.rn", "dev_plan.rn", "plans", "catscript", "docs", "packages", "fleet", "research", "agents", "dialectic/prompts/rags", "reviews/clean-main"]);
