#!/usr/bin/env bun
/**
 * `bun run dialectic/prompts/stage.ts synthesis <run> <person>`  — a worktree on dd/<run>-synthesis off the
 *     integration branch with BOTH build branches merged in (disjoint paths, so the merge is clean or it stops)
 * `bun run dialectic/prompts/stage.ts approval <run> <person> <candidate-sha>` — a worktree on dd/<run>-approval at
 *     the frozen synthesis commit, for the loyal opposition
 * `bun run dialectic/prompts/stage.ts land <run>` — fast-forward the integration branch to the approved synthesis
 *     branch tip (refuses if the approval branch has no approval record with verdict: approve)
 *
 * {<The stage script exists so that the synthesis and approval scopes are
 * created by the SAME bytes every time, from the integration branch, with
 * the build branches merged by git and not by hand-copying files: the
 * merge commit is the provenance of what the synthesizer saw. A conflict
 * means the walls failed (two builders touched one path) and the script
 * stops rather than resolving anything. ^decision ^why ^merge-is-provenance>}
 */
import { existsSync, readFileSync } from "node:fs";

const REPO = "/Users/atlantic-01/dev/soverain2";
const argvAll = process.argv.slice(2);
const integrationAt = argvAll.indexOf("--integration");
const INTEGRATION = integrationAt === -1 ? "build/dialectical-development" : argvAll.splice(integrationAt, 2)[1]!;
const RENDER_CWD = process.cwd();
const roundAt = argvAll.indexOf("--round");
const ROUND = roundAt === -1 ? 1 : Number(argvAll.splice(roundAt, 2)[1]);
const roundSuffix = ROUND > 1 ? `-${ROUND}` : "";
const STAMP = new Date().toISOString().slice(0, 16).replace("T", "-").replace(":", "");

function git(args: string[], cwd = REPO): { code: number; out: string; err: string } {
  const p = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  return { code: p.exitCode, out: new TextDecoder().decode(p.stdout).trim(), err: new TextDecoder().decode(p.stderr).trim() };
}
function must(r: { code: number; out: string; err: string }, what: string): string {
  if (r.code !== 0) {
    process.stderr.write(`stage: ${what} failed (${r.code}): ${r.err || r.out}\n`);
    process.exit(1);
  }
  return r.out;
}
function render(agent: string, role: string, person: string, worktree: string, branch: string, base: string, candidate = "", round = 1): void {
  const args = ["run", "dialectic/prompts/render.ts", "--agent", agent, "--role", role, "--person", person, "--worktree", worktree, "--branch", branch, "--base", base, "--stamp", STAMP];
  // Round N > 1 names the record approval-N.rn; the renderer must hear it or it writes a round-1 prompt.
  if (round > 1) args.push("--round", String(round));
  if (candidate !== "") args.push("--candidate", candidate);
  const p = Bun.spawnSync(["bun", ...args], { cwd: RENDER_CWD, stdout: "inherit", stderr: "inherit" });
  if (p.exitCode !== 0) process.exit(1);
}

const [verb, run, person, candidate] = argvAll;
if (verb === undefined || run === undefined) {
  process.stderr.write("usage: stage.ts synthesis <run> <person> | approval <run> <person> <candidate-sha> | land <run>\n");
  process.exit(2);
}

