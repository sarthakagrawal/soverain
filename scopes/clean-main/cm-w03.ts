/**
 * scopes/clean-main/cm-w03.ts — the scope of job cm-w03 (workflow-fixes-batch-two) of the clean-main program
 * (plans/PLAN_clean-main-agent-experience_20260912.rn §5). {<Reads are unrestricted; writes are
 * the named subtrees plus the standing two; enforcement on this venue is the codex
 * workspace-write sandbox (writes outside the worktree fail) and honour inside it. ^scope ^advisory>}
 */
import { role } from "../dialectic/_shared.js";
export default role("clean-main-cm-w-03", "Job cm-w03 (workflow-fixes-batch-two): write only under the named subtrees and the two standing files.", ["packages", "fleet", "scripts", "subagent/hooks", "research", "rags", "dialectic/prompts", "reviews/clean-main", "design_questions"]);
