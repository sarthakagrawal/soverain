import { appendFileSync, copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { assertFirstLine, ensureParent, git, INVOCATION, repoRoot, requireClean, run, sha256, utcRunId } from "./lib.ts";

type Role = { branch: string; worktree: string };
type Roles = { orchestratorBranch: string; roles: Record<"venture" | "missionary" | "synthesis" | "sober" | "oracle", Role> };

const root = repoRoot();
const args = new Set(process.argv.slice(2));
const execute = args.has("--execute");
const runIdArg = process.argv.find((value) => value.startsWith("--run-id="))?.slice("--run-id=".length);
const iterationsArg = process.argv.find((value) => value.startsWith("--iterations="))?.slice("--iterations=".length);
const iterations = iterationsArg === undefined ? 5 : Number.parseInt(iterationsArg, 10);
if (!Number.isInteger(iterations) || iterations < 1 || iterations > 12) throw new Error("--iterations must be an integer from 1 to 12");
const runId = runIdArg ?? utcRunId();
if (!/^[A-Za-z0-9._-]+$/.test(runId)) throw new Error("--run-id may contain only letters, digits, dots, underscores, and hyphens");

const roles = JSON.parse(readFileSync(resolve(root, "rewrite-loop/roles.json"), "utf8")) as Roles;
const currentBranch = git(root, "branch", "--show-current");
if (currentBranch !== roles.orchestratorBranch) throw new Error(`run from ${roles.orchestratorBranch}, not ${currentBranch}`);

for (const prompt of ["venture-task", "missionary-task", "synthesis-task", "sober-task", "oracle-task"]) {
  assertFirstLine(resolve(root, `rewrite-loop/prompts/${prompt}.md`));
}
assertFirstLine(resolve(root, "rewrite-loop/question-brief.md"));
requireClean(root, "orchestrator");

function rolePath(role: Role): string {
  return resolve(root, "..", "..", role.worktree);
}
for (const [name, role] of Object.entries(roles.roles)) {
  const path = rolePath(role);
  if (!existsSync(path)) throw new Error(`${name} worktree is missing: ${path}`);
  requireClean(path, name);
  assertFirstLine(resolve(path, "SOUL.md"));
  assertFirstLine(resolve(path, "SOUL.rn"));
}

const runRoot = resolve(root, "rewrite-loop/runs", runId);
if (existsSync(runRoot)) throw new Error(`run already exists: ${runRoot}`);

const plan = {
  schema: "soverain/rewrite-run-plan@1",
  runId,
  iterations,
  execution: execute ? "execute" : "dry-run",
  initialDraft: "soverain-rewrite-draft-1.md",
  roles: Object.fromEntries(Object.entries(roles.roles).map(([name, role]) => [name, { ...role, worktree: rolePath(role) }])),
};
process.stdout.write(`${JSON.stringify(plan, null, 2)}\n`);
if (!execute) process.exit(0);

ensureParent(resolve(runRoot, "metadata/events.jsonl"));
writeFileSync(resolve(runRoot, "metadata/plan.json"), `${JSON.stringify(plan, null, 2)}\n`);

function event(kind: string, payload: Record<string, unknown>): void {
  appendFileSync(resolve(runRoot, "metadata/events.jsonl"), `${JSON.stringify({ at: new Date().toISOString(), kind, ...payload })}\n`);
}

function expectedOnly(worktree: string, expected: string): void {
  const changed = git(worktree, "status", "--porcelain=v1").split("\n").filter(Boolean).map((line) => line.slice(3));
  if (changed.length !== 1 || changed[0] !== expected) {
    throw new Error(`role changed unexpected paths; expected only ${expected}, got ${changed.join(", ") || "nothing"}`);
  }
}

async function invoke(roleName: keyof Roles["roles"], outputRelative: string, assignment: string, commitMessage: string): Promise<string> {
  const role = roles.roles[roleName];
  const worktree = rolePath(role);
  const prompt = `${INVOCATION}\n\n${assignment}\n\nRead the local SOUL.md. Work only in ${worktree}. Do not access sibling worktrees, other branches, or other SOUL files. Write only ${outputRelative}. Do not commit; the orchestrator will verify and commit the public output.`;
  const promptPath = resolve(runRoot, "prompts", `${outputRelative.replaceAll("/", "__")}.md`);
  ensureParent(promptPath);
  writeFileSync(promptPath, `${prompt}\n`);
  const logPath = resolve(runRoot, "metadata/codex", `${outputRelative.replaceAll("/", "__")}.jsonl`);
  ensureParent(logPath);

  const started = performance.now();
  const proc = Bun.spawn(["codex", "exec", "--ephemeral", "--ignore-user-config", "--json", "-s", "workspace-write", "-C", worktree, "-"], {
    cwd: worktree,
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });
  proc.stdin.write(prompt);
  proc.stdin.end();
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  writeFileSync(logPath, stdout);
  event("agent-exit", { role: roleName, outputRelative, exitCode, durationMs: Math.round(performance.now() - started), stderr, promptSha256: sha256(prompt), logSha256: sha256(stdout) });
  if (exitCode !== 0) throw new Error(`${roleName} agent failed (${exitCode}): ${stderr.trim()}`);
  expectedOnly(worktree, outputRelative);
  git(worktree, "add", "--", outputRelative);
  git(worktree, "commit", "-m", commitMessage);
  const commit = git(worktree, "rev-parse", "HEAD");
  git(root, "cherry-pick", commit);
  event("published", { role: roleName, outputRelative, roleCommit: commit, orchestratorCommit: git(root, "rev-parse", "HEAD") });
  return resolve(root, outputRelative);
}

let currentDraft = resolve(root, "soverain-rewrite-draft-1.md");
for (let iteration = 1; iteration <= iterations; iteration += 1) {
  const n = String(iteration).padStart(2, "0");
  const venture = `rewrite-loop/runs/${runId}/iterations/${n}/venture-analysis.md`;
  const missionary = `rewrite-loop/runs/${runId}/iterations/${n}/missionary-analysis.md`;
  event("iteration-start", { iteration, currentDraft });
  // Role generation may be parallelized by a future broker, but publication is
  // intentionally serialized: two simultaneous cherry-picks would race on the
  // orchestration worktree's index and make the evidence trail nondeterministic.
  const questionBrief = resolve(root, "rewrite-loop/question-brief.md");
  const venturePath = await invoke("venture", venture, `Critique ${currentDraft} and answer ${questionBrief} as the commercially severe venture witness. Use BLUF, quantify assumptions where possible, name a smallest investable offer, and define falsifiable kill criteria. End with an Influence and acknowledgments section.`, `docs(rewrite): add ${runId} venture pass ${n}`);
  const missionaryPath = await invoke("missionary", missionary, `Critique ${currentDraft} and answer ${questionBrief} in first person as the enthusiastic nontechnical missionary podcaster. Demand a no-CLI five-minute first success and describe the smallest offer you would buy. End with an Influence and acknowledgments section.`, `docs(rewrite): add ${runId} missionary pass ${n}`);
  const synthesis = `rewrite-loop/runs/${runId}/iterations/${n}/synthesis.md`;
  currentDraft = await invoke("synthesis", synthesis, `Rewrite the product decision using current draft ${currentDraft}, product-boundary brief ${questionBrief}, venture analysis ${venturePath}, and missionary analysis ${missionaryPath}. Make hard decisions rather than averaging. Preserve Soverain's spiritual purpose and Renown's rigor while producing a legible, profitable, nontechnical offer. End with an Influence and acknowledgments section.`, `docs(rewrite): add ${runId} synthesis pass ${n}`);
  event("iteration-complete", { iteration, synthesis: currentDraft });
}

copyFileSync(currentDraft, resolve(root, "soverain-rewrite-draft-2.md"));
git(root, "add", "--", "soverain-rewrite-draft-2.md");
git(root, "commit", "-m", `docs(rewrite): publish ${runId} second draft`);
event("draft-published", { source: currentDraft, destination: "soverain-rewrite-draft-2.md", commit: git(root, "rev-parse", "HEAD") });

await invoke("oracle", `rewrite-loop/runs/${runId}/reviews/oracle-meta-review.md`, `Analyze ${resolve(root, "rewrite-loop/original-request.md")} and ${resolve(root, "rewrite-loop/design-rationale.md")}. Do not invent hidden chain-of-thought. Turn every prophecy into an actionable consequence.`, `docs(rewrite): add ${runId} oracle review`);
run(["bun", "run", "rewrite:harkness", "--", `--run-id=${runId}`], root);
run(["bun", "run", "rewrite:viewer", "--", `--run-id=${runId}`], root);
run(["bun", "run", "rewrite:metadata", "--", `--run-id=${runId}`], root);
await invoke("sober", `rewrite-loop/runs/${runId}/reviews/sober-review.md`, `Audit the completed run at ${runRoot}, its preliminary Harkness evidence and manifest, the Git history, and public outputs. State plainly what worked, failed, was theater, is unreproducible, or needs correction. End with an Influence and acknowledgments section.`, `docs(rewrite): add ${runId} sober review`);
event("audits-complete", { oracle: `rewrite-loop/runs/${runId}/reviews/oracle-meta-review.md`, sober: `rewrite-loop/runs/${runId}/reviews/sober-review.md` });

// Rebuild after the sober commit so the manifest and viewer name the final
// analytical head. Generated viewer data is excluded from the manifest hash
// set because it embeds the manifest itself.
run(["bun", "run", "rewrite:viewer", "--", `--run-id=${runId}`], root);
run(["bun", "run", "rewrite:metadata", "--", `--run-id=${runId}`], root);
run(["bun", "run", "rewrite:viewer", "--", `--run-id=${runId}`], root);
run(["bun", "run", "rewrite:verify-evidence", "--", `--run-id=${runId}`], root);
run(["bun", "run", "rewrite:check-viewer"], root);
git(root, "add", "--", `rewrite-loop/runs/${runId}`, "rewrite-loop/viewer/data.json", "rewrite-loop/viewer/data.js");
git(root, "commit", "-m", `chore(rewrite): preserve ${runId} evidence`);
process.stdout.write(`${JSON.stringify({ ok: true, runId, finalDraft: "soverain-rewrite-draft-2.md", evidenceCommit: git(root, "rev-parse", "HEAD") }, null, 2)}\n`);
