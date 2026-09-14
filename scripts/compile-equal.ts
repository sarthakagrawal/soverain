#!/usr/bin/env bun
/**
 * `compile-equal` — does an annotated renown document still compile to the exact
 * bytes of the document it annotates?
 *
 * {<The spine of layer zero, generalized. Annotating another author's file means
 * wrapping his prose in sequences and hanging handles off them; the one property
 * that makes the result trustworthy is that `renown compile` of the annotation
 * returns his file unchanged, byte for byte. This script takes the annotated path
 * and the source path and exits 0 only when that holds. It prints both sha256
 * digests always, and on a mismatch a unified diff whose every line ends in a
 * visible marker, because the byte that moves in practice is a space. ^contract ^why-it-exists>}
 *
 * {<The grammar directive. An annotated file in this repository opens with the
 * renown grammar directive and the author's file does not; compiling the directive
 * leaves an empty line where it stood. Each side therefore loses the first line of
 * its own compiled output when its own first source line opens with the shebang
 * bytes — per side, not only on the annotated one, so that annotating a file that
 * already carries a directive is not reported as a difference it does not have.
 * With a source that carries none, which is the case this was built for, the rule
 * reduces to the one the task states. The dropped line is kept and reported, and a
 * dropped line that is not empty is a warning: it means the compiler did not erase
 * the directive and real bytes were discarded. ^contract ^shebang ^per-side>}
 *
 * {<^why In process, not spawned. `compileWithMap` is on the public surface of
 * the renown index package — the barrel at packages/renown-index/src/index.ts
 * re-exports it under section 2.4 of the r1 interface contract — so the comparison
 * calls the same function the `compile` verb calls, with no subprocess, no stdout
 * round trip and no chance of a shell mangling a trailing byte. What the CLI does
 * NOT export is its profile resolution: `resolveParser` is private to
 * packages/renown-index/src/compile.ts. The two native branches of it are three
 * lines over `profileForPath`, `parseDocument`, `markdownProfile` and `textProfile`,
 * all of them public in renown-core, so they are rebuilt here rather than reached
 * for through a deep import. The one branch not rebuilt is the lazy code-host seam,
 * which needs a package that is not installed; a path with no native profile is
 * refused with the checker's own RN101 wording instead of being guessed at.
 * ^why ^in-process ^public-surface>}
 *
 * {<Both imports are by package name, and the reason is a type identity and not a
 * preference. Written first as relative paths to the two barrels, the script did
 * not compile under --strict: renown-index's own modules import renown-core by
 * package name, so `compileWithMap` expects a parser built from the package's
 * declaration types while a relative import yields the source's, and renown-core's
 * identifiers are branded — the same interface under two module identities is two
 * incompatible types. Importing both by name puts every renown type on one
 * identity. At run time bun's own export condition on each package resolves the
 * name to that package's `src/index.ts`, which is the in-process call the task
 * asks for; nothing is spawned either way. ^why ^one-type-identity ^branded-types>}
 *
 * {<Exit codes: 0 the two compile to the same bytes, 1 they do not and the diff
 * says where, 2 the comparison could not be made — a diagnostic, an unreadable
 * path, or bad arguments. A caller can therefore tell "his bytes changed" from "I
 * could not check", which a boolean cannot. ^contract ^exit-codes ^three-outcomes>}
 *
 * {<What this cannot see, stated here and in the sprint's tissue: compile-equality
 * proves the prose is his and proves nothing about the annotation. A file whose
 * every handle sits on the wrong sequence compiles to exactly the same bytes and
 * passes. ^limits ^blind-spot>}
 *
 * Pure core (`catV`, `unifiedDiff`, `dropFirstLine`, `compileSide`, `compileEqual`,
 * `renderOutcome`); IO shell (`main`).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import {
  markdownProfile,
  parseDocument,
  profileForPath,
  textProfile,
  type HostProfile,
  type RenownDiagnostic,
} from "@soverain/renown-core";
import { compileWithMap, type DocumentParser } from "@soverain/renown-index";

// ─── Byte markers ────────────────────────────────────────────────────────────

/**
 * {<One line rendered the way `cat -v -t` renders it, over its UTF-8 bytes: a
 * control byte becomes a caret and a letter, delete becomes caret question mark, a
 * byte at or above 0x80 becomes the meta form and then the same rendering of the
 * byte less 0x80, and a tab becomes its caret form rather than staying an invisible
 * tab. Everything printable is itself. The caller appends the end-of-line marker; a
 * trailing space is then the difference between two renderings that differ by one
 * character, which is the whole reason this function exists. ^contract ^cat-v>}
 */
export function catV(line: string): string {
  let out = "";
  for (const byte of new TextEncoder().encode(line)) out += catVByte(byte);
  return out;
}

