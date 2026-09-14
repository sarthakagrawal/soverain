#!/usr/bin/env bun
/**
 * `bun run dialectic/prompts/render-codex.ts --id <eng-id> --role engineer|reviewer --experiment <X-file.rn>
 *    --worktree <path> --branch <name> --base <sha> --agent <agent-id> --model <gpt-5.6-luna|gpt-5.6-sol> [--stamp YYYY-MM-DD-HHMM]`
 *
 * {<The codex agents of the falsification gate get the same treatment as the
 * Claude agents: the arm the X1 ledger assigned, the role template filled,
 * the grounding receipt for their scope pasted in, and the whole prompt saved
 * under rendered/ before it is sent. Grounding is computed here, on the
 * worktree the agent will run in, so the receipt names that workspace and no
 * other. ^decision ^why>}
 */
import { readFileSync, writeFileSync } from "node:fs";

const argv = process.argv.slice(2);
function flag(name: string, fallback?: string): string {
  const i = argv.indexOf(name);
  if (i === -1 || argv[i + 1] === undefined) {
    if (fallback !== undefined) return fallback;
    process.stderr.write(`render-codex: ${name} is required\n`);
    process.exit(2);
  }
  return argv[i + 1]!;
}
const id = flag("--id");
const role = flag("--role");
const experimentFile = flag("--experiment");
const worktree = flag("--worktree");
const branch = flag("--branch");
const base = flag("--base");
const agent = flag("--agent");
const model = flag("--model");
const stamp = flag("--stamp", new Date().toISOString().slice(0, 16).replace("T", "-").replace(":", ""));

const ledger = readFileSync("dialectic/experiments/X1-assignments.rn", "utf8");
const needle = `agent: ${agent}\narm: `;
const at = ledger.indexOf(needle);
const arm = at === -1 ? null : ledger.slice(at + needle.length, at + needle.length + 1);
if (arm !== "A" && arm !== "B") {
  process.stderr.write(`render-codex: no X1 assignment for ${agent}\n`);
  process.exit(2);
}
const preamble = readFileSync(arm === "A" ? "dialectic/prompts/preamble-full.txt" : "dialectic/prompts/preamble-compressed.txt", "utf8");
const template = readFileSync(role === "engineer" ? "dialectic/prompts/role-engineer.md" : "dialectic/prompts/role-reviewer.md", "utf8");
const experimentText = readFileSync(experimentFile, "utf8");
const record = experimentText.match(/\{<record: experiment[\s\S]*?\^experiment[^\n]*>\}/u)?.[0] ?? experimentText;
const engineering = (experimentText.match(/^engineering-now: (.*)$/mu)?.[1] ?? experimentText.match(/^if-falsified: (.*)$/mu)?.[1] ?? "").trim();
const scopeModule = role === "engineer" ? "scopes/dialectic/engineer.ts" : "scopes/dialectic/reviewer.ts";
const ground = Bun.spawnSync(["bun", "run", "packages/harkness-run/src/cli.ts", "ground", scopeModule, "--workspace", worktree, "--principal", agent, "--json"], { stdout: "pipe", stderr: "pipe" });
const groundingLines = new TextDecoder().decode(ground.stdout).trim().split("\n");
const grounding = groundingLines[groundingLines.length - 1] ?? "";
const modelSlug = model.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const vars: Record<string, string> = {
  ID: id,
  EXPERIMENT: record,
  EXPERIMENT_FILE: experimentFile.split("/").pop() ?? experimentFile,
  ENGINEERING: engineering,
  GROUNDING: grounding,
  WORKTREE: worktree,
  BRANCH: branch,
  BASE: base,
};
const filled = template.replace(/\{\{([A-Z_]+)\}\}/g, (_, key: string) => vars[key] ?? `{{${key}}}`);
const tail = `\nAgent id: ${agent}. X1 arm: ${arm}. Model: ${model}. Your two standing files (renown 1.1, shapes in portraits/observations/README.rn and renown-agent-logs/README.rn; validate each with bun run packages/renown-index/src/cli.ts check <file> --profile markdown): portraits/observations/${stamp}-${modelSlug}-${agent}.rn and renown-agent-logs/${stamp}-${modelSlug}-${agent}.rn. When done, print a short report: files written, commands run with exit codes, commit SHA.\n`;
const rendered = `${preamble.trim()}\n\n---\n\n${filled.trim()}\n${tail}`;
const out = `dialectic/prompts/rendered/${agent}.md`;
writeFileSync(out, rendered, "utf8");
process.stdout.write(`${out}\t${arm}\t${Buffer.byteLength(rendered)}\tgrounding=${grounding.slice(0, 60)}\n`);
