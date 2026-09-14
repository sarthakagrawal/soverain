/**
 * scopes/clean-main/cm-r04-packages.ts — the scope of job cm-r04-packages (readme-rollout-packages) of the clean-main program
 * (plans/PLAN_clean-main-agent-experience_20260912.rn §5). {<Reads are unrestricted; writes are
 * the named subtrees plus the standing two; enforcement on this venue is the codex
 * workspace-write sandbox (writes outside the worktree fail) and honour inside it. ^scope ^advisory>}
 */
import { role } from "../dialectic/_shared.js";
export default role("clean-main-cm-r-04-packages", "Job cm-r04-packages (readme-rollout-packages): write only under the named subtrees and the two standing files.", ["packages"]);
