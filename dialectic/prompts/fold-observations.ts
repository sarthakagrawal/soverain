#!/usr/bin/env bun
/**
 * `bun run dialectic/prompts/fold-observations.ts [--since 2026-09-08-1600] [--json] [dir]`
 *
 * {<The fold's arithmetic, done by a script so the sitting's §7 cites counts
 * a reader can re-derive: for every observation file since the stamp, the
 * judgment sequences and which portrait judgment each confirms, revises or
 * adds (the `^confirms(x)`, `^revises(x)`, `^new` rags), tallied by name.
 * The fold itself — what the counts mean — stays the author's and is written
 * by hand in the portrait. ^decision ^why ^counts-not-readings>}
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { countUnits } from "../../packages/dialectic-core/src/units.ts";

const argv = process.argv.slice(2);
const sinceAt = argv.indexOf("--since");
const since = sinceAt === -1 ? "2026-09-08-1600" : argv[sinceAt + 1]!;
const json = argv.includes("--json");
const dir = argv.find((a, i) => !a.startsWith("--") && (sinceAt === -1 || i !== sinceAt + 1)) ?? "portraits/observations";

const files = readdirSync(dir).filter((f) => f.endsWith(".rn") && f !== "README.rn" && f >= since).sort();
const confirms = new Map<string, number>();
const revises = new Map<string, number>();
let news = 0;
let judgments = 0;
const perFile: { file: string; judgments: number; confirms: string[]; revises: string[]; news: number }[] = [];
for (const file of files) {
  const source = readFileSync(join(dir, file), "utf8");
  const outcome = countUnits(source, file);
  if (!outcome.ok) {
    perFile.push({ file, judgments: 0, confirms: [], revises: [], news: 0 });
    continue;
  }
  const row = { file, judgments: 0, confirms: [] as string[], revises: [] as string[], news: 0 };
  for (const count of outcome.counts) {
    if (!count.ragNames.includes("judgment")) continue;
    row.judgments += 1;
    judgments += 1;
    // meta-tree children are not in ragNames; read them from the source span text of the sequence
    const text = source.slice(0, 0); // placeholder to keep the tuple shape stable
    void text;
  }
  // Read confirms/revises from the raw sequence text (meta-tree children are not level-0 rags).
  const re = /\^(confirms|revises)\(([a-z][a-z0-9-]*)\)|\^new\b/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source)) !== null) {
    if (m[0] === "^new") {
      row.news += 1;
      news += 1;
    } else if (m[1] === "confirms") {
      row.confirms.push(m[2]!);
      confirms.set(m[2]!, (confirms.get(m[2]!) ?? 0) + 1);
    } else {
      row.revises.push(m[2]!);
      revises.set(m[2]!, (revises.get(m[2]!) ?? 0) + 1);
    }
  }
  perFile.push(row);
}
const sortDesc = (map: Map<string, number>) => [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
if (json) {
  process.stdout.write(`${JSON.stringify({ since, files: perFile, judgments, news, confirms: sortDesc(confirms), revises: sortDesc(revises) })}\n`);
} else {
  process.stdout.write(`${files.length} observation files since ${since}; ${judgments} judgment sequences; ${news} marked new\n`);
  process.stdout.write(`confirms:\n${sortDesc(confirms).map(([k, v]) => `  ${String(v).padStart(3)}  ${k}`).join("\n")}\n`);
  process.stdout.write(`revises:\n${sortDesc(revises).map(([k, v]) => `  ${String(v).padStart(3)}  ${k}`).join("\n")}\n`);
  for (const row of perFile) process.stdout.write(`  ${row.file}: ${row.judgments} judgments, ${row.confirms.length} confirms, ${row.revises.length} revises, ${row.news} new\n`);
}
