#!/usr/bin/env bun
/**
 * `bun run dialectic/prompts/stage.ts synthesis <run> <person>`  — a worktree on dd/<run>-synthesis off the
 *     integration branch with BOTH build branches merged in (disjoint paths, so the merge is clean or it stops)
 * `bun run dialectic/prompts/stage.ts approval <run> <person> <candidate-sha>` — a worktree on dd/<run>-approval at
 *     the frozen synthesis commit, for the loyal opposition
 * `bun run dialectic/prompts/stage.ts land <run>` — merge the synthesis branch and every approval branch into the
 *     integration branch (refuses unless the highest round's approval record reads verdict: approve)
 * Rag runs have no person: `stage.ts synthesis <run> --target <rag>` and `stage.ts approval <run> <candidate-sha> --target <rag>`
 *     render with `--kind rag --target <rag>`. `--round N` names round N's approval worktree, branch and record.
 *     `--integration <branch>` names the branch a souled orchestrator lands on (default build/dialectical-development).
 *
 * {<The stage script exists so that the synthesis and approval scopes are
 * created by the SAME bytes every time, from the integration branch, with
 * the build branches merged by git and not by hand-copying files: the
 * merge commit is the provenance of what the synthesizer saw. A conflict
 * means the walls failed (two builders touched one path) and the script
 * stops rather than resolving anything. ^decision ^why ^merge-is-provenance>}
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { candidateProse, parseCandidate, renderCandidate } from "../../packages/dialectic-core/src/candidate.js";

const REPO = "/Users/atlantic-01/dev/soverain2";
const argvAll = process.argv.slice(2);
const integrationAt = argvAll.indexOf("--integration");
const INTEGRATION = integrationAt === -1 ? "build/dialectical-development" : argvAll.splice(integrationAt, 2)[1]!;
const RENDER_CWD = process.cwd();
const roundAt = argvAll.indexOf("--round");
const ROUND = roundAt === -1 ? 1 : Number(argvAll.splice(roundAt, 2)[1]);
const roundSuffix = ROUND > 1 ? `-${ROUND}` : "";
const targetAt = argvAll.indexOf("--target");
const TARGET = targetAt === -1 ? undefined : argvAll.splice(targetAt, 2)[1];
const requireAt = argvAll.indexOf("--require-rounds");
const REQUIRE_ROUNDS = requireAt === -1 ? undefined : argvAll.splice(requireAt, 2)[1]!.split(",").map(Number);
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

function lineValue(source: string, name: string): string | null {
  const line = source.split(/\r?\n/u).find((value) => value.startsWith(`${name}:`));
  if (line === undefined) return null;
  const value = line.slice(name.length + 1).trim();
  return value === "" ? null : value;
}

function oldCandidateSha(source: string): string | null {
  return source.match(/^sha:\s*(\S+)\s*$/mu)?.[1] ?? null;
}

function committedFile(worktree: string, relative: string): string | null {
  const result = Bun.spawnSync(["git", "show", `HEAD:${relative}`], { cwd: worktree, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) return null;
  return new TextDecoder().decode(result.stdout);
}

function committedCandidate(worktree: string, run: string): string | null {
  return committedFile(worktree, `dialectic/synthesis/${run}/candidate.txt`);
}

function writeCandidateRecord(worktree: string, run: string, candidateSha: string): void {
  const relative = `dialectic/synthesis/${run}/candidate.txt`;
  const path = `${worktree}/${relative}`;
  const synthesisPath = `${worktree}/dialectic/synthesis/${run}/synthesis.rn`;
  if (!existsSync(synthesisPath)) {
    process.stderr.write(`stage: no synthesis record at ${synthesisPath}\n`);
    process.exit(1);
  }
  const synthesis = readFileSync(synthesisPath, "utf8");
  const branch = lineValue(synthesis, "branch") ?? `dd/${run}-synthesis`;
  const base = lineValue(synthesis, "base");
  if (base === null) {
    process.stderr.write(`stage: synthesis record at ${synthesisPath} has no base field\n`);
    process.exit(1);
  }
  const committed = committedCandidate(worktree, run);
  const parsed = parseCandidate(committed ?? "");
  const namedSha = parsed?.sha ?? oldCandidateSha(committed ?? "");
  if (namedSha !== null && namedSha !== candidateSha && !candidateSha.startsWith(namedSha)) {
    process.stderr.write(`stage: candidate record names ${namedSha}, not ${candidateSha}\n`);
    process.exit(1);
  }
  const rendered = renderCandidate({ schema: "soverain/dialectic-candidate@1", run, branch, base, sha: candidateSha }, candidateProse(committed ?? ""));
  if (committed !== rendered) {
    writeFileSync(path, rendered, "utf8");
    must(git(["add", "--", relative], worktree), "stage candidate record");
    must(git(["commit", "--quiet", "-m", `Record candidate ${run} at ${candidateSha}`], worktree), "commit candidate record");
  }
  if (committedCandidate(worktree, run) !== rendered) {
    process.stderr.write(`stage: candidate record for ${run} is not present in the committed tree after naming commit\n`);
    process.exit(1);
  }
}
function render(agent: string, role: string, person: string | undefined, worktree: string, branch: string, base: string, candidate = "", round = 1): void {
  const args = ["run", "dialectic/prompts/render.ts", "--agent", agent, "--role", role, "--worktree", worktree, "--branch", branch, "--base", base, "--stamp", STAMP];
  // A soul run names a person; a rag run names a target rag. The renderer picks the brief and the role template from the kind.
  if (TARGET !== undefined) args.push("--kind", "rag", "--target", TARGET);
  else if (person !== undefined) args.push("--person", person);
  else return;
  // Round N > 1 names the record approval-N.rn; the renderer must hear it or it writes a round-1 prompt.
  if (round > 1) args.push("--round", String(round));
  if (candidate !== "") args.push("--candidate", candidate);
  const p = Bun.spawnSync(["bun", ...args], { cwd: RENDER_CWD, stdout: "inherit", stderr: "inherit" });
  if (p.exitCode !== 0) process.exit(1);
}

const [verb, run, ...positional] = argvAll;
// With --target the positionals carry no person: approval's first positional is the candidate.
const person = TARGET === undefined ? positional[0] : undefined;
const candidate = TARGET === undefined ? positional[1] : positional[0];
if (verb === undefined || run === undefined) {
  process.stderr.write("usage: stage.ts synthesis <run> <person> | approval <run> <person> <candidate-sha> | land <run>   [--target <rag>] [--round N] [--integration <branch>]\n");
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
  render(`${run}-synthesis`, "synthesis", person, wt, branch, base);
} else if (verb === "approval") {
  if (candidate === undefined) {
    process.stderr.write("stage: approval needs the frozen candidate sha\n");
    process.exit(2);
  }
  const candidateSha = must(git(["rev-parse", "--verify", `${candidate}^{commit}`]), "resolve candidate");
  const wt = `${REPO}/.worktrees/dd-${run}-approval${roundSuffix}`;
  const branch = `dd/${run}-approval${roundSuffix}`;
  if (!existsSync(wt)) must(git(["worktree", "add", "-q", wt, "-b", branch, candidateSha]), "worktree add");
  Bun.spawnSync(["mkdir", "-p", `${wt}/dialectic/approval/${run}`]);
  writeCandidateRecord(wt, run, candidateSha);
  const tip = must(git(["rev-parse", "HEAD"], wt), "tip");
  const named = parseCandidate(committedCandidate(wt, run) ?? "");
  const descendant = git(["merge-base", "--is-ancestor", candidateSha, tip], wt).code === 0;
  if (!descendant) {
    process.stderr.write(`stage: approval worktree is at ${tip}, not the frozen candidate ${candidateSha} or its descendant\n`);
    process.exit(1);
  }
  if (named === null || named.sha !== candidateSha) {
    process.stderr.write(`stage: approval worktree candidate record does not name ${candidateSha}\n`);
    process.exit(1);
  }
  process.stdout.write(`${wt}\t${branch}\t${tip}\n`);
  render(`${run}-approval${roundSuffix}`, "approval", person, wt, branch, candidateSha.slice(0, 7), candidateSha, ROUND);
} else if (verb === "land") {
  // Every approval round is a branch dd/<run>-approval[-N]; the verdict that lands is the HIGHEST round's.
  const branchesOut = git(["branch", "--list", `dd/${run}-approval*`]).out.split("\n").map((b) => b.trim().replace(/^[*+] /u, "")).filter(Boolean);
  const rounds = branchesOut.map((b) => ({ branch: b, round: /-approval-(\d+)$/u.test(b) ? Number(b.match(/-approval-(\d+)$/u)![1]) : 1 })).sort((a, b) => a.round - b.round);
  if (rounds.length === 0) {
    process.stderr.write(`stage: no approval branch for ${run}\n`);
    process.exit(1);
  }
  // The verdict that lands is the HIGHEST round's — unless --require-rounds names rounds that must ALL read approve
  // (the continuation rule of 2026-09-09: two fresh approvers against one frozen candidate, both zero blocking).
  const latest = rounds[rounds.length - 1]!;
  const required = REQUIRE_ROUNDS === undefined ? [latest] : REQUIRE_ROUNDS.map((n) => {
    const found = rounds.find((r) => r.round === n);
    if (found === undefined) {
      process.stderr.write(`stage: --require-rounds names round ${n}, which has no branch\n`);
      process.exit(1);
    }
    return found;
  });
  for (const r of required) {
    const approvalWt = `${REPO}/.worktrees/dd-${run}-approval${r.round > 1 ? `-${r.round}` : ""}`;
    const record = `${approvalWt}/dialectic/approval/${run}/approval${r.round > 1 ? `-${r.round}` : ""}.rn`;
    if (!existsSync(record)) {
      process.stderr.write(`stage: no approval record at ${record}\n`);
      process.exit(1);
    }
    const text = readFileSync(record, "utf8");
    if (!/\nverdict: approve\b/u.test(text)) {
      process.stderr.write(`stage: ${record} does not read 'verdict: approve'\n`);
      process.exit(1);
    }
    // X32 (falsified 2026-09-10): a single-run comprehension score is not a measurement, so the gate refuses a
    // record with fewer than three runs — read from the approval worktree, with its own cli.ts, never the root's.
    const comprehension = `${approvalWt}/dialectic/approval/${run}/comprehension.json`;
    if (!existsSync(comprehension)) {
      process.stderr.write(`stage: no comprehension record at ${comprehension}\n`);
      process.exit(1);
    }
    const gate = Bun.spawnSync(["bun", "run", "packages/dialectic-core/src/cli.ts", "approval-check", comprehension, "--min-runs", "3", "--json"], { cwd: approvalWt, stdout: "pipe", stderr: "pipe" });
    if (gate.exitCode !== 0) {
      process.stderr.write(`stage: comprehension gate refused ${comprehension}: ${new TextDecoder().decode(gate.stdout).trim() || new TextDecoder().decode(gate.stderr).trim()}\n`);
      process.exit(1);
    }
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