function catVByte(byte: number): string {
  if (byte >= 0x80) return `M-${catVByte(byte - 0x80)}`;
  if (byte === 0x7f) return "^?";
  if (byte < 0x20) return `^${String.fromCharCode(byte + 0x40)}`;
  return String.fromCharCode(byte);
}

// ─── Lines ───────────────────────────────────────────────────────────────────

interface Line {
  readonly text: string;
  /** True on the last line of a text that does not end in a newline. */
  readonly nonl: boolean;
}

/**
 * {<Lines, with the absence of a final newline carried on the last one rather than
 * dropped. Two texts differing only in that byte are different texts, and a diff
 * that cannot say so would call his file and an annotation of it equal. ^contract ^final-newline>}
 */
function splitLines(text: string): Line[] {
  if (text.length === 0) return [];
  const raw = text.split("\n");
  const complete = text.endsWith("\n");
  const lines = complete ? raw.slice(0, -1) : raw;
  return lines.map((t, index) => ({ text: t, nonl: !complete && index === lines.length - 1 }));
}

const keyOf = (line: Line): string => (line.nonl ? `${line.text} nonl` : line.text);

const NO_NEWLINE = "\\ No newline at end of file";

function renderLine(mark: string, line: Line): string[] {
  const body = `${mark}${catV(line.text)}${line.nonl ? "" : "$"}`;
  return line.nonl ? [body, NO_NEWLINE] : [body];
}

// ─── The diff ────────────────────────────────────────────────────────────────

interface Op {
  readonly mark: " " | "-" | "+";
  readonly a: number;
  readonly b: number;
}

/**
 * {<Above this many cells the longest-common-subsequence table is refused and the
 * differing middle is reported as one block replaced by another. The common prefix
 * and suffix are trimmed first, so the middle is the genuinely divergent part and
 * two files that differ in a handful of lines never approach the cap however long
 * they are. A refusal is honest and bounded; a table of a billion cells is neither.
 * ^contract ^bounded>}
 */
export const LCS_CELL_CAP = 1_000_000;

/**
 * A unified diff of two texts, every line marked. `aLabel` and `bLabel` head the
 * two file lines. Identical texts produce the empty string.
 */
export function unifiedDiff(a: string, b: string, aLabel: string, bLabel: string, context = 3): string {
  const left = splitLines(a);
  const right = splitLines(b);
  const ka = left.map(keyOf);
  const kb = right.map(keyOf);

  let prefix = 0;
  while (prefix < ka.length && prefix < kb.length && ka[prefix] === kb[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < ka.length - prefix &&
    suffix < kb.length - prefix &&
    ka[ka.length - 1 - suffix] === kb[kb.length - 1 - suffix]
  ) {
    suffix++;
  }

  const midA = ka.slice(prefix, ka.length - suffix);
  const midB = kb.slice(prefix, kb.length - suffix);
  if (midA.length === 0 && midB.length === 0) return "";

  const ops: Op[] = [];
  for (let i = 0; i < prefix; i++) ops.push({ mark: " ", a: i, b: i });
  ops.push(...middleOps(midA, midB, prefix, prefix));
  for (let i = 0; i < suffix; i++) {
    ops.push({ mark: " ", a: ka.length - suffix + i, b: kb.length - suffix + i });
  }

  return renderHunks(ops, left, right, aLabel, bLabel, context);
}

function middleOps(midA: readonly string[], midB: readonly string[], aOff: number, bOff: number): Op[] {
  const n = midA.length;
  const m = midB.length;
  const ops: Op[] = [];
  if (n * m > LCS_CELL_CAP) {
    for (let i = 0; i < n; i++) ops.push({ mark: "-", a: aOff + i, b: -1 });
    for (let j = 0; j < m; j++) ops.push({ mark: "+", a: -1, b: bOff + j });
    return ops;
  }

  const width = m + 1;
  const lcs = new Int32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * width + j] =
        midA[i] === midB[j]
          ? (lcs[(i + 1) * width + j + 1] as number) + 1
          : Math.max(lcs[(i + 1) * width + j] as number, lcs[i * width + j + 1] as number);
    }
  }

  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (midA[i] === midB[j]) {
      ops.push({ mark: " ", a: aOff + i, b: bOff + j });
      i++;
      j++;
    } else if ((lcs[(i + 1) * width + j] as number) >= (lcs[i * width + j + 1] as number)) {
      ops.push({ mark: "-", a: aOff + i, b: -1 });
      i++;
    } else {
      ops.push({ mark: "+", a: -1, b: bOff + j });
      j++;
    }
  }
  while (i < n) ops.push({ mark: "-", a: aOff + i++, b: -1 });
  while (j < m) ops.push({ mark: "+", a: -1, b: bOff + j++ });
  return ops;
}

