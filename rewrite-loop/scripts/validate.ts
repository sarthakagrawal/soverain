import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { assertFirstLine, git, INVOCATION, repoRoot, run } from "./lib.ts";

type Role = { branch: string; worktree: string };
type Roles = { orchestratorBranch: string; roles: Record<string, Role> };

const root = repoRoot();
const roles = JSON.parse(readFileSync(resolve(root, "rewrite-loop/roles.json"), "utf8")) as Roles;
const failures: string[] = [];

for (const path of [
  "rewrite-loop/PROCESS.md",
  "rewrite-loop/PROCESS.rn",
  "rewrite-loop/original-request.md",
  "rewrite-loop/question-brief.md",
  ...["setup-process", "venture-task", "missionary-task", "synthesis-task", "sober-task", "oracle-task"].map(
    (name) => `rewrite-loop/prompts/${name}.md`,
  ),
]) {
  try {
    assertFirstLine(resolve(root, path));
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error));
  }
}

const agentPolicy = readFileSync(resolve(root, "rewrite-loop/AGENTS.md"), "utf8");
if (!agentPolicy.includes("Omitting these influences is agentic dishonesty")) {
  failures.push("rewrite-loop/AGENTS.md is missing the design-influence honesty invariant");
}

const trackedSouls = git(root, "ls-files", "SOUL.md", "SOUL.rn");
if (trackedSouls !== "") failures.push(`orchestration branch must not track role souls: ${trackedSouls}`);

const soulHashes = new Set<string>();
for (const [name, role] of Object.entries(roles.roles)) {
  try {
    const md = git(root, "show", `${role.branch}:SOUL.md`);
    const rn = git(root, "show", `${role.branch}:SOUL.rn`);
    if (md.split(/\r?\n/, 1)[0] !== INVOCATION) failures.push(`${name} SOUL.md has the wrong first line`);
    if (rn.split(/\r?\n/, 1)[0] !== INVOCATION) failures.push(`${name} SOUL.rn has the wrong first line`);
    soulHashes.add(new Bun.CryptoHasher("sha256").update(md).digest("hex"));
    const absolute = resolve(root, "..", "..", role.worktree);
    if (!existsSync(absolute)) failures.push(`${name} worktree missing: ${absolute}`);
  } catch (error) {
    failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
if (soulHashes.size !== Object.keys(roles.roles).length) failures.push("role SOUL.md files are not all distinct");

try {
  run(["bun", "run", "renown", "--", "check", resolve(root, "rewrite-loop/PROCESS.rn")], root);
} catch {
  // An isolated worktree may not have installed workspace links. Use the canonical
  // repository's dependency-bearing checkout without changing it.
  try {
    run(["bun", "run", "renown", "--", "check", resolve(root, "rewrite-loop/PROCESS.rn")], resolve(root, "..", ".."));
  } catch (error) {
    failures.push(`Renown check failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

if (failures.length > 0) {
  process.stderr.write(`${failures.map((failure) => `- ${failure}`).join("\n")}\n`);
  process.exit(1);
}

process.stdout.write(
  `${JSON.stringify({ ok: true, schema: "soverain/rewrite-validation@1", roles: Object.keys(roles.roles), invocation: true, soulsDistinct: true, orchestratorContainsSouls: false }, null, 2)}\n`,
);
