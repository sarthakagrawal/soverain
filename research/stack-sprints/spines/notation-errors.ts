import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";

import { bucket, runSpine, sha256, type SpineArgs, type SpineReport } from "../harness/evidence.ts";
import { markdownProfile, parseDocument, profileForPath, type DocumentId } from "../../../packages/renown-core/src/index.ts";

/**
 * notation-errors — the spine for his sixth example: the process-integrity corpus adjudicated
 * 241 incidents and found notation errors — renown name-grammar failures — to be 22 percent of
 * them, the fleet's largest mechanical failure, produced by the program's own author while
 * recording the class.
 *
 * {<Two instruments, not one, because the grammar itself has two ways to fail. A glued
 * letter-digit run (`^k1`, `^alt1`) does not fail `parseDocument` — `scanRagName` stops at the
 * letter-to-digit boundary and the trailing digits are read as a bare-integer modifier, so `^k1`
 * parses clean as name `k` with modifier `1`. It is a silent misparse, not a diagnostic, so the
 * parser cannot find it; only a text scan can. A digit that opens a meta-tree child (`^source
 * (2026-x)`) usually DOES fail the parser — verified empirically against this source: a digit or
 * hyphen directly after the open paren is read as an attempted interval modifier and rejected
 * (RN004), and a digit-led second child breaks the tag list before its closing paren (RN007) —
 * but the regex counter is independent of the parser on purpose, so a future grammar change that
 * stops rejecting these does not silently blind this instrument. ^contract ^two-instruments>}
 *
 * {<The file set is every tracked `.rn` file: `git ls-files -z -- '*.rn'` from `--root`, falling
 * back to a directory walk when git fails or finds nothing. `--files <dir>` forces the walk of
 * that directory instead, for tests. Each file is parsed once, in process, with
 * `profileForPath(path) ?? markdownProfile` — the corpus is ~1,140 files and the whole pass
 * completes in well under a second locally; the summary buckets it for a stable judge key.
 * ^contract ^file-set ^in-process>}
 *
 * {<Per-file exact numbers are not carried — the four totals and the per-code diagnostic tally
 * are enough to act on, plus the first ten failing paths so a reader has somewhere to start.
 * The summary carries only counts, the top three diagnostic codes, and a bucketed parse time,
 * so the judge key is stable across runs over an unchanged tree. ^contract ^canonical>}
 */

const SKIP_DIRS = new Set(["node_modules", ".worktrees", ".git", ".claude", "dist", "coverage"]);

/**
 * A name-plus-digit glue: a letter immediately followed by a digit with no separating hyphen or
 * underscore, anywhere in a rag's name run. This is deliberately NOT the transcription
 * `\^[a-z][a-z-]*[a-z][0-9]` the corpus's own example text carries — that pattern requires two
 * letters and so misses the single-letter case `^k1` it names as its own canonical example
 * (verified: `/\^[a-z][a-z-]*[a-z][0-9]/.test("^k1")` is `false`). The letter before the digit
 * may be the name's only letter (`^k1`) or its last one after more letters and legitimate
 * hyphen segments (`^good-thing2`); a digit reached only through a hyphen (`^r-002`, `^t-2`) is
 * valid grammar and must not match.
 */
export const GLUED_DIGIT_RAG: RegExp = /\^[a-z](?:[a-z-]*[a-z])?[0-9]/g;

export function countGluedDigitRags(text: string): number {
  return (text.match(GLUED_DIGIT_RAG) ?? []).length;
}

/** One `^name(...)` meta-tree, its parenthesized argument list captured for splitting. */
const META_TREE = /\^[a-z][a-z-]*\(([^()]*)\)/g;
const LEADS_WITH_DIGIT = /^\s*[0-9]/;

/**
 * A meta-tree child beginning with a digit — `^source(2026-x)` (its one child) or `^cites
 * (a,2026)` (its second child) — counted once per offending child, not once per tree, so a tree
 * with two bad children counts twice. `^source(x-2026)` does not count: its one child begins
 * with the letter `x`, and the digit run is a legitimate hyphen segment inside that child, not a
 * second child in its own right.
 */
