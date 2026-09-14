#!/usr/bin/env bun
/**
 * renown-project — read one renown document at a chosen depth.
 *
 *   bun run scripts/renown-project.ts <file.rn> --rags claim[,because,...] [--stats] [--json]
 *
 * Selects every sequence whose WRITTEN level-0 rag names intersect `--rags`
 * (renown-spec-1.0 §6.1, written search, no inheritance), and prints each
 * selected sequence's OWN compiled prose in document order, with the host
 * headings that survive projection (§7.2) and with selected DESCENDANTS
 * indented beneath their parent so the containment forest is visible. An
 * unselected descendant's prose is removed from its parent's text, which is
 * exactly the operation a layered document promises and the operation
 * reviews/design-exploration-critique.rn §1 found no shipped tool performs.
 *
 * Prose comes from `renown ast --json`'s `value` field (the shipped stripper),
 * never from a regex over the source; a child's prose is subtracted from its
 * parent's by substring in span order. Headings are read from source lines
 * outside every sequence span.
 *
 * `--stats` prints, instead of prose: sequence count, how many have a
 * non-root parent, the maximum nesting depth, a depth histogram, per-rag
 * counts at each depth, and the word count of the projection for `--rags`.
 * Exit 0 on success, 1 if the document does not parse, 2 on usage.
 *
 * This is the scratch form of the `fleet project` verb specified in
 * plans/PLAN_renown-native-development_20260907.rn (task P2); it exists so the
 * proposal that cites it can carry its own output.
 */
import { readFileSync } from "node:fs";

interface Seq { id: string; parentId: string | null; span: { startByte: number; endByte: number; startLine: number; endLine: number } | null; value: string; virtualKind: string | null }
interface Occ { targetId: string; targetKind: string; name: string; metaRags: string[]; id: string }
interface Ast { ok: boolean; sequences: Seq[]; occurrences: Occ[]; diagnostics?: unknown[] }

function usage(): never {
  process.stderr.write("usage: bun run scripts/renown-project.ts <file.rn> --rags a,b,c [--stats] [--json]\n");
  process.exit(2);
}

const argv = process.argv.slice(2);
const file = argv[0];
if (file === undefined || file.startsWith("--")) usage();
const ragsArg = argv.indexOf("--rags");
const rags = new Set((ragsArg === -1 ? "claim" : (argv[ragsArg + 1] ?? "")).split(",").map((s) => s.trim()).filter(Boolean));
if (rags.size === 0) usage();
const stats = argv.includes("--stats");
const json = argv.includes("--json");

const proc = Bun.spawnSync(["bun", "run", "packages/renown-index/src/cli.ts", "ast", file, "--json"], { cwd: process.cwd() });
const out = proc.stdout.toString();
const jsonStart = out.indexOf("{");
if (proc.exitCode !== 0 || jsonStart === -1) {
  process.stderr.write(out + proc.stderr.toString());
  process.exit(1);
}
const ast = JSON.parse(out.slice(jsonStart)) as Ast;
if (!ast.ok) {
  process.stderr.write(JSON.stringify(ast.diagnostics ?? [], null, 1) + "\n");
  process.exit(1);
}

const source = readFileSync(file, "utf8");
const sourceBytes = Buffer.from(source, "utf8");
const seqs = ast.sequences.filter((s) => s.virtualKind === null && s.span !== null);
const byId = new Map(seqs.map((s) => [s.id, s]));
const docId = ast.sequences.find((s) => s.virtualKind === "document")?.id ?? null;
const children = new Map<string, Seq[]>();
for (const s of seqs) {
  const key = s.parentId ?? "";
  if (!children.has(key)) children.set(key, []);
  children.get(key)!.push(s);
}
for (const list of children.values()) list.sort((a, b) => a.span!.startByte - b.span!.startByte);

const written = new Map<string, Occ[]>();
for (const o of ast.occurrences) {
  if (o.targetKind !== "sequence") continue;
  if (!written.has(o.targetId)) written.set(o.targetId, []);
  written.get(o.targetId)!.push(o);
}
const metaNameOf = new Map(ast.occurrences.map((o) => [o.id, o.name]));
function label(s: Seq): string {
  const occs = written.get(s.id) ?? [];
  const named = occs.filter((o) => rags.has(o.name));
  return named.map((o) => o.metaRags.length > 0 ? `${o.name}(${o.metaRags.map((m) => metaNameOf.get(m) ?? "?").join(",")})` : o.name).join(" ");
}
function selected(s: Seq): boolean {
  return (written.get(s.id) ?? []).some((o) => rags.has(o.name));
}
function depth(s: Seq): number {
  let d = 0;
  let cur: Seq | undefined = s;
  while (cur && cur.parentId && cur.parentId !== docId) { d += 1; cur = byId.get(cur.parentId); }
  return d;
}
/** The sequence's own prose: its compiled value minus each direct child's compiled value, in span order. */
function ownText(s: Seq): string {
  let text = s.value;
  for (const c of children.get(s.id) ?? []) {
    const at = text.indexOf(c.value);
    if (at !== -1) text = text.slice(0, at) + text.slice(at + c.value.length);
  }
  return text.replace(/[ \t]+\n/g, "\n").replace(/\s+/g, " ").trim();
}
function words(text: string): number { return text.split(/\s+/).filter(Boolean).length; }

