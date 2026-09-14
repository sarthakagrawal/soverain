/**
 * scopes/clean-main/cm-w01.ts — the scope of job cm-w01 (needs-register) of the clean-main program
 * (plans/PLAN_clean-main-agent-experience_20260912.rn §5). {<Reads are unrestricted; writes are
 * the named subtrees plus the standing two; enforcement on this venue is the codex
 * workspace-write sandbox (writes outside the worktree fail) and honour inside it. ^scope ^advisory>}
 */
import { role } from "../dialectic/_shared.js";
export default role("clean-main-cm-w-01", "Job cm-w01 (needs-register): write only under the named subtrees and the two standing files.", ["reviews/clean-main"]);
