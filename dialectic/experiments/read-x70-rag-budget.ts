#!/usr/bin/env bun
/**
 * `bun run dialectic/experiments/read-x70-rag-budget.ts --root <repo> [--json]`
 *
 * {<X70's reading. The fifteen-unit law counts a rag as one unit, and some
 * sequences carry rags their author did not choose: renown-agent-logs/README.rn
 * mandates seven on every idea. This asks whether that mandate binds — whether
 * idea sequences sit at the ceiling more often than sequences whose rags their
 * writer picked. It reuses countUnits, the law's own counter, so the numbers
 * here and the numbers `dialectic units` prints are the same numbers. ^decision>}
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { countUnits, FIFTEEN } from "../../packages/dialectic-core/src/units.js";

const argv = process.argv.slice(2);
function flag(name: string, fallback?: string): string {
  const i = argv.indexOf(name);
  if (i === -1 || argv[i + 1] === undefined) {
    if (fallback !== undefined) return fallback;
    process.stderr.write(`read-x70: ${name} is required\n`);
    process.exit(2);
  }
  return argv[i + 1]!;
}
const root = flag("--root", process.cwd());
const DIRS = ["renown-agent-logs", "portraits/observations"];
/** The seven the log schema mandates on an idea; an alternative is mandated three. */
const MANDATED = ["idea", "confidence", "salience", "well-being", "excitement", "drift"];

interface Row { readonly file: string; readonly line: number; readonly rags: number; readonly wordsCount: number; readonly total: number; readonly cls: string }
const rows: Row[] = [];
let unparsed = 0;
for (const dir of DIRS) {
  const base = join(root, dir);
  let entries: string[];
  try { entries = readdirSync(base).filter((f) => f.endsWith(".rn") && f !== "README.rn"); } catch { continue; }
  for (const name of entries) {
    const path = join(base, name);
    const outcome = countUnits(readFileSync(path, "utf8"), `${dir}/${name}`);
    if (!outcome.ok) { unparsed += 1; continue; }
    for (const c of outcome.counts) {
      if (c.isRecord) continue;
      const names = new Set(c.ragNames);
      const cls = names.has("idea") ? "idea (schema mandates seven)"
        : names.has("alt-1") || names.has("alt-2") ? "alternative (schema mandates three)"
        : "free (the writer chose the rags)";
      rows.push({ file: `${dir}/${name}`, line: c.startLine, rags: c.rags, wordsCount: c.words, total: c.total, cls });
    }
  }
}

const classes = ["idea (schema mandates seven)", "alternative (schema mandates three)", "free (the writer chose the rags)"];
interface Summary { readonly cls: string; readonly n: number; readonly meanRags: number; readonly meanWords: number; readonly atCap: number; readonly atCapRate: number; readonly over: number }
const summaries: Summary[] = classes.map((cls) => {
  const rs = rows.filter((r) => r.cls === cls);
  const n = rs.length;
  const atCap = rs.filter((r) => r.total >= FIFTEEN - 1 && r.total <= FIFTEEN).length;
  return {
    cls,
    n,
    meanRags: n === 0 ? 0 : rs.reduce((s, r) => s + r.rags, 0) / n,
    meanWords: n === 0 ? 0 : rs.reduce((s, r) => s + r.wordsCount, 0) / n,
    atCap,
    atCapRate: n === 0 ? 0 : atCap / n,
    over: rs.filter((r) => r.total > FIFTEEN).length,
  };
});

if (argv.includes("--json")) {
  process.stdout.write(`${JSON.stringify({ schema: "soverain/dialectic-x70-reading@1", root, files: new Set(rows.map((r) => r.file)).size, unparsed, sequences: rows.length, summaries, mandatedRags: MANDATED }, null, 2)}\n`);
} else {
  process.stdout.write(`X70 rag budget, root ${root}\n`);
  process.stdout.write(`files read ${new Set(rows.map((r) => r.file)).size}, prose sequences ${rows.length}, files the parser refused ${unparsed}\n`);
  for (const s of summaries) {
    process.stdout.write(`  ${s.cls.padEnd(38)} n ${String(s.n).padStart(5)}  mean rags ${s.meanRags.toFixed(2)}  mean words ${s.meanWords.toFixed(2)}  at the cap (14 or 15) ${s.atCap} = ${(s.atCapRate * 100).toFixed(1)}%  over ${s.over}\n`);
  }
  const idea = summaries[0]!, free = summaries[2]!;
  process.stdout.write(`X70 null — a schema-mandated rag set does not press its sequences against the cap more than a chosen one: ${idea.atCapRate > free.atCapRate ? "candidate for falsification, read the exact test" : "not exhibited here"}\n`);
}