/** Headings outside every sequence span, keyed by byte offset. */
const headings: { at: number; text: string }[] = [];
{
  const spans = seqs.map((s) => s.span!);
  let offset = 0;
  for (const line of source.split("\n")) {
    const len = Buffer.byteLength(line, "utf8");
    const inside = spans.some((sp) => offset >= sp.startByte && offset < sp.endByte);
    if (!inside && /^#{1,6} /.test(line)) headings.push({ at: offset, text: line });
    offset += len + 1;
  }
}

if (stats) {
  const nested = seqs.filter((s) => s.parentId !== docId).length;
  const depths = seqs.map(depth);
  const maxDepth = depths.length === 0 ? 0 : Math.max(...depths);
  const hist: Record<string, number> = {};
  for (const d of depths) hist[String(d)] = (hist[String(d)] ?? 0) + 1;
  const perRag: Record<string, Record<string, number>> = {};
  for (const s of seqs) {
    const d = String(depth(s));
    for (const o of written.get(s.id) ?? []) {
      if (!rags.has(o.name)) continue;
      perRag[o.name] ??= {};
      perRag[o.name]![d] = (perRag[o.name]![d] ?? 0) + 1;
    }
  }
  let projWords = 0;
  for (const s of seqs) if (selected(s)) projWords += words(ownText(s));
  const totalWords = seqs.filter((s) => s.parentId === docId).reduce((n, s) => n + words(s.value), 0);
  const report = { file, sequences: seqs.length, withNonRootParent: nested, maxDepth, depthHistogram: hist, ragsByDepth: perRag, selectedRags: [...rags], projectionWords: projWords, documentWords: totalWords };
  if (json) process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  else {
    process.stdout.write(`${file}\n  sequences: ${seqs.length}   with a non-root parent: ${nested}   max depth: ${maxDepth}\n`);
    process.stdout.write(`  depth histogram: ${Object.entries(hist).sort().map(([d, n]) => `d${d}=${n}`).join("  ")}\n`);
    for (const [name, byDepth] of Object.entries(perRag).sort()) process.stdout.write(`  ^${name}: ${Object.entries(byDepth).sort().map(([d, n]) => `d${d}=${n}`).join("  ")}\n`);
    process.stdout.write(`  projection {${[...rags].join(",")}}: ${projWords} words of ${totalWords} in sequences\n`);
  }
  process.exit(0);
}

const lines: string[] = [];
function emit(s: Seq, indent: number): void {
  const own = ownText(s);
  const tag = label(s);
  const prefix = indent === 0 ? "" : `${"  ".repeat(indent)}↳ ${tag}: `;
  lines.push(prefix + own);
  for (const c of children.get(s.id) ?? []) if (selected(c)) emit(c, indent + 1); else emitSelectedDescendants(c, indent + 1);
}
function emitSelectedDescendants(s: Seq, indent: number): void {
  for (const c of children.get(s.id) ?? []) if (selected(c)) emit(c, indent); else emitSelectedDescendants(c, indent);
}
const top = children.get(docId ?? "") ?? [];
let h = 0;
const items: { at: number; render: () => void }[] = [];
for (const s of top) items.push({ at: s.span!.startByte, render: () => { if (selected(s)) emit(s, 0); else emitSelectedDescendants(s, 0); } });
for (const hd of headings) items.push({ at: hd.at, render: () => { lines.push(hd.text); } });
items.sort((a, b) => a.at - b.at);
for (const it of items) { const before = lines.length; it.render(); if (lines.length > before && !lines[before]!.startsWith("#")) lines.push(""); }
void h;
if (json) process.stdout.write(JSON.stringify({ file, rags: [...rags], lines }, null, 2) + "\n");
else process.stdout.write(lines.join("\n").replace(/\n{3,}/g, "\n\n") + "\n");