if (verb === "synthesis") {
  const wt = `${REPO}/.worktrees/dd-${run}-synthesis`;
  const branch = `dd/${run}-synthesis`;
  const base = must(git(["rev-parse", "--short", INTEGRATION]), "resolve integration");
  if (!existsSync(wt)) must(git(["worktree", "add", "-q", wt, "-b", branch, INTEGRATION]), "worktree add");
  for (const side of ["a", "b"]) {
    const buildBranch = `dd/${run}-build-${side}`;
    const merge = git(["merge", "--no-ff", "--no-edit", "-m", `Merge ${buildBranch} into ${branch} (dialectic stage)`, buildBranch], wt);
    if (merge.code !== 0) {
      process.stderr.write(`stage: merging ${buildBranch} conflicted — the walls failed; resolve by hand or abort:\n${merge.out}\n${merge.err}\n`);
      git(["merge", "--abort"], wt);
      process.exit(1);
    }
  }
  // The synthesizer's write directories exist BEFORE it grounds (the grounding hazard the first builders found).
  Bun.spawnSync(["mkdir", "-p", `${wt}/dialectic/synthesis/${run}`, `${wt}/souls`, `${wt}/rags`, `${wt}/dialectic/experiments`]);
  const tip = must(git(["rev-parse", "--short", "HEAD"], wt), "tip");
  process.stdout.write(`${wt}\t${branch}\t${tip}\n`);
  if (person !== undefined) render(`${run}-synthesis`, "synthesis", person, wt, branch, base);
} else if (verb === "approval") {
  if (candidate === undefined) {
    process.stderr.write("stage: approval needs the frozen candidate sha\n");
    process.exit(2);
  }
  const wt = `${REPO}/.worktrees/dd-${run}-approval${roundSuffix}`;
  const branch = `dd/${run}-approval${roundSuffix}`;
  if (!existsSync(wt)) must(git(["worktree", "add", "-q", wt, "-b", branch, candidate]), "worktree add");
  Bun.spawnSync(["mkdir", "-p", `${wt}/dialectic/approval/${run}`]);
  const tip = must(git(["rev-parse", "--short", "HEAD"], wt), "tip");
  if (tip !== candidate.slice(0, tip.length) && !candidate.startsWith(tip)) {
    process.stderr.write(`stage: approval worktree is at ${tip}, not the frozen candidate ${candidate}\n`);
    process.exit(1);
  }
  process.stdout.write(`${wt}\t${branch}\t${tip}\n`);
  if (person !== undefined) render(`${run}-approval${roundSuffix}`, "approval", person, wt, branch, candidate.slice(0, 7), candidate, ROUND);
} else if (verb === "land") {
  // Every approval round is a branch dd/<run>-approval[-N]; the verdict that lands is the HIGHEST round's.
  const branchesOut = git(["branch", "--list", `dd/${run}-approval*`]).out.split("\n").map((b) => b.trim().replace(/^[*+] /u, "")).filter(Boolean);
  const rounds = branchesOut.map((b) => ({ branch: b, round: /-approval-(\d+)$/u.test(b) ? Number(b.match(/-approval-(\d+)$/u)![1]) : 1 })).sort((a, b) => a.round - b.round);
  if (rounds.length === 0) {
    process.stderr.write(`stage: no approval branch for ${run}\n`);
    process.exit(1);
  }
  const latest = rounds[rounds.length - 1]!;
  const approvalBranch = latest.branch;
  const approvalWt = `${REPO}/.worktrees/dd-${run}-approval${latest.round > 1 ? `-${latest.round}` : ""}`;
  const record = `${approvalWt}/dialectic/approval/${run}/approval${latest.round > 1 ? `-${latest.round}` : ""}.rn`;
  if (!existsSync(record)) {
    process.stderr.write(`stage: no approval record at ${record}\n`);
    process.exit(1);
  }
  const text = readFileSync(record, "utf8");
  if (!/\nverdict: approve\b/u.test(text)) {
    process.stderr.write(`stage: approval record does not read 'verdict: approve'\n`);
    process.exit(1);
  }
  // Land BOTH descendants of the frozen candidate: the synthesis branch tip (candidate + the synthesizer's
  // standing files and candidate.txt) and the approval branch (candidate + the approval record). Two no-ff
  // merges into the integration worktree the caller runs from; disjoint paths, so a conflict means a wall failed.
  const integrationWt = RENDER_CWD;
  for (const branch of [`dd/${run}-synthesis`, ...rounds.map((r) => r.branch)]) {
    const merge = git(["merge", "--no-ff", "--no-edit", "-m", `Merge ${branch} into ${INTEGRATION} (approved dialectic run ${run})`, branch], integrationWt);
    if (merge.code !== 0) {
      git(["merge", "--abort"], integrationWt);
      process.stderr.write(`stage: landing ${branch} conflicted:\n${merge.out}\n${merge.err}\n`);
      process.exit(1);
    }
  }
  process.stdout.write(`${INTEGRATION}\t${must(git(["rev-parse", "--short", "HEAD"], integrationWt), "tip")}\n`);
} else {
  process.stderr.write(`stage: unknown verb ${verb}\n`);
  process.exit(2);
}