export function countDigitLedChildren(text: string): number {
  let count = 0;
  for (const m of text.matchAll(META_TREE)) {
    const inner = m[1] ?? "";
    for (const child of inner.split(",")) if (LEADS_WITH_DIGIT.test(child)) count++;
  }
  return count;
}

const CORPUS_NAME = "soverain2";
/** The corpus's own name, glued to its digit, directly after a caret or anywhere inside a meta-tree's parens. */
const CORPUS_NAME_COLLISION = new RegExp(`\\^[a-z-]*${CORPUS_NAME}|\\^[a-z][a-z-]*\\([^()]*${CORPUS_NAME}[^()]*\\)`, "g");

export function countCorpusNameCollisions(text: string): number {
  return (text.match(CORPUS_NAME_COLLISION) ?? []).length;
}

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;
const FENCE_CLOSE = /^ {0,3}(`+|~+)\s*$/;

/** Blanks the content of every fenced code block, line by line, so the three counters above never read one. */
export function stripFencedCode(text: string): string {
  let marker: string | null = null;
  return text
    .split("\n")
    .map((line) => {
      if (marker === null) {
        const open = FENCE_OPEN.exec(line);
        if (open === null) return line;
        marker = (open[1] as string)[0]!;
        return "";
      }
      const close = FENCE_CLOSE.exec(line);
      if (close !== null && (close[1] as string)[0] === marker) marker = null;
      return "";
    })
    .join("\n");
}

function walk(dir: string, root: string, out: string[]): void {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names.sort()) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    let st;
    try {
      st = statSync(p);
    } catch {
      continue;
    }
    if (st.isDirectory()) walk(p, root, out);
    else if (name.endsWith(".rn")) out.push(relative(root, p));
  }
}

/** A directory walk for `.rn` files, skipping dependencies, worktrees and build output. Sorted. */
export function walkRnFiles(root: string): string[] {
  const out: string[] = [];
  walk(root, root, out);
  return out.sort();
}

/** `git ls-files -z -- '*.rn'` from `root`; `[]` when git fails or the tree holds none. Sorted. */
export function listTrackedRnFiles(root: string): string[] {
  try {
    const proc = Bun.spawnSync(["git", "ls-files", "-z", "--", "*.rn"], { cwd: root });
    if (proc.exitCode !== 0) return [];
    return new TextDecoder()
      .decode(proc.stdout)
      .split("\0")
      .filter((s) => s.length > 0)
      .sort();
  } catch {
    return [];
  }
}

/** `filesDir` forces a walk of that directory (tests); otherwise git, falling back to a walk of `root`. */
export function listRnFiles(root: string, filesDir: string | null): { scanRoot: string; files: string[] } {
  if (filesDir !== null) return { scanRoot: filesDir, files: walkRnFiles(filesDir) };
  const tracked = listTrackedRnFiles(root);
  if (tracked.length > 0) return { scanRoot: root, files: tracked };
  return { scanRoot: root, files: walkRnFiles(root) };
}

export interface ParseTally {
  failing: string[];
  diagnosticsTotal: number;
  /** Lowercase RnCode, e.g. `rn004`, to occurrence count. */
  byCode: Record<string, number>;
}

/** Parses every file in process; a file fails when `parseDocument` returns `ok: false`. */
export function tallyParse(scanRoot: string, files: readonly string[]): ParseTally {
  const failing: string[] = [];
  const byCode: Record<string, number> = {};
  let diagnosticsTotal = 0;
  for (const rel of files) {
    const source = readFileSync(join(scanRoot, rel), "utf8");
    const profile = profileForPath(rel) ?? markdownProfile;
    const outcome = parseDocument(source, { documentId: rel as DocumentId, profile });
    if (!outcome.ok) {
      failing.push(rel);
      for (const d of outcome.diagnostics) {
        diagnosticsTotal++;
        const code = d.code.toLowerCase();
        byCode[code] = (byCode[code] ?? 0) + 1;
      }
    }
  }
  failing.sort();
  return { failing, diagnosticsTotal, byCode };
}

export interface Tally {
  files: number;
  failing: string[];
  diagnosticsTotal: number;
  byCode: Record<string, number>;
  gluedDigitRags: number;
  digitLedChildren: number;
  corpusNameCollisions: number;
  parseMs: number;
  inputsDigest: string;
}

/** The pure report builder: no IO, so a test can hand it a synthetic tally. */
export function report(t: Tally): SpineReport {
  const evidence = ["measured"];
  if (t.failing.length > 0) evidence.push("check-failures-present");
  if (t.gluedDigitRags > 0) evidence.push("glued-digit-rags-present");
  if (t.digitLedChildren > 0) evidence.push("digit-led-children-present");

  const fields: Record<string, string | number> = {
    files: t.files,
    failing: t.failing.length,
    diagnostics: t.diagnosticsTotal,
    "glued-digit-rags": t.gluedDigitRags,
    "digit-led-children": t.digitLedChildren,
    "corpus-name-collisions": t.corpusNameCollisions,
    "parse-ms": Number(t.parseMs.toFixed(3)),
  };
  for (const code of Object.keys(t.byCode).sort()) fields[`code-${code}`] = t.byCode[code]!;
  for (let i = 0; i < Math.min(10, t.failing.length); i++) fields[`failing-${i + 1}`] = t.failing[i]!;

  const topCodes =
    Object.entries(t.byCode)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 3)
      .map(([code, count]) => `${code}:${count}`)
      .join(",") || "none";

  return {
    sprint: "notation-errors",
    metric: "tracked-rn-files-failing-check",
    value: t.failing.length,
    unit: "count",
    direction: "lower",
    fields,
    summary: {
      files: Math.round(t.files / 10) * 10,
      failing: t.failing.length,
      diagnostics: t.diagnosticsTotal,
      "top-codes": topCodes,
      "glued-digit-rags": t.gluedDigitRags,
      "digit-led-children": t.digitLedChildren,
      "corpus-name-collisions": t.corpusNameCollisions,
      "parse-time": bucket(t.parseMs, [5000, 30000, 120000], ["under-5-seconds", "under-30-seconds", "under-2-minutes", "over-2-minutes"]),
    },
    evidence,
    inputsDigest: t.inputsDigest,
    precision: 3,
  };
}

export function measure(args: SpineArgs): SpineReport {
  const filesArg = args.rest["files"];
  const filesDir = filesArg !== undefined ? (isAbsolute(filesArg) ? filesArg : resolve(args.root, filesArg)) : null;
  if (filesDir !== null && !existsSync(filesDir)) throw new Error(`--files directory ${filesDir} does not exist`);
  if (filesDir === null && !existsSync(args.root)) throw new Error(`root ${args.root} does not exist`);

  const { scanRoot, files } = listRnFiles(args.root, filesDir);
  if (files.length === 0) throw new Error(`no tracked .rn files found under ${scanRoot}`);

  const start = performance.now();
  const { failing, diagnosticsTotal, byCode } = tallyParse(scanRoot, files);

  let gluedDigitRags = 0;
  let digitLedChildren = 0;
  let corpusNameCollisions = 0;
  const sizes: Array<[string, number]> = [];
  for (const rel of files) {
    const source = readFileSync(join(scanRoot, rel), "utf8");
    sizes.push([rel, Buffer.byteLength(source, "utf8")]);
    const stripped = stripFencedCode(source);
    gluedDigitRags += countGluedDigitRags(stripped);
    digitLedChildren += countDigitLedChildren(stripped);
    corpusNameCollisions += countCorpusNameCollisions(stripped);
  }
  const parseMs = performance.now() - start;
  sizes.sort((a, b) => a[0].localeCompare(b[0]));

  return report({
    files: files.length,
    failing,
    diagnosticsTotal,
    byCode,
    gluedDigitRags,
    digitLedChildren,
    corpusNameCollisions,
    parseMs,
    inputsDigest: sha256(sizes.flatMap(([p, s]) => [p, s])),
  });
}

if (import.meta.main) {
  process.exit(await runSpine(process.argv.slice(2), "research/stack-sprints/readings/notation-errors.rn", measure));
}
