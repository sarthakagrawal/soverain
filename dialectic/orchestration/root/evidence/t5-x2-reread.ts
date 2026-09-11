#!/usr/bin/env bun
// t5-x2-reread.ts — the root's independent X2 re-read for T5 (dogfood of the landed verb `dialectic experiment X2` and of the law's counter).
// Registration (dialectic/experiments/X2-law-without-checker.rn): unit = one prose sequence in a build-b builder's FIRST committed draft,
// before any `dialectic units` run is recorded in the build record; test = exact binomial P(X >= k | N, 1/20), one-sided; alpha 0.15; min-n 40.
// Decisions against the landed verb (readX2 over caller-supplied files) and the track's read-x2-all-runs.ts:
//   D1 sample    : every local branch dd/*-build-b; the oldest commit that ADDS a file under dialectic/build-b/<run>/ (the registration's words)
//                  — SHARED with the track's all-runs reader; the verb reads whatever files it is handed (its shipped caller read five soul runs)
//   D2 files     : the .rn files that commit adds UNDER the run's own directory — DIFFERENT from the track (every file the commit adds)
//   D3 exclusion : a run is EXCLUDED when its first commit's build record records a `dialectic units` run (the checker ran before the commit
//                  that exists), or when the pre-commit hook that runs the checker is an ancestor of that commit (the hook could have filtered
//                  the draft) — DIFFERENT from both readers, which exclude nothing
//   D4 counter   : an independent counter written from rags/README.rn's units rule, compared sequence by sequence with countUnits
//   D5 statistic : own exact binomial upper tail in BigInt rationals — the registered test, a different implementation
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { countUnits } from "../../../../packages/dialectic-core/src/units.ts";

const root = resolve(import.meta.dir, "../../../..");
const hookSha = (process.argv[2] ?? "").trim();
function git(args: string[]): string {
  const p = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: 1 << 28 });
  if (p.status !== 0) throw new Error(`git ${args.join(" ")}: ${p.stderr}`);
  return p.stdout;
}
function gitOk(args: string[]): boolean { return spawnSync("git", ["-C", root, ...args]).status === 0; }

// ---- D4: the counter, from the rule's words ----
// "every whitespace-delimited token of S's own prose that contains a letter or a digit; a token that is only punctuation is not a word;
//  every level-0 rag written directly on S, a meta-tree adding nothing beyond its occurrence; every nested subsequence whose parent is S,
//  one unit whatever it contains; words inside a nested subsequence belong to it, not to S." Exempt: "a record sequence is one whose text
//  begins with record:" — nothing else.
type Seq = { start: number; end: number; line: number; depth: number; text: string; children: Seq[]; isRecord: boolean };
function parseSequences(src: string): Seq[] {
  const all: Seq[] = []; const stack: Seq[] = []; let line = 1;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "\n") line++;
    if (c === "{" && src[i + 1] === "<") {
      const s: Seq = { start: i + 2, end: -1, line, depth: stack.length, text: "", children: [], isRecord: false };
      if (stack.length > 0) stack[stack.length - 1]!.children.push(s);
      stack.push(s); all.push(s); i++; continue;
    }
    if (c === ">" && src[i + 1] === "}" && stack.length > 0) {
      const s = stack.pop()!; s.end = i; s.text = src.slice(s.start, s.end); s.isRecord = s.text.trimStart().startsWith("record:"); i++; continue;
    }
  }
  return all.filter((s) => s.end >= 0);
}
const RAG = /\^[A-Za-z][A-Za-z0-9_-]*(?:\[[^\]\n]*\])?(?:\((?:[^()\n]|\([^()\n]*\))*\))?/gu;
type Units = { words: number; rags: number; subs: number; total: number };
function unitsOf(s: Seq): Units {
  let own = ""; let cursor = s.start;
  for (const ch of s.children) { own += " " + s.text.slice(cursor - s.start, ch.start - 2 - s.start) + " "; cursor = ch.end + 2; }
  own += s.text.slice(cursor - s.start);
  const rags = (own.match(RAG) ?? []).length;
  const prose = own.replace(RAG, " ");
  const words = prose.split(/\s+/u).filter((t) => t.length > 0 && /[\p{L}\p{N}]/u.test(t)).length;
  return { words, rags, subs: s.children.length, total: words + rags + s.children.length };
}

