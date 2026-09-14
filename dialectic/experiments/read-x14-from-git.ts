#!/usr/bin/env bun
/**
 * `bun run dialectic/experiments/read-x14-from-git.ts [--alpha 0.15] [--p0 0.05] [--json]`
 *
 * {<X14 asks whether the fifteen-unit law survives a change of author model.
 * Its unit is one prose sequence in the first commit a wave-two engineer makes
 * that is not the orchestrator's seed. This reader finds every dd/eng-* branch
 * of wave two, takes the first commit after the seed, counts the prose
 * sequences of every .rn that commit added or changed, and puts k of N to the
 * same exact binomial X2 used, at the same 5 percent, so the two readings are
 * comparable. ^decision ^why ^same-statistic-different-population>}
 *
 * {<Nothing here widens X2. X2's sample is the build-b first drafts and closed
 * with those branches; this is a second population under its own registration.
 * ^invariant ^narrow>}
 */
import { countUnits } from "../../packages/dialectic-core/src/units.js";
import { binomialUpperTail, decide, parseRational, toDecimal } from "../../packages/dialectic-core/src/experiment.js";

const argv = process.argv.slice(2);
const flag = (n: string, d: string) => { const i = argv.indexOf(n); return i === -1 ? d : argv[i + 1]!; };
const alpha = flag("--alpha", "0.15");
const p0 = flag("--p0", "1/20");
const json = argv.includes("--json");
const repo = flag("--repo", "/Users/atlantic-01/dev/soverain2/.worktrees/dd-orch-buterin");
const trunk = flag("--trunk", "dd/orch-experiments");

function git(args: string[]): string {
  const p = Bun.spawnSync(["git", "-C", repo, ...args], { stdout: "pipe", stderr: "pipe" });
  return p.exitCode === 0 ? new TextDecoder().decode(p.stdout) : "";
}

const branches = git(["branch", "--format=%(refname:short)"]).split("\n").map((s) => s.trim())
  .filter((b) => b.startsWith("dd/eng-"))
  .filter((b) => b !== "dd/eng-x3-scope-render" && b !== "dd/eng-x12-packet-title" && b !== "dd/eng-x13-law-in-the-hook");

type Row = { branch: string; commit: string; files: number; sequences: number; violations: number; over: string[] };
const rows: Row[] = [];
for (const branch of branches) {
  // the seed commit is the orchestrator's; the engineer's first draft is the next commit on the branch
  // only the branch's OWN commits: reachable from the eng branch, not from the track's branch it was cut from
  const log = git(["log", "--format=%H %s", branch, "--not", trunk, "--", "dialectic/engineering"]).split("\n").filter(Boolean);
  const engineerCommits = log.filter((l) => !l.includes("seed the report file"));
  if (engineerCommits.length === 0) continue;
  const first = engineerCommits[engineerCommits.length - 1]!.split(" ")[0]!;
  const changed = git(["show", "--name-only", "--format=", first]).split("\n").map((s) => s.trim()).filter((p) => p.endsWith(".rn"));
  let sequences = 0, violations = 0; const over: string[] = [];
  for (const path of changed) {
    const source = git(["show", `${first}:${path}`]);
    if (source === "") continue;
    const r = countUnits(source, path);
    if (!r.ok) continue;
    sequences += r.counts.filter((c) => !c.isRecord).length;
    for (const d of r.violations) { violations += 1; over.push(`${path}:${d.line}`); }
  }
  rows.push({ branch, commit: first, files: changed.length, sequences, violations, over });
}
const N = rows.reduce((a, r) => a + r.sequences, 0);
const k = rows.reduce((a, r) => a + r.violations, 0);
const p = binomialUpperTail(k, N, parseRational(p0)).p;
const out = {
  experiment: "X14-law-across-models",
  population: "gpt-5.6-luna wave-two engineers of the experiments track",
  branches: rows.map((r) => `${r.branch} ${r.commit.slice(0, 7)} ${r.violations}/${r.sequences}`),
  violations: rows.flatMap((r) => r.over),
  n: N, k,
  p0, p: `${p.num}/${p.den}`, pDecimal: toDecimal(p, 8),
  rate: N === 0 ? null : (k / N).toFixed(4),
  alpha,
  x2Comparison: { n: 906, k: 3, rate: "0.0033", decision: "SURVIVES" },
  decision: N < 40 ? "UNDERPOWERED — the registration asks for 40 prose sequences" : decide(p, parseRational(alpha), N, 40),
};
if (json) process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
else {
  for (const r of rows) process.stdout.write(`${r.branch.padEnd(34)} ${r.commit.slice(0, 7)}  ${r.violations} over 15 of ${r.sequences} prose sequences (${r.files} .rn)\n`);
  process.stdout.write(`X14  k=${k} N=${N}  rate ${out.rate}  p = ${out.p} = ${out.pDecimal}  alpha ${alpha}  ${out.decision}\n`);
  process.stdout.write(`X2   k=3 N=906     rate 0.0033                                        SURVIVES\n`);
}
