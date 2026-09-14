/**
 * scopes/clean-main/cm-x01.ts — the scope of job cm-x01 (maturity-registry) of the clean-main program
 * (plans/PLAN_clean-main-agent-experience_20260912.rn §5). {<Reads are unrestricted; writes are
 * the named subtrees plus the standing two; enforcement on this venue is the codex
 * workspace-write sandbox (writes outside the worktree fail) and honour inside it. ^scope ^advisory>}
 */
import { role } from "../dialectic/_shared.js";
export default role("clean-main-cm-x-01", "Job cm-x01 (maturity-registry): write only under the named subtrees and the two standing files.", ["adr", "maturity.json", "fleet/src", "fleet/test", "fleet/schemas", "research/stack-sprints", "scripts", "packages", "products", "conformance", "dialectic", "rags", "souls", "portraits", "agents", "catscript", "d2f", "doors", "memore", "typeset", "renown", "research", "5.6-sol_analysis", "fable_analysis", "genAI-tradeoffs", "ideas", "prompts", "renown-agent-logs"]);
