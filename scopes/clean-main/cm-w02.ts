/**
 * scopes/clean-main/cm-w02.ts — the scope of job cm-w02 (workflow-fixes) of the clean-main program
 * (plans/PLAN_clean-main-agent-experience_20260912.rn §5). {<Reads are unrestricted; writes are
 * the named subtrees plus the standing two; enforcement on this venue is the codex
 * workspace-write sandbox (writes outside the worktree fail) and honour inside it. ^scope ^advisory>}
 */
import { role } from "../dialectic/_shared.js";
export default role("clean-main-cm-w-02", "Job cm-w02 (workflow-fixes): write only under the named subtrees and the two standing files.", ["fleet/src", "fleet/test", "scripts", "subagent/hooks", "package.json", "dev_plan.rn", "dev_plan.md"]);
