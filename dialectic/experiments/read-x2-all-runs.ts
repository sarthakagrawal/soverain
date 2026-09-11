#!/usr/bin/env bun
/**
 * `bun run dialectic/experiments/read-x2-all-runs.ts [--alpha 0.15] [--p0 0.05] [--json]`
 *
 * {<X2's unit is "one prose sequence in a builder's first committed draft;
 * drafts from build-b agents only", pooled across runs. Its shipped reader,
 * read-x2-from-git.ts, hardcodes the branch pattern `dd/soul-<run>-build-b`
 * and so reads five of the nine build-b runs. The instrument is narrower than
 * the registration, which is the same shape X44 registers about the citation
 * resolver. ^decision ^why ^narrower-than-its-registration>}
 *
 * {<This reader takes the registration's own outcome-measurement literally —
 * the oldest commit that ADDS a file under `dialectic/build-b/<run>/`, found
 * with `--diff-filter=A`, which needs no base commit and so works for a run
 * that branched at any time. The old reader is left untouched so its three
 * published readings stay reproducible. ^decision ^append-never-rewrite>}
 */
import { binomialUpperTail, decide, parseRational, toDecimal } from "../../packages/dialectic-core/src/experiment.js";
import { countUnits } from "../../packages/dialectic-core/src/units.js";

const argv = process.argv.slice(2);
function flag(name: string, fallback: string): string {
  const i = argv.indexOf(name);
  return i === -1 ? fallback : argv[i + 1]!;
}
const alpha = flag("--alpha", "0.15");
const p0 = flag("--p0", "0.05");
const minN = Number(flag("--min-n", "40"));
const json = argv.includes("--json");
const repo = flag("--repo", ".");

function git(args: string[]): string {
  const p = Bun.spawnSync(["git", "-C", repo, ...args], { stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${new TextDecoder().decode(p.stderr)}`);
  return new TextDecoder().decode(p.stdout);
}

// Every build-b branch in the ref namespace, and the run directory each one builds.
const branches = git(["branch", "--format=%(refname:short)"]).trim().split("\n")
  .map((b) => b.trim()).filter((b) => b.endsWith("-build-b")).sort();

interface Row { run: string; branch: string; commit: string; path: string; prose: number; violating: number; maxUnits: number; parsed: boolean }
const rows: Row[] = [];
const runsRead: { run: string; branch: string; commit: string; files: number }[] = [];
for (const branch of branches) {
  const run = branch.replace(/^dd\//, "").replace(/-build-b$/, "");
  const dir = `dialectic/build-b/${run}`;
  // The registration's own words: the oldest commit that ADDS a file under the run's build-b directory.
  const adds = git(["log", "--diff-filter=A", "--format=%H", branch, "--", dir]).trim().split("\n").filter(Boolean);
  const first = adds[adds.length - 1];
  if (!first) { process.stderr.write(`${branch}: no commit adds ${dir}\n`); continue; }
  const files = git(["show", "--name-only", "--format=", first]).trim().split("\n")
    .map((f) => f.trim()).filter((f) => f.startsWith(`${dir}/`) && f.endsWith(".rn"));
  runsRead.push({ run, branch, commit: first.slice(0, 7), files: files.length });
  for (const path of files) {
    const source = git(["show", `${first}:${path}`]);
    const outcome = countUnits(source, path);
    if (!outcome.ok) { rows.push({ run, branch, commit: first.slice(0, 7), path, prose: 0, violating: 0, maxUnits: 0, parsed: false }); continue; }
    const prose = outcome.counts.filter((c) => !c.isRecord);
    rows.push({
      run, branch, commit: first.slice(0, 7), path,
      prose: prose.length,
      violating: prose.filter((c) => c.total > 15).length,
      maxUnits: prose.reduce((m, c) => Math.max(m, c.total), 0),
      parsed: true,
    });
  }
}

function read(sample: readonly Row[]) {
  const n = sample.reduce((s, r) => s + r.prose, 0);
  const k = sample.reduce((s, r) => s + r.violating, 0);
  const b = binomialUpperTail(k, n, parseRational(p0));
  return { n, k, p: `${b.p.num}/${b.p.den}`, pDecimal: toDecimal(b.p, 8), decision: decide(b.p, parseRational(alpha), n, minN) };
}
const soulOnly = rows.filter((r) => r.branch.startsWith("dd/soul-"));
const all = read(rows);
const souls = read(soulOnly);
const allNoRecords = read(rows.filter((r) => !r.path.endsWith("/build-record.rn")));
const out = { alpha, p0, minN, branches, runsRead, files: rows.length, unparsed: rows.filter((r) => !r.parsed).length, allRuns: all, soulRunsOnly: souls, allRunsWithoutBuildRecords: allNoRecords, rows };
if (json) process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
else {
  for (const r of runsRead) process.stdout.write(`${r.commit}  ${String(r.files).padStart(3)} files  ${r.branch}\n`);
  for (const r of rows.filter((x) => x.violating > 0)) process.stdout.write(`  OVER ${r.violating} in ${r.path} (max ${r.maxUnits})\n`);
  process.stdout.write(`\nALL RUNS                n=${all.n} k=${all.k} p=${all.pDecimal} alpha ${alpha} -> ${all.decision}\n`);
  process.stdout.write(`SOUL RUNS ONLY          n=${souls.n} k=${souls.k} p=${souls.pDecimal} alpha ${alpha} -> ${souls.decision}   <- what the shipped reader reads\n`);
  process.stdout.write(`ALL RUNS, NO RECORDS    n=${allNoRecords.n} k=${allNoRecords.k} p=${allNoRecords.pDecimal} alpha ${alpha} -> ${allNoRecords.decision}\n`);
}
