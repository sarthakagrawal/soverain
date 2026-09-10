#!/usr/bin/env bun
/**
 * `bun run dialectic/experiments/read-x12.ts [--alpha 0.15]` — the pre-registered read of X12-packet-omits-title.
 *
 * {<Reads the four receipts under dialectic/experiments/results/x12/ (lincoln and rags, each under the prose
 * and the headed packet), builds the 2x2 table packet-form x correct over ADMITTED items only, and computes the
 * two-sided Fisher exact p as an exact rational with the package's own arithmetic. The decision rule is the
 * registration's: FALSIFIED below alpha, SURVIVES otherwise, UNDERPOWERED under twenty items per arm. It prints
 * the table and writes nothing; the record that carries the read is written by hand from its output. ^decision ^why>}
 */
import { readFileSync, existsSync } from "node:fs";

import { decide, fisherExact, parseRational, toDecimal } from "../../packages/dialectic-core/src/experiment.js";

const argv = process.argv.slice(2);
const alphaAt = argv.indexOf("--alpha");
const alpha = parseRational(alphaAt === -1 ? "0.15" : argv[alphaAt + 1]!);
const dir = "dialectic/experiments/results/x12";
type Item = { readonly correct: boolean; readonly admitted: boolean | null; readonly error: string | null; readonly file: string };
function items(path: string): Item[] {
  if (!existsSync(path)) throw new Error(`missing receipt ${path}`);
  const parsed = JSON.parse(readFileSync(path, "utf8")) as { results?: Item[] } | Item[];
  return Array.isArray(parsed) ? parsed : (parsed.results ?? []);
}
const table = { prose: { correct: 0, wrong: 0, excluded: 0 }, headed: { correct: 0, wrong: 0, excluded: 0 } };
for (const corpus of ["lincoln", "rags"]) {
  for (const mode of ["prose", "headed"] as const) {
    for (const item of items(`${dir}/${corpus}-${mode}.json`)) {
      if (item.admitted === false || item.error !== null) { table[mode].excluded += 1; continue; }
      if (item.correct) table[mode].correct += 1; else table[mode].wrong += 1;
    }
  }
}
// Fisher over [prose correct, prose wrong; headed correct, headed wrong].
const fisher = fisherExact(table.prose.correct, table.prose.wrong, table.headed.correct, table.headed.wrong);
const p = fisher.p;
const nProse = table.prose.correct + table.prose.wrong;
const nHeaded = table.headed.correct + table.headed.wrong;
const decision = decide(p, alpha, Math.min(nProse, nHeaded), 20);
console.log(JSON.stringify({ experiment: "X12-packet-omits-title", table, fisherTable: fisher.table, p: `${p.num}/${p.den}`, pDecimal: toDecimal(p, 6), alpha: toDecimal(alpha, 2), minN: 20, decision }, null, 2));
