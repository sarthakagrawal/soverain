#!/usr/bin/env bun
/**
 * read-x67-reader-coverage.ts — X67, whether the landed X1 reader carries every
 * non-void assignment id the ledger holds, and whether it names what it drops.
 *
 * {<The verb's own summary cannot answer this, because a reader that drops a
 * record silently reports the total it read and not the total it was given.
 * So this script counts the ledger by sequence and by agent LINE — a fused
 * record carries two ids in one sequence — and compares that set against the
 * agent field of every row the verb emits under --json. ^decision ^why>}
 *
 * usage: bun run dialectic/experiments/read-x67-reader-coverage.ts [--root <repo>] [--in-flight <a,b>]
 * exit 0 always; the reading is the output.
 */
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const argv = process.argv.slice(2);
function flag(name: string, fallback: string): string {
  const i = argv.indexOf(name);
  return i === -1 || argv[i + 1] === undefined ? fallback : argv[i + 1]!;
}
const root = flag("--root", process.cwd());
const inFlight = flag("--in-flight", "");

const ledgerPath = `${root}/dialectic/experiments/X1-assignments.rn`;
const ledger = readFileSync(ledgerPath, "utf8");

/** Every `{<record: assignment … ^assignment…>}` sequence, void and repair records excluded by the opener. */
const sequences = [...ledger.matchAll(/\{<record: assignment\n[\s\S]*?\^assignment[^\n]*>\}/gu)].map((m) => m[0]!);
/** Every agent LINE inside those sequences: a fused record contributes two. */
const idLines: string[] = [];
for (const sequence of sequences) for (const m of sequence.matchAll(/^agent: (.+)$/gmu)) idLines.push(m[1]!.trim());
const voided = new Set([...ledger.matchAll(/record: assignment-void\n(?:[^\n]*\n)*?agent: ([^\n]+)/gu)].map((m) => m[1]!.trim()));
const ledgerIds = [...new Set(idLines)].filter((id) => !voided.has(id));

/** What the landed parser's own regex matches, run here on the same bytes. */
const parserRe = /agent: ([^\n]+)\narm: ([AB])\nfirst-byte: \d+\nwave: ([^\n]+)/gu;
const parserMatches: string[] = [];
let m: RegExpExecArray | null;
while ((m = parserRe.exec(ledger)) !== null) parserMatches.push(m[1]!.trim());

const args = ["run", `${root}/packages/dialectic-core/src/cli.ts`, "experiment", "X1", "--root", root, "--json"];
if (inFlight !== "") args.push("--in-flight", inFlight);
const run = spawnSync("bun", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
if (run.status !== 0) {
  process.stdout.write(`X67 — the verb exited ${run.status}: ${(run.stderr ?? "").trim().slice(0, 400)}\n`);
  process.exit(0);
}
const reading = JSON.parse(run.stdout) as { rows: { agent: string }[]; droppedDuplicateRows: number; table: number[] };
const verbIds = new Set(reading.rows.map((row) => row.agent));

const uncarried = ledgerIds.filter((id) => !verbIds.has(id));
const unknown = [...verbIds].filter((id) => !ledgerIds.includes(id));
/** Does the verb's own output name what it dropped? Its only such field is the duplicate count. */
const namesWhatItDropped = /unparsed|unread|could not read|dropped records/iu.test(run.stdout);

process.stdout.write(
  [
    `X67 reader coverage, root ${root}`,
    `ledger: ${sequences.length} assignment sequences, ${idLines.length} agent lines, ${new Set(idLines).size} distinct, ${voided.size} voided, ${ledgerIds.length} distinct non-void`,
    `landed parser regex on the same bytes: ${parserMatches.length} matches, ${new Set(parserMatches).size} distinct`,
    `verb rows: ${reading.rows.length}, distinct ${verbIds.size}, duplicate rows dropped ${reading.droppedDuplicateRows}, table ${JSON.stringify(reading.table)}`,
    `in ledger and not in the verb (${uncarried.length}): ${uncarried.join(", ") || "none"}`,
    `in the verb and not in the ledger (${unknown.length}): ${unknown.join(", ") || "none"}`,
    `the verb names what it could not read: ${namesWhatItDropped ? "yes" : "no"}`,
    `X67 null — carries every non-void id, or names each record it cannot read: ${uncarried.length === 0 || namesWhatItDropped ? "SURVIVES" : "FALSIFIED"}`,
  ].join("\n") + "\n",
);
