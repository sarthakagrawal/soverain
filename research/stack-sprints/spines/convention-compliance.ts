import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { runSpine, sha256, type SpineArgs, type SpineReport } from "../harness/evidence.ts";

/**
 * convention-compliance — the spine for the 2026-09-07 21:30 log's example: an Opus 5
 * agent measured his two-alternative clause by hand — 537 of 673 eligible ideas paired,
 * 31 adjacency breaks, one file (the noir evaluation) that invented a `^triple` pointer
 * nobody proposed back — and called measuring first "the move that produced the
 * document's best sentences" (program.rn §2). This spine makes that scan standing.
 *
 * {<His clause, verbatim, from agent-instructions-for-renown.rn: "for all claims of
 * confidence less than 1, 2 rags that express the top 2 alternatives to the idea being
 * expressed that each contain their own confidence estimates and salience estimates on
 * the non-inclusive interval (0,1]". An ELIGIBLE idea is a top-level sequence carrying
 * `^idea` and a `^confidence[x]` scalar with x strictly below 1. Its next four top-level
 * siblings in the same file are its window: with-pair when both `^alt-1` and `^alt-2`
 * appear anywhere in the window, adjacent-pair when the immediate next sequence carries
 * `^alt-1` and the one after it carries `^alt-2`, one-only when exactly one alternative
 * appears, none when neither does. adjacency-breaks is with-pair sequences that were not
 * adjacent. An inversion is a with-pair idea whose alt-1 confidence is strictly below its
 * alt-2 confidence — the ordinal the corpus's positional spelling implies but does not
 * enforce. An orphan is an `^alt-1` with no `^idea` among the three sequences before it.
 * ^contract ^what-counts>}
 *
 * {<The corpus is every `.rn` file under renown-agent-logs/, reviews/, portraits/,
 * proposals/ and research/, README.rn and test/fixtures/dependency/worktree segments
 * excluded. Fenced code is stripped before scanning, so a `{<` inside a ``` block is
 * never read as a sequence marker. A nesting-aware scanner takes only TOP-LEVEL
 * sequences in document order; a rag inside a nested child belongs to the child, and a
 * rag inside a meta-tree's parentheses is not a rag of the sequence that carries the
 * meta-tree. ^contract ^corpus ^nesting>}
 */

const CORPUS_DIRS = ["renown-agent-logs", "reviews", "portraits", "proposals", "research"] as const;
type CorpusDir = (typeof CORPUS_DIRS)[number];

const SKIP_SEGMENTS = new Set(["node_modules", ".worktrees", ".git", ".claude", "dist", "test", "fixtures"]);

/** Remove fenced code blocks so a `{<` written inside one is never read as a sequence marker. */
export function stripFencedCode(source: string): string {
  return source.replace(/```[\s\S]*?```/g, "");
}

export interface Rag {
  name: string;
  kind: "bare" | "scalar" | "meta";
  /** Bracket or paren interior, unparsed. Null for a bare rag. */
  raw: string | null;
}

/**
 * Every `^name`, `^name[x]` and `^name(children)` token in `text`. A scalar's closing
 * delimiter is read as whichever of `]` or `)` comes first, so `[0.85]`, `[0.85,0.9]`
 * and `[0.85)` all yield raw `"0.85..."`. A meta-tree's parentheses are balanced and
 * skipped whole, so nothing inside — including another `^name` — is read as a rag of
 * this text.
 */
