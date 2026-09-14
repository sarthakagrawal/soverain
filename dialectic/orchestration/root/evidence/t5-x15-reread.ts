#!/usr/bin/env bun
// t5-x15-reread.ts — the root's independent X15 re-read for T5 (dogfood of `dialectic gate-rate`).
// Registration (dialectic/experiments/X15-gate-approves-by-round.rn): unit "one committed sol review record with a stated verdict, on any
// dd/eng-* branch"; test "Fisher exact on the two-by-two of verdict by round class, first round against every later round", alternative
// one-sided "the approval rate rises with the round" — so the deciding statistic is the LOWER tail on first-round approvals; alpha 0.15; min-n 24.
// Decisions against the verb (packages/dialectic-core/src/gate-rate.ts):
//   D1 refs      : every local branch dd/eng-* (SHARED by registration); one path on several refs is one unit (SHARED); a path whose blob
//                  DIFFERS across refs is reported here
//   D2 unit      : a sol review is identified by its record's model or reviewer field naming gpt-5.6-sol, or by its filename — DIFFERENT:
//                  the verb keys on sol-review*.rn with a numeric suffix and ignores sol-review-r7.rn
//   D3 round     : the filename suffix as the registration says, with -rN read as round N (DIFFERENT for that form); the record's own
//                  round field is reported beside it where present
//   D4 verdict   : the first word of the first `verdict:` field, lowercased (SHARED in effect)
//   D5 statistic : own hypergeometric lower tail (DIFFERENT implementation, SHARED registered statistic); the two-sided p for information
//   D6 exclusion : X15's own engineering (x15-gate-rate) shown in and out — the track's owed ruling on whether those rows are units
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "../../../..");
function git(args: string[], input?: string): Buffer {
  const p = spawnSync("git", ["-C", root, ...args], { input, maxBuffer: 1 << 29 });
  if (p.status !== 0) throw new Error(`git ${args.join(" ")}: ${p.stderr.toString()}`);
  return p.stdout;
}
const gitText = (args: string[]): string => git(args).toString("utf8");

const refs = gitText(["for-each-ref", "--format=%(refname:short)", "refs/heads/dd/eng-*"]).split("\n").map((s) => s.trim()).filter(Boolean).sort();
type Entry = { path: string; id: string; name: string; blobs: Map<string, string[]> };
const entries = new Map<string, Entry>();
for (const ref of refs) {
  for (const line of gitText(["ls-tree", "-r", ref, "--", "dialectic/review"]).split("\n")) {
    const m = /^\d+ blob ([0-9a-f]+)\t(dialectic\/review\/([^/]+)\/([^/]+\.rn))$/u.exec(line);
    if (!m || m[4] === ".keep.rn") continue;
    const e = entries.get(m[2]!) ?? { path: m[2]!, id: m[3]!, name: m[4]!, blobs: new Map<string, string[]>() };
    e.blobs.set(m[1]!, [...(e.blobs.get(m[1]!) ?? []), ref]);
    entries.set(m[2]!, e);
  }
}
const chosen = new Map<string, string>(); // path -> blob
for (const e of entries.values()) {
  const own = [...e.blobs.entries()].find(([, rs]) => rs.includes(`dd/eng-${e.id}`));
  chosen.set(e.path, (own ?? [...e.blobs.entries()][0]!)[0]);
}
const shas = [...new Set(chosen.values())];
const out = git(["cat-file", "--batch"], shas.join("\n") + "\n");
const blobs = new Map<string, string>();
for (let i = 0; i < out.length;) {
  const nl = out.indexOf(10, i); if (nl < 0) break;
  const parts = out.subarray(i, nl).toString("utf8").split(" ");
  if (parts[1] !== "blob") { i = nl + 1; continue; }
  const size = Number(parts[2]); blobs.set(parts[0]!, out.subarray(nl + 1, nl + 1 + size).toString("utf8")); i = nl + 1 + size + 1;
}
function firstRecordFields(text: string): Map<string, string> {
  const f = new Map<string, string>();
  const start = text.indexOf("{<record:"); if (start < 0) return f;
  const end = text.indexOf(">}", start);
  for (const line of text.slice(start, end < 0 ? undefined : end).split("\n").slice(1)) {
    const m = /^([a-z][a-z0-9-]*): (.*)$/u.exec(line); if (m && !f.has(m[1]!)) f.set(m[1]!, m[2]!.trim());
  }
  return f;
}
type Row = { id: string; name: string; refs: number; blobsDistinct: number; solByName: boolean; solByRecord: boolean; roundByName: number | null; roundByNameR: number | null; roundInRecord: string; verdict: string; verdictClass: "approve" | "return" | "other" | "none" };
const rows: Row[] = [];
for (const e of [...entries.values()].sort((a, b) => a.path.localeCompare(b.path))) {
  const text = blobs.get(chosen.get(e.path)!) ?? "";
  const f = firstRecordFields(text);
  const model = f.get("model") ?? ""; const reviewer = f.get("reviewer") ?? f.get("agent") ?? "";
  const solByName = e.name.startsWith("sol-review");
  const solByRecord = /gpt-5\.6-sol/iu.test(model) || /gpt-5\.6-sol/iu.test(reviewer) || /-sol(?:-|$)/u.test(reviewer);
  const mNum = /^sol-review(?:-(\d+))?\.rn$/u.exec(e.name); const mR = /^sol-review-r(\d+)\.rn$/u.exec(e.name);
  const roundByName = mNum ? (mNum[1] === undefined ? 1 : Number(mNum[1])) : null;
  const roundByNameR = roundByName ?? (mR ? Number(mR[1]) : null);
  const roundInRecord = f.get("round") ?? f.get("review-round") ?? f.get("engineering-round") ?? "";
  const verdict = f.get("verdict") ?? "";
  const w = verdict.toLowerCase().split(/[\s—-]+/u)[0] ?? "";
  const verdictClass: Row["verdictClass"] = verdict === "" ? "none" : w.startsWith("approve") ? "approve" : w.startsWith("return") ? "return" : "other";
  rows.push({ id: e.id, name: e.name, refs: [...e.blobs.values()].flat().length, blobsDistinct: e.blobs.size, solByName, solByRecord, roundByName, roundByNameR, roundInRecord, verdict, verdictClass });
}
console.log(`refs ${refs.length}; review files ${rows.length}; files whose blob differs across refs: ${rows.filter((r) => r.blobsDistinct > 1).map((r) => `${r.id}/${r.name}(${r.blobsDistinct})`).join(", ") || "none"}`);
console.log("id | file | refs | sol-by-name | sol-by-record | round(name) | round(name,-rN) | round-in-record | verdict");
for (const r of rows) console.log(`${r.id} | ${r.name} | ${r.refs} | ${r.solByName} | ${r.solByRecord} | ${r.roundByName ?? "-"} | ${r.roundByNameR ?? "-"} | ${r.roundInRecord.slice(0, 30) || "-"} | ${r.verdictClass}${r.verdictClass === "other" ? ` (${r.verdict.slice(0, 40)})` : ""}`);