function renderHunks(
  ops: readonly Op[],
  left: readonly Line[],
  right: readonly Line[],
  aLabel: string,
  bLabel: string,
  context: number,
): string {
  const changes: number[] = [];
  for (let i = 0; i < ops.length; i++) if ((ops[i] as Op).mark !== " ") changes.push(i);
  if (changes.length === 0) return "";

  // Lines of each side consumed before each op, for the hunk headers.
  const aBefore = new Int32Array(ops.length + 1);
  const bBefore = new Int32Array(ops.length + 1);
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i] as Op;
    aBefore[i + 1] = (aBefore[i] as number) + (op.mark === "+" ? 0 : 1);
    bBefore[i + 1] = (bBefore[i] as number) + (op.mark === "-" ? 0 : 1);
  }

  const out: string[] = [`--- ${aLabel}`, `+++ ${bLabel}`];
  let cursor = 0;
  while (cursor < changes.length) {
    let last = cursor;
    while (last + 1 < changes.length && (changes[last + 1] as number) - (changes[last] as number) <= context * 2) {
      last++;
    }
    const start = Math.max(0, (changes[cursor] as number) - context);
    const end = Math.min(ops.length - 1, (changes[last] as number) + context);

    let aCount = 0;
    let bCount = 0;
    for (let i = start; i <= end; i++) {
      const op = ops[i] as Op;
      if (op.mark !== "+") aCount++;
      if (op.mark !== "-") bCount++;
    }
    const aStart = aCount === 0 ? (aBefore[start] as number) : (aBefore[start] as number) + 1;
    const bStart = bCount === 0 ? (bBefore[start] as number) : (bBefore[start] as number) + 1;
    out.push(`@@ -${aStart},${aCount} +${bStart},${bCount} @@`);

    for (let i = start; i <= end; i++) {
      const op = ops[i] as Op;
      const line = op.mark === "+" ? (right[op.b] as Line) : (left[op.a] as Line);
      out.push(...renderLine(op.mark, line));
    }
    cursor = last + 1;
  }
  return out.join("\n");
}

// ─── Compiling one side ──────────────────────────────────────────────────────

export type ProfileName = "markdown" | "text";

export interface Side {
  readonly path: string;
  readonly compiled: string;
  readonly digest: string;
  /** True when this side's own first source line opened with the shebang bytes. */
  readonly shebangDropped: boolean;
  /** The compiled line the drop removed — empty when the directive erased cleanly. */
  readonly droppedLine: string | null;
}

export type CompileEqualOutcome =
  | { readonly kind: "equal"; readonly annotated: Side; readonly source: Side }
  | { readonly kind: "differ"; readonly annotated: Side; readonly source: Side; readonly diff: string }
  | { readonly kind: "diagnostics"; readonly path: string; readonly lines: readonly string[] }
  | { readonly kind: "unreadable"; readonly path: string; readonly message: string };

type SideOutcome =
  | { readonly ok: true; readonly side: Side }
  | {
      readonly ok: false;
      readonly failure: Extract<CompileEqualOutcome, { kind: "diagnostics" | "unreadable" }>;
    };

export function dropFirstLine(text: string): { text: string; dropped: string } {
  const newline = text.indexOf("\n");
  if (newline < 0) return { text: "", dropped: text };
  return { text: text.slice(newline + 1), dropped: text.slice(0, newline) };
}

function nativeParser(profile: HostProfile): DocumentParser {
  return {
    profileName: profile.name,
    parse: (source, documentId) => parseDocument(source, { documentId, profile }),
  };
}

function resolveProfile(path: string, requested: ProfileName | undefined): HostProfile | null {
  if (requested === "markdown") return markdownProfile;
  if (requested === "text") return textProfile;
  return profileForPath(path);
}

function renderDiagnostic(path: string, diagnostic: RenownDiagnostic): string {
  const where = diagnostic.span === null ? path : `${path}:${diagnostic.span.startLine}`;
  return `${where}: ${diagnostic.severity} ${diagnostic.code}: ${diagnostic.message}`;
}

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** Reads, compiles and drops the grammar-directive line; never throws. */
export function compileSide(path: string, requested?: ProfileName): SideOutcome {
  let source: string;
  try {
    source = readFileSync(path, "utf8");
  } catch (error) {
    const message = error instanceof Error ? error.message : `cannot read '${path}'`;
    return { ok: false, failure: { kind: "unreadable", path, message } };
  }

  const profile = resolveProfile(path, requested);
  if (profile === null) {
    return {
      ok: false,
      failure: {
        kind: "diagnostics",
        path,
        lines: [`${path}: error RN101: no host profile for '${path}'; pass --profile <markdown|text>`],
      },
    };
  }

  const outcome = compileWithMap(source, path, nativeParser(profile));
  if (!outcome.ok) {
    return {
      ok: false,
      failure: {
        kind: "diagnostics",
        path,
        lines: outcome.diagnostics.map((d) => renderDiagnostic(path, d)),
      },
    };
  }

  const shebang = source.startsWith("#!");
  const { text, dropped } = shebang ? dropFirstLine(outcome.output) : { text: outcome.output, dropped: null };
  return {
    ok: true,
    side: { path, compiled: text, digest: sha256(text), shebangDropped: shebang, droppedLine: dropped },
  };
}

