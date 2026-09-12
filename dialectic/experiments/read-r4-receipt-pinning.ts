#!/usr/bin/env bun
/**
 * `bun run dialectic/experiments/read-r4-receipt-pinning.ts --root <repo>`
 *
 * {<r4's null, in the tool review's own words: a third party can verify from
 * the receipt alone that a landed run equals its approved candidate. This
 * reads it. A document PINS a commit when the bytes of that document, read
 * with no other file and no repository, yield a full forty-hex object name.
 * A ref name does not pin: refs move. A seven-character abbreviation does not
 * pin: it is a prefix, and a prefix is a search, not a name. ^definition>}
 *
 * {<It reports rather than judges taste: one row per separation receipt and
 * one per candidate file, the count of pinned fields, and the shape each
 * candidate file is written in, so the parser count is measured and not
 * asserted. ^decision>}
 */
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const argv = process.argv.slice(2);
function flag(name: string, fallback?: string): string {
  const i = argv.indexOf(name);
  if (i === -1 || argv[i + 1] === undefined) {
    if (fallback !== undefined) return fallback;
    process.stderr.write(`read-r4: ${name} is required\n`);
    process.exit(2);
  }
  return argv[i + 1]!;
}
const root = flag("--root", process.cwd());
const FULL = /^[0-9a-f]{40}$/u;

function field(text: string, name: string): string | null {
  const line = text.split(/\r?\n/u).find((l) => l.startsWith(`${name}: `));
  return line === undefined ? null : line.slice(name.length + 2).trim();
}

interface ReceiptRow {
  readonly run: string;
  readonly base: string;
  readonly basePinned: boolean;
  readonly branchA: string;
  readonly branchB: string;
  readonly tipsPinned: boolean;
  readonly pinnedFields: number;
}

const receiptsDir = join(root, "dialectic/receipts");
const receipts: ReceiptRow[] = [];
for (const entry of readdirSync(receiptsDir, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const path = join(receiptsDir, entry.name, "separation.rn");
  if (!existsSync(path)) continue;
  const text = readFileSync(path, "utf8");
  const base = field(text, "base") ?? "";
  const branchA = field(text, "branch-a") ?? "";
  const branchB = field(text, "branch-b") ?? "";
  const basePinned = FULL.test(base);
  const tipsPinned = FULL.test(branchA) && FULL.test(branchB);
  receipts.push({
    run: field(text, "run") ?? entry.name,
    base,
    basePinned,
    branchA,
    branchB,
    tipsPinned,
    pinnedFields: (basePinned ? 1 : 0) + (FULL.test(branchA) ? 1 : 0) + (FULL.test(branchB) ? 1 : 0),
  });
}
receipts.sort((a, b) => a.run.localeCompare(b.run));

/** The shape of a candidate file, named by what a parser would have to key on. */
function shapeOf(text: string): string {
  const first = text.split(/\r?\n/u)[0] ?? "";
  if (/^sha: [0-9a-f]{40}$/u.test(first)) return "record-with-sha-field";
  if (first.startsWith("$ git ")) return "shell-transcript";
  if (/^\[[^\]]+\]/u.test(first)) return "git-commit-output";
  return "prose-header";
}

interface CandidateRow {
  readonly run: string;
  readonly shape: string;
  readonly shaField: boolean;
  readonly fullShasAnywhere: number;
  readonly bytes: number;
}

const synthesisDir = join(root, "dialectic/synthesis");
const candidates: CandidateRow[] = [];
for (const entry of readdirSync(synthesisDir, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const path = join(synthesisDir, entry.name, "candidate.txt");
  if (!existsSync(path)) continue;
  const text = readFileSync(path, "utf8");
  const sha = field(text, "sha");
  candidates.push({
    run: entry.name,
    shape: shapeOf(text),
    shaField: sha !== null && FULL.test(sha),
    fullShasAnywhere: new Set(text.match(/\b[0-9a-f]{40}\b/gu) ?? []).size,
    bytes: Buffer.byteLength(text),
  });
}
candidates.sort((a, b) => a.run.localeCompare(b.run));

const shapes = new Set(candidates.map((c) => c.shape));
const receiptsPinned = receipts.filter((r) => r.basePinned && r.tipsPinned).length;
const candidatesPinned = candidates.filter((c) => c.shaField).length;
const falsified = receiptsPinned < receipts.length || candidatesPinned < candidates.length;

const json = argv.includes("--json");
if (json) {
  process.stdout.write(`${JSON.stringify({ schema: "soverain/dialectic-r4-reading@1", receipts, candidates, shapes: [...shapes].sort(), receiptsPinned, receiptsTotal: receipts.length, candidatesPinned, candidatesTotal: candidates.length, parsersNeeded: shapes.size, verdict: falsified ? "FALSIFIED" : "SURVIVES" }, null, 2)}\n`);
} else {
  process.stdout.write(`r4 receipt pinning, root ${root}\n`);
  process.stdout.write(`separation receipts: ${receipts.length}\n`);
  for (const r of receipts) process.stdout.write(`  ${r.run.padEnd(34)} base ${r.base.padEnd(8)} ${r.basePinned ? "pinned" : "NOT-PINNED"}  tips ${r.tipsPinned ? "pinned" : "NOT-PINNED"} (${r.branchA} | ${r.branchB})  ${r.pinnedFields}/3\n`);
  process.stdout.write(`candidate files: ${candidates.length}\n`);
  for (const c of candidates) process.stdout.write(`  ${c.run.padEnd(34)} shape ${c.shape.padEnd(22)} sha-field ${c.shaField ? "yes" : "NO"}  full shas in text ${c.fullShasAnywhere}  ${c.bytes} bytes\n`);
  process.stdout.write(`distinct candidate shapes, one parser each: ${shapes.size} — ${[...shapes].sort().join(", ")}\n`);
  process.stdout.write(`receipts that pin base and both tips: ${receiptsPinned} of ${receipts.length}\n`);
  process.stdout.write(`candidate files with a machine-readable sha field: ${candidatesPinned} of ${candidates.length}\n`);
  process.stdout.write(`r4 null — a third party can verify from the receipt alone that a landed run equals its approved candidate: ${falsified ? "FALSIFIED" : "SURVIVES"}\n`);
}