function choose(n: bigint, k: bigint): bigint { if (k < 0n || k > n) return 0n; if (k > n - k) k = n - k; let r = 1n; for (let j = 1n; j <= k; j++) r = (r * (n - k + j)) / j; return r; }
function gcd(a: bigint, b: bigint): bigint { while (b !== 0n) [a, b] = [b, a % b]; return a; }
const dec = (num: bigint, den: bigint, places = 6): string => { const s = ((num * 10n ** BigInt(places)) / den).toString().padStart(places + 1, "0"); return `${s.slice(0, -places)}.${s.slice(-places)}`; };
// a = first-round approves, b = first-round returns, c = later approves, d = later returns
function lowerTail(a: number, b: number, c: number, d: number): { num: bigint; den: bigint } {
  const A = BigInt(a), N = BigInt(a + b + c + d), K = BigInt(a + c), n = BigInt(a + b);
  const total = choose(N, n); let sum = 0n;
  for (let x = 0n; x <= A; x++) sum += choose(K, x) * choose(N - K, n - x);
  const g = gcd(sum, total); return { num: sum / g, den: total / g };
}
function twoSided(a: number, b: number, c: number, d: number): { num: bigint; den: bigint } {
  const A = BigInt(a), N = BigInt(a + b + c + d), K = BigInt(a + c), n = BigInt(a + b);
  const total = choose(N, n); const w = (x: bigint) => choose(K, x) * choose(N - K, n - x); const obs = w(A);
  let sum = 0n; const lo = n > N - K ? n - (N - K) : 0n, hi = n < K ? n : K;
  for (let x = lo; x <= hi; x++) { const wx = w(x); if (wx <= obs) sum += wx; }
  const g = gcd(sum, total); return { num: sum / g, den: total / g };
}
function table(name: string, sel: Row[], round: (r: Row) => number | null): void {
  const units = sel.filter((r) => round(r) !== null && (r.verdictClass === "approve" || r.verdictClass === "return"));
  const a = units.filter((r) => round(r) === 1 && r.verdictClass === "approve").length, b = units.filter((r) => round(r) === 1 && r.verdictClass === "return").length;
  const c = units.filter((r) => round(r)! > 1 && r.verdictClass === "approve").length, d = units.filter((r) => round(r)! > 1 && r.verdictClass === "return").length;
  const p = lowerTail(a, b, c, d), p2 = twoSided(a, b, c, d); const n = a + b + c + d;
  const decision = n < 24 ? "UNDERPOWERED" : p.num * 20n < 3n * p.den ? "FALSIFIED" : "SURVIVES";
  const byRound = new Map<number, [number, number]>(); for (const r of units) { const k = round(r)!; const t = byRound.get(k) ?? [0, 0]; if (r.verdictClass === "approve") t[0]++; else t[1]++; byRound.set(k, t); }
  console.log(`\n${name}\n  units ${n}; first-round approve ${a} return ${b}; later approve ${c} return ${d}; lower-tail p = ${p.num}/${p.den} = ${dec(p.num, p.den)}; alpha 3/20; ${decision}; two-sided (not registered) ${p2.num}/${p2.den} = ${dec(p2.num, p2.den)}\n  by round: ${[...byRound.entries()].sort((x, y) => x[0] - y[0]).map(([k, [ap, re]]) => `r${k} ${ap}/${re}`).join("  ")}`);
}
table("V0 verb-replica: sol-review*.rn with a numeric suffix, all dd/eng-* refs", rows.filter((r) => r.solByName && r.roundByName !== null), (r) => r.roundByName);
table("V1 D2+D3: sol by record or name, -rN read as round N", rows.filter((r) => r.solByName || r.solByRecord), (r) => r.roundByNameR);
table("V2 = V1 without X15's own engineering (x15-gate-rate) — D6", rows.filter((r) => (r.solByName || r.solByRecord) && r.id !== "x15-gate-rate"), (r) => r.roundByNameR);
console.log(`\nnon-sol review records (not units): ${rows.filter((r) => !r.solByName && !r.solByRecord).map((r) => `${r.id}/${r.name} [${r.verdictClass}]`).join(", ") || "none"}`);
console.log(`sol records without a parsable round: ${rows.filter((r) => (r.solByName || r.solByRecord) && r.roundByNameR === null).map((r) => `${r.id}/${r.name}`).join(", ") || "none"}`);