/** The whole comparison: the annotated path against the source path. */
export function compileEqual(annotatedPath: string, sourcePath: string, requested?: ProfileName): CompileEqualOutcome {
  const annotated = compileSide(annotatedPath, requested);
  if (!annotated.ok) return annotated.failure;
  const source = compileSide(sourcePath, requested);
  if (!source.ok) return source.failure;

  if (annotated.side.compiled === source.side.compiled) {
    return { kind: "equal", annotated: annotated.side, source: source.side };
  }
  return {
    kind: "differ",
    annotated: annotated.side,
    source: source.side,
    diff: unifiedDiff(
      annotated.side.compiled,
      source.side.compiled,
      label("annotated", annotated.side),
      label("source", source.side),
    ),
  };
}

// ─── The report ──────────────────────────────────────────────────────────────

const LEGEND =
  "  markers: a line ends at its dollar sign, so a trailing space shows in front of it;\n" +
  "  a tab and any other control or high byte take their cat -v caret or meta form.\n";

function label(role: string, side: Side): string {
  return `${role} ${side.path} (compiled${side.shebangDropped ? ", grammar-directive line dropped" : ""})`;
}

function header(annotated: Side, source: Side): string {
  const note = (side: Side) => (side.shebangDropped ? "  (grammar-directive line dropped)" : "");
  return (
    "compile-equal\n" +
    `  annotated  ${annotated.digest}  ${annotated.path}${note(annotated)}\n` +
    `  source     ${source.digest}  ${source.path}${note(source)}\n`
  );
}

/**
 * {<A dropped line that is not empty is reported on stderr and does not change the
 * verdict: it says the compiler left the directive's bytes in place and this script
 * discarded them, which is a fact the reader needs and not a failure this script is
 * entitled to declare. ^contract ^warn-do-not-decide>}
 */
function warnings(...sides: readonly Side[]): string {
  let out = "";
  for (const side of sides) {
    if (side.droppedLine !== null && side.droppedLine.length > 0) {
      out += `compile-equal: warning: ${side.path} — the dropped first line was not empty: ${catV(side.droppedLine)}$\n`;
    }
  }
  return out;
}

export function renderOutcome(outcome: CompileEqualOutcome): { stdout: string; stderr: string; code: number } {
  switch (outcome.kind) {
    case "equal":
      return {
        stdout: `${header(outcome.annotated, outcome.source)}  EQUAL\n`,
        stderr: warnings(outcome.annotated, outcome.source),
        code: 0,
      };
    case "differ":
      return {
        stdout: `${header(outcome.annotated, outcome.source)}  DIFFER\n${LEGEND}${outcome.diff}\n`,
        stderr: warnings(outcome.annotated, outcome.source),
        code: 1,
      };
    case "diagnostics":
      return { stdout: "", stderr: `${outcome.lines.join("\n")}\n`, code: 2 };
    case "unreadable":
      return { stdout: "", stderr: `compile-equal: ${outcome.message}\n`, code: 2 };
  }
}

// ─── The shell ───────────────────────────────────────────────────────────────

const USAGE =
  "usage: bun run scripts/compile-equal.ts <annotated.rn> <source.rn> [--profile markdown|text]\n" +
  "  exit 0 the two compile to the same bytes; 1 they do not; 2 the check could not be made\n";

export function main(argv: readonly string[]): number {
  const positionals: string[] = [];
  let requested: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string;
    if (arg === "--profile") {
      requested = argv[i + 1];
      i++;
      continue;
    }
    if (arg.startsWith("--")) {
      process.stderr.write(`compile-equal: unknown option '${arg}'\n${USAGE}`);
      return 2;
    }
    positionals.push(arg);
  }

  if (positionals.length !== 2) {
    process.stderr.write(`compile-equal: expected two paths, got ${positionals.length}\n${USAGE}`);
    return 2;
  }
  if (requested !== undefined && requested !== "markdown" && requested !== "text") {
    process.stderr.write(`compile-equal: unknown profile '${requested}'; usage below\n${USAGE}`);
    return 2;
  }

  const rendered = renderOutcome(compileEqual(positionals[0] as string, positionals[1] as string, requested));
  if (rendered.stdout.length > 0) process.stdout.write(rendered.stdout);
  if (rendered.stderr.length > 0) process.stderr.write(rendered.stderr);
  return rendered.code;
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
