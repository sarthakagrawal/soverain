#!/usr/bin/env bun
/**
 * `bun run dialectic/experiments/read-x2-from-git.ts [--base ad5dcf7] [--alpha 0.15] [--p0 0.05] [--json]`
 *
 * {<X2's outcome-measurement names the first commit of each build-b branch and
 * the `.rn` files under `dialectic/` that commit added. This reader takes those
 * blobs out of the object store instead of exporting them to a directory, so
 * the reading needs no scratch tree and a later scope re-runs it with one
 * command. ^decision ^why ^no-export-no-excursion>}
 *
 * {<The root orchestrator's first reading dropped every `build-record.rn`. The
 * registration does not name that exclusion, so this reader computes the test
 * both ways and prints both; where the decision is the same, the exclusion was
 * immaterial and the record says so. ^invariant ^both-ways>}
 */
import { binomialUpperTail, decide, parseRational, toDecimal } from "../../packages/dialectic-core/src/experiment.js";
import { countUnits } from "../../packages/dialectic-core/src/units.js";

const argv = process.argv.slice(2);
function flag(name: string, fallback: string): string {
  const i = argv.indexOf(name);
  return i === -1 ? fallback : argv[i + 1]!;
}
const base = flag("--base", "ad5dcf7");
const alpha = flag("--alpha", "0.15");
const p0 = flag("--p0", "0.05");
const minN = Number(flag("--min-n", "40"));
const json = argv.includes("--json");
const repo = flag("--repo", ".");
const runs = flag("--runs", "gandhi,dennett,berners-lee,buterin,lincoln").split(",");

function git(args: string[]): string {
  const p = Bun.spawnSync(["git", "-C", repo, ...args], { stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${new TextDecoder().decode(p.stderr)}`);
  return new TextDecoder().decode(p.stdout);
}

interface Row { run: string; commit: string; path: string; prose: number; violating: number; maxUnits: number; parsed: boolean }
const rows: Row[] = [];
for (const run of runs) {
  const branch = `dd/soul-${run}-build-b`;
  const first = git(["log", "--reverse", "--format=%H", `${base}..${branch}`]).trim().split("\n")[0];
  if (!first) { process.stderr.write(`${branch}: no commits after ${base}\n`); continue; }
  const files = git(["show", "--name-only", "--format=", first]).trim().split("\n")
    .map((f) => f.trim()).filter((f) => f.startsWith("dialectic/") && f.endsWith(".rn"));
  for (const path of files) {
    const source = git(["show", `${first}:${path}`]);
    const outcome = countUnits(source, path);
    if (!outcome.ok) { rows.push({ run, commit: first.slice(0, 7), path, prose: 0, violating: 0, maxUnits: 0, parsed: false }); continue; }
    const prose = outcome.counts.filter((c) => !c.isRecord);
    rows.push({
      run, commit: first.slice(0, 7), path,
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
const withRecords = read(rows);
const withoutRecords = read(rows.filter((r) => !r.path.endsWith("/build-record.rn")));
const out = { base, alpha, p0, minN, files: rows.length, unparsed: rows.filter((r) => !r.parsed).length, withBuildRecords: withRecords, withoutBuildRecords: withoutRecords, rows };
if (json) process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
else {
  for (const r of rows) process.stdout.write(`${r.commit} ${String(r.prose).padStart(3)} prose ${String(r.violating).padStart(2)} over  max ${String(r.maxUnits).padStart(3)}  ${r.path}\n`);
  process.stdout.write(`\nWITH build-record.rn    n=${withRecords.n} k=${withRecords.k} p=${withRecords.p} = ${withRecords.pDecimal} alpha ${alpha} -> ${withRecords.decision}\n`);
  process.stdout.write(`WITHOUT build-record.rn n=${withoutRecords.n} k=${withoutRecords.k} p=${withoutRecords.p} = ${withoutRecords.pDecimal} alpha ${alpha} -> ${withoutRecords.decision}\n`);
}
