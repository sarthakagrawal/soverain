import { appendFileSync, copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { assertFirstLine, ensureParent, git, INVOCATION, relativeTo, repoRoot, requireClean, run, sha256, utcRunId } from "./lib.ts";

type Role = { branch: string; worktree: string };
type Roles = { orchestratorBranch: string; roles: Record<"venture" | "missionary" | "synthesis" | "sober" | "oracle", Role> };
type InputSource = { name: string; source: string };

const root = repoRoot();
const args = new Set(process.argv.slice(2));
const execute = args.has("--execute");
const runIdArg = process.argv.find((value) => value.startsWith("--run-id="))?.slice("--run-id=".length);
const iterationsArg = process.argv.find((value) => value.startsWith("--iterations="))?.slice("--iterations=".length);
const iterations = iterationsArg === undefined ? 5 : Number.parseInt(iterationsArg, 10);
if (!Number.isInteger(iterations) || iterations < 1 || iterations > 12) throw new Error("--iterations must be an integer from 1 to 12");
const runId = runIdArg ?? utcRunId();
if (!/^[A-Za-z0-9._-]+$/.test(runId)) throw new Error("--run-id may contain only letters, digits, dots, underscores, and hyphens");

function relativeArg(name: string, fallback: string): string {
  const value = process.argv.find((argument) => argument.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
  if (value.startsWith("/") || value.split("/").includes("..")) throw new Error(`--${name} must be a repository-relative path without ..`);
  relativeTo(root, resolve(root, value));
  return value;
}

const initialDraftRelative = relativeArg("initial-draft", "soverain-rewrite-draft-1.md");
const questionBriefRelative = relativeArg("question-brief", "rewrite-loop/question-brief.md");
const finalDraftRelative = relativeArg("final-draft", "soverain-rewrite-draft-2.md");
const originalRequestRelative = relativeArg("original-request", "rewrite-loop/original-request.md");
const designRationaleRelative = relativeArg("design-rationale", "rewrite-loop/design-rationale.md");
const sourceRegisterRelative = relativeArg("source-register", "rewrite-loop/source-register.md");
const viewerDirectoryRelative = relativeArg("viewer-dir", "rewrite-loop/viewer");
const viewerPresentationRelative = relativeArg("viewer-presentation", "rewrite-loop/viewer/presentation.json");
const model = process.argv.find((value) => value.startsWith("--model="))?.slice("--model=".length);
if (model !== undefined && !/^[A-Za-z0-9._-]+$/.test(model)) throw new Error("--model contains unsafe characters");

const roles = JSON.parse(readFileSync(resolve(root, "rewrite-loop/roles.json"), "utf8")) as Roles;
const currentBranch = git(root, "branch", "--show-current");
if (currentBranch !== roles.orchestratorBranch) throw new Error(`run from ${roles.orchestratorBranch}, not ${currentBranch}`);

for (const prompt of ["venture-task", "missionary-task", "synthesis-task", "sober-task", "oracle-task"]) {
  assertFirstLine(resolve(root, `rewrite-loop/prompts/${prompt}.md`));
}
for (const relative of [initialDraftRelative, questionBriefRelative, originalRequestRelative, designRationaleRelative, sourceRegisterRelative]) {
  assertFirstLine(resolve(root, relative));
}
if (!existsSync(resolve(root, viewerPresentationRelative))) throw new Error(`viewer presentation is missing: ${viewerPresentationRelative}`);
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
  repositoryStart: {
    branch: currentBranch,
    head: git(root, "rev-parse", "HEAD"),
    tree: git(root, "rev-parse", "HEAD^{tree}"),
    status: git(root, "status", "--porcelain=v1"),
  },
  model: model ?? "codex-default",
  inputs: {
    initialDraft: initialDraftRelative,
    questionBrief: questionBriefRelative,
    originalRequest: originalRequestRelative,
    designRationale: designRationaleRelative,
    sourceRegister: sourceRegisterRelative,
  },
  outputs: {
    finalDraft: finalDraftRelative,
    viewerDirectory: viewerDirectoryRelative,
  },
  viewerPresentation: viewerPresentationRelative,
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
  // `git status` normally collapses an entirely untracked directory to the
  // directory name. Enumerate leaf files so a role that wrote exactly its
  // assigned nested output is not rejected as if it changed the whole tree.
  const changed = git(worktree, "status", "--porcelain=v1", "--untracked-files=all").split("\n").filter(Boolean).map((line) => line.slice(3));
  if (changed.length !== 1 || changed[0] !== expected) {
    throw new Error(`role changed unexpected paths; expected only ${expected}, got ${changed.join(", ") || "nothing"}`);
  }
}

function stageInputBundle(roleName: keyof Roles["roles"], bundleName: string, sources: InputSource[]): Record<string, string> {
  const role = roles.roles[roleName];
  const worktree = rolePath(role);
  const bundleRelative = `rewrite-loop/runs/${runId}/inputs/${bundleName}`;
  const bundleAbsolute = resolve(worktree, bundleRelative);
  if (existsSync(bundleAbsolute)) throw new Error(`role input bundle already exists: ${bundleRelative}`);
  const records = sources.map(({ name, source }) => {
    if (!/^[A-Za-z0-9._-]+$/.test(name)) throw new Error(`unsafe input name: ${name}`);
    const content = readFileSync(source);
    const destination = resolve(bundleAbsolute, name);
    ensureParent(destination);
    writeFileSync(destination, content);
    return {
      name,
      source: relativeTo(root, source),
      local: `${bundleRelative}/${name}`,
      sha256: sha256(content),
    };
  });
  const manifest = resolve(bundleAbsolute, "input-manifest.json");
  writeFileSync(manifest, `${JSON.stringify({
    schema: "soverain/rewrite-input-bundle@1",
    runId,
    role: roleName,
    bundle: bundleName,
    records,
  }, null, 2)}\n`);
  git(worktree, "add", "--", bundleRelative);
  git(worktree, "commit", "-m", `chore(rewrite): stage ${runId} ${bundleName} inputs`);
  event("inputs-staged", {
    role: roleName,
    bundle: bundleName,
    inputCommit: git(worktree, "rev-parse", "HEAD"),
    records,
  });
  return {
    ...Object.fromEntries(records.map((record) => [record.name, resolve(worktree, record.local)])),
    __manifest: manifest,
  };
}

async function invoke(
  roleName: keyof Roles["roles"],
  outputRelative: string,
  bundleName: string,
  inputs: InputSource[],
  assignment: (localInputs: Record<string, string>) => string,
  commitMessage: string,
): Promise<string> {
  const role = roles.roles[roleName];
  const worktree = rolePath(role);
  const localInputs = stageInputBundle(roleName, bundleName, inputs);
  const localAssignment = assignment(localInputs);
  const prompt = `${INVOCATION}\n\n${localAssignment}\n\nRead the local SOUL.md and the staged, digest-bound public input bundle at ${localInputs.__manifest}. Work only in ${worktree}. Do not access sibling worktrees, other branches, or other SOUL files. Write only ${outputRelative}. Do not commit; the orchestrator will verify and commit the public output.`;
  const promptPath = resolve(runRoot, "prompts", `${outputRelative.replaceAll("/", "__")}.md`);
  ensureParent(promptPath);
  writeFileSync(promptPath, `${prompt}\n`);
  const logPath = resolve(runRoot, "metadata/codex", `${outputRelative.replaceAll("/", "__")}.jsonl`);
  ensureParent(logPath);

  const started = performance.now();
  const command = ["codex", "exec", "--ephemeral", "--ignore-user-config", "--json", "-s", "workspace-write"];
  if (model !== undefined) command.push("-m", model);
  command.push("-C", worktree, "-");
  const proc = Bun.spawn(command, {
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

const questionBrief = resolve(root, questionBriefRelative);
const designContext: InputSource[] = [
  { name: "design-rationale.md", source: resolve(root, designRationaleRelative) },
  { name: "source-register.md", source: resolve(root, sourceRegisterRelative) },
];
let currentDraft = resolve(root, initialDraftRelative);
for (let iteration = 1; iteration <= iterations; iteration += 1) {
  const n = String(iteration).padStart(2, "0");
  const venture = `rewrite-loop/runs/${runId}/iterations/${n}/venture-analysis.md`;
  const missionary = `rewrite-loop/runs/${runId}/iterations/${n}/missionary-analysis.md`;
  event("iteration-start", { iteration, currentDraft });
  // Role generation may be parallelized by a future broker, but publication is
  // intentionally serialized: two simultaneous cherry-picks would race on the
  // orchestration worktree's index and make the evidence trail nondeterministic.
  const criticInputs = [
    { name: "current-draft.md", source: currentDraft },
    { name: "question-brief.md", source: questionBrief },
    ...designContext,
  ];
  const venturePath = await invoke("venture", venture, `venture-${n}`, criticInputs, (local) => `Critique ${local["current-draft.md"]} and answer ${local["question-brief.md"]} as the commercially severe venture witness. Use BLUF, quantify assumptions where possible, name a smallest investable offer, and define falsifiable kill criteria. End with an Influence and acknowledgments section.`, `docs(rewrite): add ${runId} venture pass ${n}`);
  const missionaryPath = await invoke("missionary", missionary, `missionary-${n}`, criticInputs, (local) => `Critique ${local["current-draft.md"]} and answer ${local["question-brief.md"]} in first person as the enthusiastic nontechnical missionary podcaster. Demand a no-CLI five-minute first success and describe the smallest offer you would buy. End with an Influence and acknowledgments section.`, `docs(rewrite): add ${runId} missionary pass ${n}`);
  const synthesis = `rewrite-loop/runs/${runId}/iterations/${n}/synthesis.md`;
  currentDraft = await invoke("synthesis", synthesis, `synthesis-${n}`, [
    ...criticInputs,
    { name: "venture-analysis.md", source: venturePath },
    { name: "missionary-analysis.md", source: missionaryPath },
  ], (local) => `Rewrite the product decision using current draft ${local["current-draft.md"]}, product-boundary brief ${local["question-brief.md"]}, venture analysis ${local["venture-analysis.md"]}, and missionary analysis ${local["missionary-analysis.md"]}. Make hard decisions rather than averaging. Preserve Soverain's spiritual purpose and Renown's rigor while producing a legible, profitable, nontechnical offer. End with an Influence and acknowledgments section.`, `docs(rewrite): add ${runId} synthesis pass ${n}`);
  event("iteration-complete", { iteration, synthesis: currentDraft });
}

ensureParent(resolve(root, finalDraftRelative));
copyFileSync(currentDraft, resolve(root, finalDraftRelative));
git(root, "add", "--", finalDraftRelative);
git(root, "commit", "-m", `docs(rewrite): publish ${runId} second draft`);
event("draft-published", { source: currentDraft, destination: finalDraftRelative, commit: git(root, "rev-parse", "HEAD") });

await invoke("oracle", `rewrite-loop/runs/${runId}/reviews/oracle-meta-review.md`, "oracle", [
  { name: "original-request.md", source: resolve(root, originalRequestRelative) },
  { name: "question-brief.md", source: questionBrief },
  { name: "initial-draft.md", source: resolve(root, initialDraftRelative) },
  ...designContext,
], (local) => `Analyze ${local["original-request.md"]}, ${local["question-brief.md"]}, ${local["initial-draft.md"]}, and ${local["design-rationale.md"]}. Treat the design rationale as the public, inspectable substitute for inaccessible private chain-of-thought: do not invent hidden reasoning. Turn every prophecy into an actionable consequence.`, `docs(rewrite): add ${runId} oracle review`);
run(["bun", "run", "rewrite:harkness", "--", `--run-id=${runId}`], root);
const viewerArgs = ["--", `--run-id=${runId}`, `--initial=${initialDraftRelative}`, `--final=${finalDraftRelative}`, `--output-dir=${viewerDirectoryRelative}`, `--presentation=${viewerPresentationRelative}`, `--rationale=${designRationaleRelative}`];
run(["bun", "run", "rewrite:viewer", ...viewerArgs], root);
run(["bun", "run", "rewrite:metadata", "--", `--run-id=${runId}`], root);
const historyPath = resolve(runRoot, "metadata/pre-sober-git-history.txt");
writeFileSync(historyPath, `${git(root, "log", "--format=%H%x09%aI%x09%s", "--max-count=100")}\n`);
const soberCandidates: InputSource[] = [
  originalRequestRelative,
  questionBriefRelative,
  "rewrite-loop/PROCESS.md",
  "rewrite-loop/PROCESS.rn",
  designRationaleRelative,
  sourceRegisterRelative,
  initialDraftRelative,
  finalDraftRelative,
  `rewrite-loop/runs/${runId}/reviews/oracle-meta-review.md`,
  `rewrite-loop/runs/${runId}/metadata/plan.json`,
  `rewrite-loop/runs/${runId}/metadata/events.jsonl`,
  `rewrite-loop/runs/${runId}/metadata/harkness.json`,
  `rewrite-loop/runs/${runId}/metadata/harkness-first-attempt.json`,
  `rewrite-loop/runs/${runId}/metadata/manifest.json`,
].filter((relative) => existsSync(resolve(root, relative))).map((relative) => ({
  name: relative.replaceAll("/", "__"),
  source: resolve(root, relative),
}));
for (let iteration = 1; iteration <= iterations; iteration += 1) {
  const n = String(iteration).padStart(2, "0");
  for (const name of ["venture-analysis.md", "missionary-analysis.md", "synthesis.md"]) {
    const relative = `rewrite-loop/runs/${runId}/iterations/${n}/${name}`;
    soberCandidates.push({ name: relative.replaceAll("/", "__"), source: resolve(root, relative) });
  }
}
soberCandidates.push({ name: "pre-sober-git-history.txt", source: historyPath });
await invoke("sober", `rewrite-loop/runs/${runId}/reviews/sober-review.md`, "sober", soberCandidates, (local) => `Audit every public artifact listed in the local input manifest ${local.__manifest}. This is the complete staged run record, including preliminary Harkness evidence, manifest, exact public outputs, and a Git-history snapshot. State plainly what worked, failed, was theater, is unreproducible, or needs correction. End with an Influence and acknowledgments section.`, `docs(rewrite): add ${runId} sober review`);
event("audits-complete", { oracle: `rewrite-loop/runs/${runId}/reviews/oracle-meta-review.md`, sober: `rewrite-loop/runs/${runId}/reviews/sober-review.md` });

// Rebuild after the sober commit so the manifest and viewer name the final
// analytical head. Generated viewer data is excluded from the manifest hash
// set because it embeds the manifest itself.
run(["bun", "run", "rewrite:viewer", ...viewerArgs], root);
run(["bun", "run", "rewrite:metadata", "--", `--run-id=${runId}`], root);
run(["bun", "run", "rewrite:viewer", ...viewerArgs], root);
run(["bun", "run", "rewrite:verify-evidence", "--", `--run-id=${runId}`, `--final=${finalDraftRelative}`, `--iterations=${iterations}`], root);
run(["bun", "run", "rewrite:check-viewer", "--", `--viewer-dir=${viewerDirectoryRelative}`], root);
git(root, "add", "--", `rewrite-loop/runs/${runId}`, viewerDirectoryRelative);
git(root, "commit", "-m", `chore(rewrite): preserve ${runId} evidence`);
process.stdout.write(`${JSON.stringify({ ok: true, runId, finalDraft: finalDraftRelative, viewerDirectory: viewerDirectoryRelative, evidenceCommit: git(root, "rev-parse", "HEAD") }, null, 2)}\n`);
