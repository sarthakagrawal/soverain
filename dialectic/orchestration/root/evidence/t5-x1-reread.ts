#!/usr/bin/env bun
// t5-x1-reread.ts — the root's independent X1 re-read for T5 (dogfood of the landed verb `dialectic experiment X1`).
// Decisions that DIFFER from packages/dialectic-core/src/readings.ts readX1 (the landed verb):
//   D1 ledger    : union of the integration ledger and dd/orch-experiments' ledger, by agent id   (verb: integration only)
//   D2 identity  : a standing file is the agent's when its first record's header names the id exactly
//                  (fields session/agent/principal/id…, tokens split on commas, pipes, brackets, whitespace),
//                  falling back to the filename suffix                                              (verb: filename suffix only)
//   D3 statistic : own hypergeometric sum over a common denominator; same registered test          (verb: fisherExact)
//   D4 in-flight : agents alive at read time are excluded as not-yet-observed units                 (verb: none)
// SHARED with the verb: record-block field parse; void semantics; compliance = both files found AND parse as renown
// (countUnits ok); alpha 0.15; FALSIFIED iff p < alpha; UNDERPOWERED iff an arm has fewer than 8 units.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { countUnits } from "../../../../packages/dialectic-core/src/units.ts";

const root = resolve(import.meta.dir, "../../../..");
const TRACK_REF = "dd/orch-experiments";
const inFlight = new Set((process.argv[2] ?? "").split(",").map((s) => s.trim()).filter(Boolean));
const hypotheticalVoids = new Set((process.argv[3] ?? "").split(",").map((s) => s.trim()).filter(Boolean));

function git(args: string[], input?: string): Buffer {
  const p = spawnSync("git", ["-C", root, ...args], { input, maxBuffer: 1 << 30 });
  if (p.status !== 0) throw new Error(`git ${args.join(" ")}: ${p.stderr.toString()}`);
  return p.stdout;
}
const gitText = (args: string[]): string => git(args).toString("utf8");

