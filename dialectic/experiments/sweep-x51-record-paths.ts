#!/usr/bin/env bun
/**
 * `bun run dialectic/experiments/sweep-x51-record-paths.ts [--dir dialectic] [--json]`
 *
 * {<X51 registers that a record naming a repository path that no branch holds
 * goes unchecked. This is that check run once by hand, which is the pilot form
 * a registration asks for and not the engineering it owes. It reads record
 * FIELD VALUES only, never prose, and resolves each path twice — against the
 * working tree and across every local ref. ^decision ^why ^pilot-not-engineering>}
 */
import { readdirSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";

const argv = process.argv.slice(2);
const dir = argv.includes("--dir") ? argv[argv.indexOf("--dir") + 1]! : "dialectic";
const json = argv.includes("--json");

function sh(args: string[]): string {
  const p = Bun.spawnSync(args, { stdout: "pipe", stderr: "pipe" });
  return p.exitCode === 0 ? new TextDecoder().decode(p.stdout) : "";
}
const tops = readdirSync(".").filter((f) => { try { return statSync(f).isDirectory() && !f.startsWith("."); } catch { return false; } });
const refs = sh(["git", "branch", "--format=%(refname:short)"]).trim().split("\n").filter(Boolean);

// Every path that exists on any ref, as one set.
const onSomeRef = new Set<string>();
for (const r of refs) for (const line of sh(["git", "ls-tree", "-r", "--name-only", r]).split("\n")) if (line) onSomeRef.add(line.trim());

function files(d: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) out.push(...files(p));
    else if (e.name.endsWith(".rn")) out.push(p);
  }
  return out;
}

const pathLike = new RegExp(`\\b(?:${tops.join("|")})/[A-Za-z0-9_./-]*[A-Za-z0-9_-]`, "g");
interface Hit { file: string; line: number; field: string; path: string; tree: boolean; ref: boolean }
const hits: Hit[] = [];
for (const f of files(dir)) {
  const lines = Bun.file(f).text ? (await Bun.file(f).text()).split("\n") : [];
  let inRecord = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (/^\{<record:/.test(l)) inRecord = true;
    if (inRecord && /\^[a-z]/.test(l) && l.trimEnd().endsWith(">}")) inRecord = false;
    if (!inRecord) continue;
    const m = l.match(/^([a-z][a-z0-9-]*):\s*(.*)$/);
    if (!m) continue;
    for (const p of (m[2]!.match(pathLike) ?? [])) {
      if (p.endsWith("/")) continue;
      const tree = existsSync(p);
      const ref = onSomeRef.has(p) || [...onSomeRef].some((x) => x.startsWith(`${p}/`));
      hits.push({ file: f, line: i + 1, field: m[1]!, path: p, tree, ref });
    }
  }
}
const seen = new Map<string, Hit>();
for (const h of hits) if (!seen.has(`${h.file}:${h.line}:${h.path}`)) seen.set(`${h.file}:${h.line}:${h.path}`, h);
const all = [...seen.values()];
const unresolved = all.filter((h) => !h.tree && !h.ref);
const refOnly = all.filter((h) => !h.tree && h.ref);
if (json) process.stdout.write(`${JSON.stringify({ dir, refs: refs.length, fields: all.length, unresolved: unresolved.length, refOnly: refOnly.length, rows: unresolved }, null, 2)}\n`);
else {
  for (const h of unresolved) process.stdout.write(`UNRESOLVED ${h.file}:${h.line} ${h.field}: ${h.path}\n`);
  process.stdout.write(`\npath fields read ${all.length} | on no tree and no ref ${unresolved.length} | only on another ref ${refOnly.length} | refs searched ${refs.length}\n`);
}