export function extractRags(text: string): Rag[] {
  const rags: Rag[] = [];
  const re = /\^([a-z][a-z0-9]*(?:-[a-z0-9]+)*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const name = m[1]!;
    const i = re.lastIndex;
    const ch = text[i];
    if (ch === "[") {
      const closeSquare = text.indexOf("]", i + 1);
      const closeParen = text.indexOf(")", i + 1);
      const close = closeSquare === -1 ? closeParen : closeParen === -1 ? closeSquare : Math.min(closeSquare, closeParen);
      if (close === -1) {
        rags.push({ name, kind: "bare", raw: null });
      } else {
        rags.push({ name, kind: "scalar", raw: text.slice(i + 1, close) });
        re.lastIndex = close + 1;
      }
    } else if (ch === "(") {
      let depth = 1;
      let j = i + 1;
      while (j < text.length && depth > 0) {
        if (text[j] === "(") depth++;
        else if (text[j] === ")") depth--;
        j++;
      }
      rags.push({ name, kind: "meta", raw: text.slice(i + 1, depth === 0 ? j - 1 : j) });
      re.lastIndex = j;
    } else {
      rags.push({ name, kind: "bare", raw: null });
    }
  }
  return rags;
}

export interface Sequence {
  rags: Rag[];
  children: Sequence[];
}

function parseNestedSequence(text: string, pos: number): { seq: Sequence; next: number } {
  const parts: string[] = [];
  const children: Sequence[] = [];
  let i = pos;
  for (;;) {
    if (i >= text.length) break;
    const openIdx = text.indexOf("{<", i);
    const closeIdx = text.indexOf(">}", i);
    if (openIdx === -1 && closeIdx === -1) {
      parts.push(text.slice(i));
      i = text.length;
      break;
    }
    if (openIdx !== -1 && (closeIdx === -1 || openIdx < closeIdx)) {
      parts.push(text.slice(i, openIdx));
      const child = parseNestedSequence(text, openIdx + 2);
      children.push(child.seq);
      i = child.next;
      continue;
    }
    parts.push(text.slice(i, closeIdx));
    i = closeIdx + 2;
    break;
  }
  return { seq: { rags: extractRags(parts.join("")), children }, next: i };
}

/**
 * Top-level `{<...>}` sequences in document order. A `{<...>}` written inside another
 * sequence's prose is a child of that sequence, never a member of this list, and its
 * rags never leak into its parent's.
 */
export function topLevelSequences(source: string): Sequence[] {
  const out: Sequence[] = [];
  let i = 0;
  for (;;) {
    const openIdx = source.indexOf("{<", i);
    if (openIdx === -1) break;
    const { seq, next } = parseNestedSequence(source, openIdx + 2);
    out.push(seq);
    i = next;
  }
  return out;
}

function hasRag(rags: readonly Rag[], name: string, kind?: Rag["kind"]): boolean {
  return rags.some((r) => r.name === name && (kind === undefined || r.kind === kind));
}

function firstNumber(raw: string | null): number | null {
  if (raw === null) return null;
  const m = /-?\d+(?:\.\d+)?/.exec(raw);
  return m === null ? null : Number(m[0]);
}

function scalarValue(rags: readonly Rag[], name: string): number | null {
  const rag = rags.find((r) => r.name === name && r.kind === "scalar");
  return rag === undefined ? null : firstNumber(rag.raw);
}

export interface IdeaOutcome {
  withPair: boolean;
  adjacentPair: boolean;
  oneOnly: boolean;
  none: boolean;
  inversion: boolean;
}

/**
 * The pairing logic. `seqs[index]` must be an eligible idea for this to return non-null:
 * it carries `^idea` and a `^confidence[x]` scalar with x strictly below 1. The window is
 * the next four top-level siblings; with-pair, adjacent-pair, one-only, none and the
 * ordinal inversion are read from it exactly as program.rn's example and the task
 * describe. Ineligible or non-idea sequences return null so the caller's loop can skip
 * them without a second eligibility check.
 */