// ---- D1: ledgers, parsed by record block ----
type Row = { agent: string; arm: string; wave: string; sources: string[] };
function parseLedger(text: string, source: string): { rows: Row[]; voids: Set<string> } {
  const rows: Row[] = [];
  const voids = new Set<string>();
  for (const block of text.split(/^\{<record: /m).slice(1)) {
    const lines = block.split("\n");
    const kind = lines[0]!.trim();
    const f = new Map<string, string>();
    for (const line of lines.slice(1)) {
      if (line.startsWith("^") || line.startsWith(">}") || line.trim() === "") break;
      const m = /^([a-z][a-z0-9-]*): (.*)$/.exec(line);
      if (m) f.set(m[1]!, m[2]!.trim());
    }
    const agent = f.get("agent");
    if (agent === undefined) continue;
    if (kind === "assignment") rows.push({ agent, arm: f.get("arm") ?? "?", wave: f.get("wave") ?? "?", sources: [source] });
    else if (kind === "assignment-void") voids.add(agent);
  }
  return { rows, voids };
}
const L1 = parseLedger(readFileSync(join(root, "dialectic/experiments/X1-assignments.rn"), "utf8"), "integration");
const L2 = parseLedger(gitText(["show", `${TRACK_REF}:dialectic/experiments/X1-assignments.rn`]), TRACK_REF);
const union = new Map<string, Row>();
const armConflicts: string[] = [];
const duplicates: string[] = [];
for (const r of [...L1.rows, ...L2.rows]) {
  const prev = union.get(r.agent);
  if (prev === undefined) { union.set(r.agent, { ...r, sources: [...r.sources] }); continue; }
  if (prev.arm !== r.arm) armConflicts.push(`${r.agent} (${prev.arm} in ${prev.sources.join("+")}, ${r.arm} in ${r.sources[0]})`);
  if (prev.sources.includes(r.sources[0]!)) duplicates.push(`${r.agent} twice in ${r.sources[0]}`);
  else prev.sources.push(r.sources[0]!);
}
const voids = new Set([...L1.voids, ...L2.voids]);

// ---- standing files on the worktree and every local branch, read once ----
type SF = { path: string; where: string; sha: string | null; text?: string };
const files: SF[] = [];
for (const dir of ["portraits/observations", "renown-agent-logs"]) {
  if (!existsSync(join(root, dir))) continue;
  for (const name of readdirSync(join(root, dir)).sort()) if (name.endsWith(".rn")) files.push({ path: `${dir}/${name}`, where: `worktree:${dir}/${name}`, sha: null, text: readFileSync(join(root, dir, name), "utf8") });
}
const refs = gitText(["for-each-ref", "--format=%(refname:short)", "refs/heads"]).split("\n").map((s) => s.trim()).filter(Boolean);
const seen = new Set<string>();
for (const ref of refs) {
  for (const line of gitText(["ls-tree", "-r", ref, "--", "portraits/observations", "renown-agent-logs"]).split("\n")) {
    const m = /^\d+ blob ([0-9a-f]+)\t(.+)$/.exec(line);
    if (!m || !m[2]!.endsWith(".rn")) continue;
    const key = `${m[1]}\t${m[2]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    files.push({ path: m[2]!, where: `${ref}:${m[2]}`, sha: m[1]! });
  }
}
const shas = [...new Set(files.filter((f) => f.sha !== null).map((f) => f.sha!))];
const out = git(["cat-file", "--batch"], shas.join("\n") + "\n");
const blobs = new Map<string, string>();
let i = 0;
while (i < out.length) {
  const nl = out.indexOf(10, i);
  if (nl < 0) break;
  const parts = out.subarray(i, nl).toString("utf8").split(" ");
  if (parts[1] !== "blob") { i = nl + 1; continue; }
  const size = Number(parts[2]);
  blobs.set(parts[0]!, out.subarray(nl + 1, nl + 1 + size).toString("utf8"));
  i = nl + 1 + size + 1;
}
for (const f of files) if (f.sha !== null) f.text = blobs.get(f.sha);

// ---- D2: identity by header field, then by suffix ----
const ID_FIELDS = new Set(["session", "agent", "principal", "id", "agent-id", "reviewer", "approver", "orchestrator", "engineer", "author", "scope", "written-by"]);
function headerIds(text: string): Set<string> {
  const ids = new Set<string>();
  const start = text.indexOf("{<record:");
  if (start < 0) return ids;
  const end = text.indexOf(">}", start);
  const block = text.slice(start, end < 0 ? undefined : end);
  for (const line of block.split("\n").slice(1)) {
    const m = /^([a-z][a-z0-9-]*): (.*)$/.exec(line);
    if (!m || !ID_FIELDS.has(m[1]!)) continue;
    for (const tok of m[2]!.split(/[\s,|()\[\]"'`]+/)) if (tok) ids.add(tok);
  }
  return ids;
}
const idsOf = new Map<SF, Set<string>>();
for (const f of files) if (f.text !== undefined) idsOf.set(f, headerIds(f.text));
const findSuffix = (dir: string, agent: string): SF | null => files.find((f) => f.text !== undefined && f.path.startsWith(dir + "/") && f.path.endsWith(`-${agent}.rn`)) ?? null;
const findHeader = (dir: string, agent: string): SF | null => files.find((f) => f.text !== undefined && f.path.startsWith(dir + "/") && idsOf.get(f)!.has(agent)) ?? findSuffix(dir, agent);
const valid = (f: SF | null): boolean => f !== null && f.text !== undefined && countUnits(f.text, f.where).ok;

// ---- D3: Fisher two-sided, own implementation ----
function choose(n: bigint, k: bigint): bigint { if (k < 0n || k > n) return 0n; if (k > n - k) k = n - k; let r = 1n; for (let j = 1n; j <= k; j++) r = (r * (n - k + j)) / j; return r; }
function gcd(a: bigint, b: bigint): bigint { while (b !== 0n) [a, b] = [b, a % b]; return a; }
function fisher(a: number, b: number, c: number, d: number): { num: bigint; den: bigint } {
  const A = BigInt(a), B = BigInt(b), C = BigInt(c), D = BigInt(d);
  const r1 = A + B, r2 = C + D, c1 = A + C, n = r1 + r2;
  const total = choose(n, c1);
  const w = (x: bigint) => choose(r1, x) * choose(r2, c1 - x);
  const obs = w(A);
  let sum = 0n;
  const lo = c1 > r2 ? c1 - r2 : 0n, hi = c1 < r1 ? c1 : r1;
  for (let x = lo; x <= hi; x++) { const wx = w(x); if (wx <= obs) sum += wx; }
  const g = gcd(sum, total);
  return { num: sum / g, den: total / g };
}
const dec = (r: { num: bigint; den: bigint }, places = 6): string => { const s = ((r.num * 10n ** BigInt(places)) / r.den).toString().padStart(places + 1, "0"); return `${s.slice(0, -places)}.${s.slice(-places)}`; };
const ALPHA = { num: 3n, den: 20n };
const decide = (p: { num: bigint; den: bigint }, minArm: number): string => minArm < 8 ? "UNDERPOWERED" : p.num * ALPHA.den < ALPHA.num * p.den ? "FALSIFIED" : "SURVIVES";

