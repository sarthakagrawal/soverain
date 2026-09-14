#!/usr/bin/env bun
// t5-approvals-census.ts — every approval record on the integration worktree, checked by the track's recipe
// (dialectic/receipts/approvals.rn on dd/orch-experiments): the approver is a principal that is no builder and no synthesizer of its run;
// the candidate sha is present, resolves, and lies on the run's synthesis branch (for a process approval: on the integration branch);
// the candidate equals the run's candidate.txt where one exists; grounding is present; a verdict is stated.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "../../../..");
const git = (args: string[]): { ok: boolean; out: string } => { const p = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" }); return { ok: p.status === 0, out: p.stdout.trim() }; };
function fields(text: string): Map<string, string> {
  const f = new Map<string, string>(); const start = text.indexOf("{<record:"); if (start < 0) return f;
  const end = text.indexOf(">}", start);
  for (const line of text.slice(start, end < 0 ? undefined : end).split("\n").slice(1)) { const m = /^([a-z][a-z0-9-]*): (.*)$/u.exec(line); if (m && !f.has(m[1]!)) f.set(m[1]!, m[2]!.trim()); }
  return f;
}
function principalsOf(run: string): Set<string> {
  const ids = new Set<string>();
  for (const p of [`dialectic/build-a/${run}/build-record.rn`, `dialectic/build-b/${run}/build-record.rn`, `dialectic/synthesis/${run}/synthesis.rn`]) {
    if (!existsSync(join(root, p))) continue;
    for (const m of readFileSync(join(root, p), "utf8").matchAll(/^agent: ([^\n]+)$/gmu)) for (const tok of m[1]!.split(/[\s,|()]+/u)) if (/^[a-z][a-z0-9-]*$/u.test(tok) && tok.includes("-")) ids.add(tok);
  }
  return ids;
}
const shapes = new Map<string, string>();
console.log("record | run-kind | approver | model | arm | verdict | candidate | resolves | on-branch | equals-candidate.txt | grounding | approver-distinct");
let n = 0, pass = 0;
for (const run of readdirSync(join(root, "dialectic/approval")).sort()) {
  const dir = join(root, "dialectic/approval", run);
  for (const name of readdirSync(dir).filter((x) => x.endsWith(".rn")).sort()) {
    const text = readFileSync(join(dir, name), "utf8");
    const f = fields(text);
    if (f.size === 0) { console.log(`${run}/${name} | — | (no record yet: ${text.length} bytes)`); continue; }
    n++;
    const kind = run.startsWith("process-") ? "process" : "synthesis";
    const approver = f.get("approver") ?? f.get("agent") ?? ""; const approverField = f.has("approver") ? "approver" : f.has("agent") ? "agent" : "none"; const verdict = (f.get("verdict") ?? "").split(/[\s—|]+/u)[0] ?? "";
    const candTok = /\b([0-9a-f]{7,40})\b/u.exec(f.get("candidate") ?? "")?.[1] ?? "";
    const resolves = candTok !== "" && git(["cat-file", "-t", candTok]).ok;
    const branch = kind === "process" ? "build/dialectical-development" : `dd/${run}-synthesis`;
    const onBranch = resolves && git(["merge-base", "--is-ancestor", candTok, branch]).ok;
    let eqCandidate = "n/a";
    const candFile = join(root, "dialectic/synthesis", run, "candidate.txt");
    if (kind === "synthesis" && existsSync(candFile)) {
      const ct = readFileSync(candFile, "utf8");
      shapes.set(run, ct.split("\n")[0]!.slice(0, 40));
      const hexes = [...ct.matchAll(/\b([0-9a-f]{7,40})\b/gu)].map((m) => m[1]!);
      const full = resolves ? git(["rev-parse", candTok]).out : candTok;
      eqCandidate = hexes.some((h) => full.startsWith(h) || h.startsWith(full)) ? "yes" : `NO (file has ${hexes.slice(0, 3).join(",") || "no sha"})`;
    }
    const grounding = (f.get("grounding") ?? "").length > 20 && (f.get("grounding") ?? "").includes("{") ? "yes" : "NO";
    const principals = principalsOf(run);
    const distinct = approver !== "" && !principals.has(approver) ? "yes" : `NO (${[...principals].join(",")})`;
    const ok = resolves && onBranch && (eqCandidate === "yes" || eqCandidate === "n/a") && grounding === "yes" && distinct === "yes" && verdict !== "";
    if (ok) pass++;
    console.log(`${run}/${name} | ${kind} | ${approver} (${approverField}) | ${(f.get("model") ?? "").slice(0, 16)} | ${f.get("x1-arm") ?? "-"} | ${verdict || "NONE"} | ${candTok.slice(0, 7) || "NONE"} | ${resolves} | ${onBranch} | ${eqCandidate} | ${grounding} | ${distinct}`);
  }
}
console.log(`\nrecords ${n}; passing every check ${pass}`);
console.log(`candidate.txt first-line shapes: ${[...shapes.entries()].map(([r, s]) => `${r}: "${s}"`).join(" | ")}`);