export function classifyIdea(seqs: readonly Sequence[], index: number): IdeaOutcome | null {
  const rags = seqs[index]!.rags;
  if (!hasRag(rags, "idea")) return null;
  const confidence = scalarValue(rags, "confidence");
  if (confidence === null || !(confidence < 1)) return null;
  const window = seqs.slice(index + 1, index + 5);
  const alt1Seq = window.find((s) => hasRag(s.rags, "alt-1"));
  const alt2Seq = window.find((s) => hasRag(s.rags, "alt-2"));
  const withPair = alt1Seq !== undefined && alt2Seq !== undefined;
  const adjacentPair = withPair && window.length >= 2 && hasRag(window[0]!.rags, "alt-1") && hasRag(window[1]!.rags, "alt-2");
  let inversion = false;
  if (withPair) {
    const c1 = scalarValue(alt1Seq!.rags, "confidence");
    const c2 = scalarValue(alt2Seq!.rags, "confidence");
    if (c1 !== null && c2 !== null && c1 < c2) inversion = true;
  }
  return {
    withPair,
    adjacentPair,
    oneOnly: !withPair && (alt1Seq !== undefined || alt2Seq !== undefined),
    none: !withPair && alt1Seq === undefined && alt2Seq === undefined,
    inversion,
  };
}

/** `^alt-1` sequences with no `^idea` sequence among the three top-level sequences before them. */
export function orphanAlt1Count(seqs: readonly Sequence[]): number {
  let count = 0;
  for (let i = 0; i < seqs.length; i++) {
    if (!hasRag(seqs[i]!.rags, "alt-1")) continue;
    const start = Math.max(0, i - 3);
    let precededByIdea = false;
    for (let k = start; k < i; k++) {
      if (hasRag(seqs[k]!.rags, "idea")) {
        precededByIdea = true;
        break;
      }
    }
    if (!precededByIdea) count++;
  }
  return count;
}

/** Top-level sequences carrying a `^triple(` meta-tree anywhere in their rags. */
export function tripleUseCount(seqs: readonly Sequence[]): number {
  return seqs.filter((s) => hasRag(s.rags, "triple", "meta")).length;
}

export interface SourceCounts {
  sequences: number;
  eligible: number;
  withPair: number;
  adjacentPair: number;
  oneOnly: number;
  none: number;
  inversions: number;
  orphans: number;
  tripleUses: number;
}

/** The full per-file measurement, over already-read text: fence-strip, walk, classify every idea. */
export function analyzeSource(source: string): SourceCounts {
  const seqs = topLevelSequences(stripFencedCode(source));
  let eligible = 0;
  let withPair = 0;
  let adjacentPair = 0;
  let oneOnly = 0;
  let none = 0;
  let inversions = 0;
  for (let i = 0; i < seqs.length; i++) {
    const outcome = classifyIdea(seqs, i);
    if (outcome === null) continue;
    eligible++;
    if (outcome.withPair) withPair++;
    if (outcome.adjacentPair) adjacentPair++;
    if (outcome.oneOnly) oneOnly++;
    if (outcome.none) none++;
    if (outcome.inversion) inversions++;
  }
  return {
    sequences: seqs.length,
    eligible,
    withPair,
    adjacentPair,
    oneOnly,
    none,
    inversions,
    orphans: orphanAlt1Count(seqs),
    tripleUses: tripleUseCount(seqs),
  };
}

export interface FileCounts extends SourceCounts {
  path: string;
  size: number;
}

export function analyzeFile(root: string, relPath: string): FileCounts {
  const abs = join(root, relPath);
  const source = readFileSync(abs, "utf8");
  const size = statSync(abs).size;
  return { path: relPath, size, ...analyzeSource(source) };
}

function walkRn(dir: string, root: string, out: string[]): void {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names.sort()) {
    const p = join(dir, name);
    let st;
    try {
      st = statSync(p);
    } catch {
      continue; // dangling symlink
    }
    if (st.isDirectory()) {
      if (SKIP_SEGMENTS.has(name)) continue;
      walkRn(p, root, out);
    } else if (name.endsWith(".rn") && name !== "README.rn") {
      out.push(relative(root, p));
    }
  }
}

/**
 * Every `.rn` file under the five corpus directories that exist at `root`, README.rn
 * files and any node_modules/.worktrees/.git/.claude/dist/test/fixtures path segment
 * excluded, sorted.
 */