// ---- D5: the statistic ----
function choose(n: bigint, k: bigint): bigint { if (k < 0n || k > n) return 0n; if (k > n - k) k = n - k; let r = 1n; for (let j = 1n; j <= k; j++) r = (r * (n - k + j)) / j; return r; }
function gcd(a: bigint, b: bigint): bigint { while (b !== 0n) [a, b] = [b, a % b]; return a; }
function upperTail(k: number, n: number): { num: bigint; den: bigint } {
  const N = BigInt(n); let num = 0n;
  for (let x = BigInt(k); x <= N; x++) num += choose(N, x) * 19n ** (N - x);
  const den = 20n ** N; const g = gcd(num, den); return { num: num / g, den: den / g };
}
const dec = (num: bigint, den: bigint, places: number): string => { const s = ((num * 10n ** BigInt(places)) / den).toString().padStart(places + 1, "0"); return `${s.slice(0, -places)}.${s.slice(-places)}`; };
const sci = (num: bigint, den: bigint): string => { if (num === 0n) return "0"; let e = 0; let scaled = num * 10n ** 30n / den; while (scaled >= 10n ** 31n) { scaled /= 10n; e++; } const digits = scaled.toString(); return `${digits[0]}.${digits.slice(1, 7)}e${digits.length - 31 + e}`; };
const decide = (p: { num: bigint; den: bigint }, n: number): string => n < 40 ? "UNDERPOWERED" : p.num * 20n < 3n * p.den ? "FALSIFIED" : "SURVIVES";

