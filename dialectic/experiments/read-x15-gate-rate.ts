#!/usr/bin/env bun
/**
 * `bun run dialectic/experiments/read-x15-gate-rate.ts [--alpha 0.15] [--repo .] [--json]`
 *
 * {<X15's outcome is one committed sol review with a stated verdict, and the
 * round is the review file's own suffix — none for one, `-2` for two, `-3`
 * for three. The reviews live on `dd/eng-*` branches that no single worktree
 * carries, so this reader walks every local ref out of the object store, the
 * same domain fix `read-x1-all-refs.ts` makes for X1 and for the same reason.
 * ^decision ^why ^same-outcome-different-domain>}
 *
 * {<THE STATISTIC IS THE REGISTRATION'S, NOT THE TOOL'S. X15's alternative at
 * `dialectic/experiments/X15-gate-approves-by-round.rn:11` is ONE-SIDED — "the
 * approval rate rises with the round" — so the decision is the one-sided lower
 * tail: the probability that round one shows at most the observed approvals,
 * given the margins. This reader decided two-sided until 2026-09-10, and three
 * published readings said SURVIVES where the registered test says FALSIFIED.
 * The two-sided figure is kept as a labelled comparison and cannot decide.
 * ^decision ^why ^registered-statistic>}
 *
 * {<It is a READER and not the engineering. X15 owes a native `dialectic
 * gate-rate` verb built by a luna engineer under review; this script exists so
 * that the reading can be re-taken by a fresh scope before that verb lands,
 * and so the number in the result record is one anybody can recompute.
 * ^invariant ^not-the-engineering>}
 */
import { fisherExact, decide, parseRational, toDecimal } from "../../packages/dialectic-core/src/experiment.js";

/** Exact hypergeometric point mass for `x` first-round approvals, as a bigint ratio. */
function choose(n: number, k: number): bigint {
  if (k < 0 || k > n) return 0n;
  let r = 1n;
  for (let i = 0n; i < BigInt(k); i += 1n) r = (r * (BigInt(n) - i)) / (i + 1n);
  return r;
}
/**
 * {<The one-sided lower tail in the registered alternative's direction: the
 * chance that round one shows AT MOST the observed approvals, given all four
 * margins fixed. Written here rather than taken from experiment.ts, whose
 * `fisherExact` is two-sided and answers a question X15 never registered.
 * ^decision ^one-sided>}
 */
function oneSidedLowerTail(a: number, b: number, c: number, d: number): { num: bigint; den: bigint } {
  const r1 = a + b, r2 = c + d, c1 = a + c, n = a + b + c + d;
  const den = choose(n, c1);
  let num = 0n;
  for (let x = Math.max(0, c1 - r2); x <= a; x += 1) num += choose(r1, x) * choose(r2, c1 - x);
  const g = (p: bigint, q: bigint): bigint => (q === 0n ? p : g(q, p % q));
  const k = g(num < 0n ? -num : num, den) || 1n;
  return { num: num / k, den: den / k };
}

const argv = process.argv.slice(2);
function flag(name: string, fallback: string): string {
  const i = argv.indexOf(name);
  return i === -1 ? fallback : argv[i + 1]!;
}
const alpha = flag("--alpha", "0.15");
const minPerArm = Number(flag("--min-per-arm", "8"));
const repo = flag("--repo", ".");
const json = argv.includes("--json");

function git(args: string[]): string {
  const p = Bun.spawnSync(["git", "-C", repo, ...args], { stdout: "pipe", stderr: "pipe" });
  return p.exitCode === 0 ? new TextDecoder().decode(p.stdout) : "";
}

const refs = git(["branch", "--format=%(refname:short)"]).split("\n").map((s) => s.trim()).filter((s) => s.startsWith("dd/eng-"));
type Row = { id: string; round: number; verdict: string; path: string; ref: string };
const rows: Row[] = [];
for (const ref of refs) {
  const id = ref.slice("dd/eng-".length);
  for (const path of git(["ls-tree", "-r", "--name-only", ref, "--", `dialectic/review/${id}`]).split("\n")) {
    const p = path.trim();
    const m = /\/sol-review(?:-(\d+))?\.rn$/u.exec(p);
    if (m === null) continue;
    const round = m[1] === undefined ? 1 : Number(m[1]);
    const source = git(["show", `${ref}:${p}`]);
    const verdict = /^verdict:\s*(\S+)/mu.exec(source)?.[1] ?? "";
    rows.push({ id, round, verdict, path: p, ref });
  }
}
rows.sort((a, b) => (a.id === b.id ? a.round - b.round : a.id < b.id ? -1 : 1));

const stated = rows.filter((r) => r.verdict === "approve" || r.verdict === "return");
const noVerdict = rows.filter((r) => r.verdict !== "approve" && r.verdict !== "return");
const firstApprove = stated.filter((r) => r.round === 1 && r.verdict === "approve").length;
const firstReturn = stated.filter((r) => r.round === 1 && r.verdict === "return").length;
const laterApprove = stated.filter((r) => r.round > 1 && r.verdict === "approve").length;
const laterReturn = stated.filter((r) => r.round > 1 && r.verdict === "return").length;
const f = fisherExact(firstApprove, firstReturn, laterApprove, laterReturn);
const one = oneSidedLowerTail(firstApprove, firstReturn, laterApprove, laterReturn);
const oneRational = parseRational(`${one.num}/${one.den}`);
const n = Math.min(firstApprove + firstReturn, laterApprove + laterReturn);
const out = {
  unit: "one committed sol review with a stated verdict (X15-gate-approves-by-round)",
  reviews: rows.length,
  withVerdict: stated.length,
  withoutVerdict: noVerdict.map((r) => `${r.ref}:${r.path}`),
  byRound: Object.fromEntries([1, 2, 3, 4].map((k) => [k, {
    approve: stated.filter((r) => r.round === k && r.verdict === "approve").length,
    return: stated.filter((r) => r.round === k && r.verdict === "return").length,
  }])),
  table: f.table,
  tableOrder: "first-round approve, first-round return, later-round approve, later-round return",
  registeredAlternative: "one-sided, X15-gate-approves-by-round.rn:11",
  p: `${one.num}/${one.den}`,
  pDecimal: toDecimal(oneRational, 12),
  alpha,
  minPerArm,
  decision: decide(oneRational, parseRational(alpha), n, minPerArm),
  notRegisteredTwoSided: { p: `${f.p.num}/${f.p.den}`, pDecimal: toDecimal(f.p, 6), role: "labelled comparison only; it cannot decide" },
};
if (json) {
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
} else {
  for (const r of stated) process.stdout.write(`${r.verdict === "approve" ? "APPROVE" : "return "} round ${r.round}  ${r.id}\n`);
  for (const r of noVerdict) process.stdout.write(`(no verdict) round ${r.round}  ${r.id}  ${r.ref}:${r.path}\n`);
  process.stdout.write(`\nX15 READING  table [${f.table.join(",")}]  registered one-sided p = ${one.num}/${one.den} = ${toDecimal(oneRational, 12)}  alpha ${alpha}  ${out.decision}\n`);
  process.stdout.write(`             two-sided ${f.p.num}/${f.p.den} = ${toDecimal(f.p, 6)} is NOT the registered test and does not decide\n`);
  process.stdout.write(`by round: ${JSON.stringify(out.byRound)}\n`);
}