// ---- D5: dispatch witness — a rendered prompt for the id in the worktree or on any local branch (the registration's unit is a DISPATCHED agent; verb: none; track reader: same witness) ----
const rendered = new Set<string>();
if (existsSync(join(root, "dialectic/prompts/rendered"))) for (const n of readdirSync(join(root, "dialectic/prompts/rendered"))) rendered.add(n.replace(/\.md$/, ""));
for (const ref of refs) for (const p of gitText(["ls-tree", "-r", "--name-only", ref, "--", "dialectic/prompts/rendered"]).split("\n")) { const n = p.trim().split("/").pop(); if (n) rendered.add(n.replace(/\.md$/, "")); }
const undispatched = [...union.values()].filter((r) => !voids.has(r.agent) && !rendered.has(r.agent)).map((r) => r.agent);
console.log(`undispatched (no rendered prompt anywhere): ${undispatched.join(", ") || "none"}`);
console.log(`duplicate ids and their rows: ${[...new Set(duplicates.map((d) => d.split(" ")[0]))].map((id) => id + " [" + [...L1.rows, ...L2.rows].filter((r) => r.agent === id).map((r) => r.sources[0] + ":wave" + r.wave + ":" + r.arm).join(" ") + "]").join("; ")}`);

// ---- variants ----
type Variant = { name: string; rows: Row[]; find: (dir: string, agent: string) => SF | null; exclude: Set<string> };
const integrationRows = L1.rows.filter((r) => !L1.voids.has(r.agent));
const unionRows = [...union.values()].filter((r) => !voids.has(r.agent));
const variants: Variant[] = [
  { name: "V0 verb-replica: integration ledger, suffix identity, nothing excluded", rows: integrationRows, find: findSuffix, exclude: new Set() },
  { name: "V1 union ledger (D1), suffix identity, in-flight excluded (D4)", rows: unionRows, find: findSuffix, exclude: inFlight },
  { name: "V2 union ledger (D1), header-or-suffix identity (D2), in-flight excluded (D4)", rows: unionRows, find: findHeader, exclude: inFlight },
  { name: "V2d = V2 with undispatched draws excluded (D5) — the root's reading", rows: unionRows, find: findHeader, exclude: new Set([...inFlight, ...undispatched]) },
  { name: "V3 = V2d with HYPOTHETICAL voids (pending a fresh scope's ruling on the void rule)", rows: unionRows, find: findHeader, exclude: new Set([...inFlight, ...undispatched, ...hypotheticalVoids]) },
];
console.log(`ledgers: integration ${L1.rows.length} rows / ${L1.voids.size} voids; ${TRACK_REF} ${L2.rows.length} rows / ${L2.voids.size} voids; union ${union.size} ids, ${voids.size} voided, ${unionRows.length} units`);
console.log(`only-integration ${[...union.values()].filter((r) => r.sources.length === 1 && r.sources[0] === "integration").length}; only-track ${[...union.values()].filter((r) => r.sources.length === 1 && r.sources[0] === TRACK_REF).length}; arm-conflicts ${armConflicts.length}${armConflicts.length ? " " + armConflicts.join("; ") : ""}; duplicates ${duplicates.length}${duplicates.length ? " " + duplicates.join("; ") : ""}`);
console.log(`standing files indexed: ${files.length} (worktree ${files.filter((f) => f.sha === null).length}, branch blobs ${shas.length}) across ${refs.length} local branches; in-flight ${[...inFlight].join(",") || "none"}; hypothetical voids ${[...hypotheticalVoids].join(",") || "none"}`);
for (const v of variants) {
  const rows = v.rows.filter((r) => !v.exclude.has(r.agent));
  let a = 0, b = 0, c = 0, d = 0;
  const misses: string[] = [];
  for (const r of rows) {
    const obs = v.find("portraits/observations", r.agent), log = v.find("renown-agent-logs", r.agent);
    const ok = valid(obs) && valid(log);
    if (r.arm === "A") ok ? a++ : b++; else ok ? c++ : d++;
    if (!ok) misses.push(`  MISS ${r.arm} ${r.agent}  obs=${obs ? (valid(obs) ? "valid" : "INVALID") + "@" + obs.where : "absent"}  log=${log ? (valid(log) ? "valid" : "INVALID") + "@" + log.where : "absent"}`);
  }
  const p = fisher(a, b, c, d);
  console.log(`\n${v.name}\n  table [${a},${b},${c},${d}]  n/arm A ${a + b} B ${c + d}  p = ${p.num}/${p.den} = ${dec(p)}  alpha 3/20  ${decide(p, Math.min(a + b, c + d))}`);
  for (const m of misses) console.log(m);
}
