/**
 * scopes/clean-main/cm-w04.ts — the scope of job cm-w04 (workflow-fixes-batch-three) of the clean-main program
 * (plans/PLAN_clean-main-agent-experience_20260912.rn §5). {<Reads are unrestricted; writes are
 * the named subtrees plus the standing two; enforcement on this venue is the codex
 * workspace-write sandbox (writes outside the worktree fail) and honour inside it. ^scope ^advisory>}
 */
import { role } from "../dialectic/_shared.js";
export default role("clean-main-cm-w-04", "Job cm-w04 (workflow-fixes-batch-three): write only under the named subtrees and the two standing files.", ["packages/renown-index", "packages/renown-recall", "packages/renown-core", "packages/dialectic-core", "package.json", ".gitignore", "reviews/clean-main"]);