// ---- D1–D3: the sample ----
type Row = { run: string; commit: string; date: string; files: number; n: number; k: number; nLaw: number; kLaw: number; disagree: string[]; overMine: string[]; overLaw: string[]; checksRun: string; checkerBefore: boolean; hookEra: boolean };
const rows: Row[] = [];
const branches = git(["for-each-ref", "--format=%(refname:short)", "refs/heads/dd/*-build-b"]).split("\n").map((s) => s.trim()).filter(Boolean).sort();
for (const branch of branches) {
  const run = branch.replace(/^dd\//u, "").replace(/-build-b$/u, "");
  const dir = `dialectic/build-b/${run}`;
  const adds = git(["log", "--diff-filter=A", "--format=%H", branch, "--", dir]).trim().split("\n").filter(Boolean);
  const first = adds[adds.length - 1];
  if (first === undefined) { console.log(`${branch}: no commit adds ${dir}`); continue; }
  const date = git(["log", "-1", "--format=%cI", first]).trim();
  const files = git(["show", "--name-only", "--format=", "--diff-filter=A", first]).trim().split("\n").map((s) => s.trim()).filter((f) => f.startsWith(dir + "/") && f.endsWith(".rn"));
  const br = spawnSync("git", ["-C", root, "show", `${first}:${dir}/build-record.rn`], { encoding: "utf8" });
  const checksRun = br.status === 0 ? (/^checks-run: (.*)$/mu.exec(br.stdout)?.[1] ?? "") : "";
  const checkerBefore = /dialectic units/u.test(checksRun);
  const hookEra = hookSha !== "" && gitOk(["merge-base", "--is-ancestor", hookSha, first]);
  const row: Row = { run, commit: first.slice(0, 7), date, files: files.length, n: 0, k: 0, nLaw: 0, kLaw: 0, disagree: [], overMine: [], overLaw: [], checksRun, checkerBefore, hookEra };
  for (const f of files) {
    const src = git(["show", `${first}:${f}`]);
    const mine = parseSequences(src).filter((s) => !s.isRecord).map((s) => ({ key: `${s.line}:${s.depth}`, u: unitsOf(s) }));
    row.n += mine.length; row.k += mine.filter((m) => m.u.total > 15).length;
    for (const m of mine) if (m.u.total > 15) row.overMine.push(`${f}:${m.key} ${m.u.total}`);
    const law = countUnits(src, f);
    if (!law.ok) { row.disagree.push(`${f}: countUnits cannot parse (${law.diagnostics.length} diagnostics)`); continue; }
    const lawProse = law.counts.filter((c) => !c.isRecord);
    row.nLaw += lawProse.length; row.kLaw += lawProse.filter((c) => c.total > 15).length;
    for (const c of lawProse) if (c.total > 15) row.overLaw.push(`${f}:seq${lawProse.indexOf(c)}:${c.depth} ${c.total}`);
    // Alignment by document order: both walks visit prose sequences in the order they open (countUnits carries no line field).
    for (let i = 0; i < Math.min(mine.length, lawProse.length); i++) {
      const m = mine[i]!, c = lawProse[i]!;
      if (c.total !== m.u.total || c.depth !== m.key.split(":")[1] as unknown as number && c.depth !== Number(m.key.split(":")[1])) row.disagree.push(`${f}:${m.key} mine=${m.u.total} (${m.u.words}w ${m.u.rags}r ${m.u.subs}s) law=${c.total} (${c.words}w ${c.rags}r ${c.subsequences}s) depth-law=${c.depth}`);
    }
    if (lawProse.length !== mine.length) row.disagree.push(`${f}: sequence count mine=${mine.length} law=${lawProse.length}`);
  }
  rows.push(row);
}
console.log("run | first-add commit | date | files | mine n/k | law n/k | checker-before-commit | hook-ancestor");
for (const r of rows) console.log(`${r.run} | ${r.commit} | ${r.date} | ${r.files} | ${r.n}/${r.k} | ${r.nLaw}/${r.kLaw} | ${r.checkerBefore} | ${r.hookEra}`);
const disagreements = rows.flatMap((r) => r.disagree);
console.log(`\ndisagreements between the two counters: ${disagreements.length}`);
for (const d of disagreements.slice(0, 40)) console.log("  " + d);
console.log(`\nover-fifteen by the independent counter: ${rows.flatMap((r) => r.overMine).join("; ") || "none"}`);
console.log(`over-fifteen by the law's counter:       ${rows.flatMap((r) => r.overLaw).join("; ") || "none"}`);
for (const r of rows) if (r.checkerBefore || r.hookEra) console.log(`excluded-or-flagged ${r.run}: checks-run="${r.checksRun.slice(0, 160)}" hook-ancestor=${r.hookEra}`);
function pooled(name: string, sel: Row[], useLaw: boolean): void {
  const n = sel.reduce((s, r) => s + (useLaw ? r.nLaw : r.n), 0), k = sel.reduce((s, r) => s + (useLaw ? r.kLaw : r.k), 0);
  const p = upperTail(k, n);
  console.log(`${name}: runs ${sel.length}, n ${n}, k ${k}, p = P(X>=${k} | ${n}, 1/20) = ${dec(p.num, p.den, 8)} (1 - p = ${sci(p.den - p.num, p.den)}); alpha 3/20; ${decide(p, n)}`);
}
console.log("");
pooled("V-souls  (five soul runs, law counter — replicates the shipped caller's slice)", rows.filter((r) => r.run.startsWith("soul-")), true);
pooled("V-all    (nine runs, law counter — replicates the track's all-runs reader)", rows, true);
pooled("V-all-mine (nine runs, independent counter)", rows, false);
pooled("V-clean  (runs whose first commit no checker and no hook could have filtered, independent counter) — the root's reading", rows.filter((r) => !r.checkerBefore && !r.hookEra), false);