export function corpusFiles(root: string): string[] {
  const out: string[] = [];
  for (const dir of CORPUS_DIRS) {
    const abs = join(root, dir);
    if (existsSync(abs)) walkRn(abs, root, out);
  }
  return out.filter((p) => !p.startsWith(`${PROGRAM_DIR}/`)).sort((a, b) => a.localeCompare(b));
}

/**
 * {<The instrument does not measure itself. research/stack-sprints holds this spine's own
 * requests, readings, judgments and findings, and every request the cycle writes would move
 * the next reading, mint a new key and leave the sprint blocked forever — which is what the
 * first seven runs did until the merge gate read the run store. ^contract ^self-excluded>}
 */
export const PROGRAM_DIR = "research/stack-sprints";

function topDirOf(relPath: string): CorpusDir | null {
  const seg = relPath.split("/")[0] ?? "";
  return (CORPUS_DIRS as readonly string[]).includes(seg) ? (seg as CorpusDir) : null;
}

export function report(files: readonly FileCounts[]): SpineReport {
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));
  let sequences = 0;
  let eligible = 0;
  let withPair = 0;
  let adjacentPair = 0;
  let oneOnly = 0;
  let none = 0;
  let inversions = 0;
  let orphans = 0;
  let tripleUses = 0;
  const perDir = new Map<CorpusDir, { eligible: number; withPair: number }>();
  for (const d of CORPUS_DIRS) perDir.set(d, { eligible: 0, withPair: 0 });
  for (const f of sorted) {
    sequences += f.sequences;
    eligible += f.eligible;
    withPair += f.withPair;
    adjacentPair += f.adjacentPair;
    oneOnly += f.oneOnly;
    none += f.none;
    inversions += f.inversions;
    orphans += f.orphans;
    tripleUses += f.tripleUses;
    const dir = topDirOf(f.path);
    if (dir !== null) {
      const bucket = perDir.get(dir)!;
      bucket.eligible += f.eligible;
      bucket.withPair += f.withPair;
    }
  }
  if (eligible === 0) throw new Error("no eligible ideas (an ^idea sequence at confidence below 1) found in the scanned corpus");
  const adjacencyBreaks = withPair - adjacentPair;
  const compliance = withPair / eligible;
  const evidence = ["measured"];
  if (compliance < 0.9) evidence.push("compliance-under-90-percent");
  if (adjacencyBreaks > 0) evidence.push("adjacency-breaks-present");
  if (inversions > 0) evidence.push("ordinal-inversions-present");
  const fields: Record<string, string | number> = {
    "files-scanned": sorted.length,
    sequences,
    eligible,
    "with-pair": withPair,
    "adjacent-pair": adjacentPair,
    "adjacency-breaks": adjacencyBreaks,
    "one-only": oneOnly,
    none,
    inversions,
    orphans,
    "triple-uses": tripleUses,
  };
  for (const d of CORPUS_DIRS) {
    const bucket = perDir.get(d)!;
    fields[`${d}-eligible`] = bucket.eligible;
    fields[`${d}-with-pair`] = bucket.withPair;
  }
  return {
    sprint: "convention-compliance",
    metric: "ideas-with-both-alternatives",
    value: compliance,
    unit: "fraction",
    direction: "higher",
    fields,
    summary: {
      "files-scanned": sorted.length,
      eligible,
      "with-pair": withPair,
      "adjacent-pair": adjacentPair,
      "adjacency-breaks": adjacencyBreaks,
      inversions,
      orphans,
      "triple-uses": tripleUses,
      compliance,
    },
    evidence,
    inputsDigest: sha256(sorted.flatMap((f) => [f.path, f.size])),
    precision: 3,
  };
}

export function measure(args: SpineArgs): SpineReport {
  if (!existsSync(args.root)) throw new Error(`root ${args.root} does not exist`);
  const files = corpusFiles(args.root).map((rel) => analyzeFile(args.root, rel));
  return report(files);
}

if (import.meta.main) {
  process.exit(await runSpine(process.argv.slice(2), "research/stack-sprints/readings/convention-compliance.rn", measure));
}
