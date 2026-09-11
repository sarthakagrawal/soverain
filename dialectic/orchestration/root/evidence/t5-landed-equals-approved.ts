#!/usr/bin/env bun
// t5-landed-equals-approved.ts — for every process approval, every quoted span of its texts-as-approved (or rule-as-approved) field
// of forty bytes or more is looked for byte for byte in the tracked files at HEAD, then on dd/orch-experiments (the track's files).
// A span not found is either an old-bytes quotation the field carried for contrast or a landing that differs from the approval —
// the receipt says which, by hand, for each.
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
const root = resolve(import.meta.dir, "../../../..");
const grep = (ref: string, span: string): string[] => { const p = spawnSync("git", ["-C", root, "grep", "-l", "-F", "-e", span, ref, "--", ":!dialectic/approval", ":!dialectic/orchestration/root", ":!dialectic/prompts/rendered"], { encoding: "utf8" }); return p.status === 0 ? p.stdout.trim().split("\n").map((l) => l.replace(/^[^:]+:/u, "")) : []; };
for (const run of readdirSync(join(root, "dialectic/approval")).filter((d) => d.startsWith("process-")).sort()) {
  const file = join(root, "dialectic/approval", run, "approval.rn");
  if (!existsSync(file)) continue;
  const text = readFileSync(file, "utf8");
  const line = text.split("\n").find((l) => l.startsWith("texts-as-approved: ") || l.startsWith("rule-as-approved: "));
  if (line === undefined) { console.log(`${run}: no texts-as-approved or rule-as-approved field`); continue; }
  const field = line.slice(line.indexOf(": ") + 2);
  // Quoted spans: split on the straight double quote and take the odd segments, so a short quoted span cannot mis-pair the rest.
  const spans = field.split("\"").filter((_, i) => i % 2 === 1).filter((s) => s.length >= 40 && /[A-Za-z]/u.test(s));
  let found = 0; const missing: string[] = [];
  for (const s of spans) { const at = grep("HEAD", s); const atTrack = at.length ? [] : grep("dd/orch-experiments", s); if (at.length || atTrack.length) found++; else missing.push(s); }
  console.log(`${run}: ${spans.length} quoted spans, ${found} found at HEAD or on the track, ${missing.length} not found`);
  for (const m of missing) console.log(`  NOT FOUND: ${m.slice(0, 110)}${m.length > 110 ? "…" : ""}`);
  if (spans.length === 0) console.log(`  (field carries no quoted span of 40+ bytes: ${field.slice(0, 140)}…)`);
}
// The void rule: its approved bytes are not quoted spans but a byte-exact copy; every line of the copy's two records must sit in the ledger.
{
  const copy = join(root, "dialectic/approval/process-void-rule/texts-as-approved.txt");
  if (existsSync(copy)) {
    const ledger = readFileSync(join(root, "dialectic/experiments/X1-assignments.rn"), "utf8");
    const lines = readFileSync(copy, "utf8").split("\n").filter((l) => l.length > 0 && !l.startsWith("===") && !l.startsWith("VOID-RULE"));
    const missing = lines.filter((l) => !ledger.includes(l));
    console.log(`process-void-rule (byte-exact copy): ${lines.length} record lines, ${lines.length - missing.length} present in dialectic/experiments/X1-assignments.rn, ${missing.length} not`);
    for (const m of missing) console.log(`  NOT IN LEDGER: ${m.slice(0, 110)}`);
  }
}
