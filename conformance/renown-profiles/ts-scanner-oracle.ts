/**
 * Differential conformance oracle for the ts-js host scanner — the closure
 * evidence the F1 review requires after three refuted fixes (enumerated
 * vectors are done; the property is now checked against an independent
 * reference lexer).
 *
 * Reference: the root `typescript` devDependency, driven WITH grammar
 * context — `createSourceFile` (ScriptTarget.Latest, ScriptKind.TS, no JSX),
 * whose parser rescans `/` as regex exactly where ECMA grammar expects an
 * expression; comment trivia is then enumerated as the leading comment
 * ranges over the parsed token tiling (every comment precedes exactly one
 * token or the EndOfFileToken). A bare `createScanner` trivia scan is NOT a
 * usable reference: it is context-free about `/` and shares our scanner's
 * division blindness — on the ASI probe (`debugger` newline `/[//]x/…`) it
 * reads the in-class `//` as a comment too, and the oracle would certify the
 * divergence. THE PROPERTY (r1 §3.1.2 H11, stated differentially): every
 * byte the profiles scanner classifies prose must lie within a reference
 * comment trivia range. Prose-SHRINKING divergences are allowed — our scanner may hide
 * genuine comments as opaque (the published false-negative direction) or
 * fail the whole scan loudly with RN102; prose-GROWING never: a prose byte
 * the reference lexer does not consider comment trivia is possible program
 * text exposed as prose, the forbidden direction.
 *
 * The reference works in UTF-16 char offsets; our regions are UTF-8 byte
 * offsets. Reference spans are converted through a char→byte prefix map
 * (mirror of the package's private byteMapper — the byte arithmetic is part
 * of the seam under test, so the oracle carries its own copy).
 *
 * Checkers return string | null (the house conformance style): null =
 * conforming, otherwise a message carrying the minimized counterexample —
 * source, offending byte range, snippet, and the reference comment spans —
 * ready to be committed as an enumerated vector in a later iteration.
 *
 * Grammar-rejected-residue triage list (ADR-0009 §2). Where the reference
 * parse rejects the input, no conforming reading exists — NEITHER side is
 * nonconforming there; divergences on such sources are grammar-rejected-
 * residue territory, triaged against this list, never treated as scanner
 * regressions and never silently widened away. Per ADR-0009 §1 the safety
 * obligation is scoped to grammar-accepted input "as approximated by the
 * oracle's reference parse": the CI property checks only reference-parse-
 * clean sources; deep runs (RENOWN_ORACLE_DEEP=1) still evaluate rejected
 * sources and print triage flags, never failures.
 *
 * Families and named vectors (recorded at 29ffaa5; instances re-derived by a
 * token-level garbage fuzz, seed 20260813 — the fix commit's own two exact
 * sources were never committed):
 *   "=debugger/= //x\n"  — the reference rescans `/=` into a regex start and
 *                           swallows the later `//x` as body, publishing no
 *                           comment where the scanner reads one; grammar-
 *                           rejected input, both readings extrapolations.
 *   "debugger/re//\n"    — REVIEWER-RULED grammar-rejected: ASI rule 1 is
 *                           inapplicable (a DebuggerStatement requires its
 *                           `;`), so the reference's close-then-division
 *                           reading and the scanner's comment reading are
 *                           both extrapolations into undefined territory.
 *   TRIAGE_SEED_424242 (exported below) — the reviewer's seed-424242
 *   counterexample; reference parseDiagnostics = 2 ("Expression or comma
 *   expected", "Unterminated template literal"): the reference reads the
 *   in-class `/*` of `/[/*]q/` as a block-comment opener and mangles the
 *   remainder, so the genuine trailing `// real note` is flagged. Skipped
 *   by the CI property, triage-flagged on deep runs.
 * A deep-run flag is compared against this family list before anything is
 * treated as a scanner regression.
 */
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import tsc from "typescript";
import fc from "fast-check";
import { tsJsProfile } from "../../packages/renown-profiles-code/src/ts-js.ts";

const TS_DIR = new URL("../fixtures/renown-profiles/ts/", import.meta.url);
const REAL_DIR = new URL("../fixtures/renown-profiles/real-world/", import.meta.url);

// ─── UTF-16 char index → UTF-8 byte offset (mirror of ts-js's byteMapper) ────

function unitWidth(source: string, index: number): number {
  const code = source.charCodeAt(index);
  if (code < 0x80) return 1;
  if (code < 0x800) return 2;
  if (code >= 0xd800 && code <= 0xdbff) {
    const low = source.charCodeAt(index + 1);
    return low >= 0xdc00 && low <= 0xdfff ? 2 : 3;
  }
  if (code >= 0xdc00 && code <= 0xdfff) {
    const high = source.charCodeAt(index - 1);
    return high >= 0xd800 && high <= 0xdbff ? 2 : 3;
  }
  return 3;
}

function byteMapper(source: string): (index: number) => number {
  let ascii = true;
  for (let i = 0; i < source.length; i++) {
    if (source.charCodeAt(i) > 0x7f) {
      ascii = false;
      break;
    }
  }
  if (ascii) return (index) => index;
  const prefix: number[] = new Array<number>(source.length + 1);
  let bytes = 0;
  for (let i = 0; i < source.length; i++) {
    prefix[i] = bytes;
    bytes += unitWidth(source, i);
  }
  prefix[source.length] = bytes;
  return (index) => prefix[index] ?? bytes;
}

// ─── The reference lexer's comment spans, in bytes ───────────────────────────

function referenceCommentByteSpans(source: string): readonly (readonly [number, number])[] {
  const toByte = byteMapper(source);
  const sourceFile = tsc.createSourceFile("oracle-reference.ts", source, tsc.ScriptTarget.Latest, false, tsc.ScriptKind.TS);
  const charSpans = new Map<number, number>();
  // Every comment lives in exactly one token gap (the full-start trivia of a
  // parsed token, or of the EndOfFileToken — itself a child of the source
  // file), so walking the token tiling's gaps enumerates all of them. TS
  // splits gap trivia at line breaks: a comment starting on the previous
  // token's line is TRAILING trivia, one after a newline is LEADING trivia —
  // both must be collected. The parser has already rescanned regex literals,
  // so lookalikes inside them are token text, not trivia; the error-tolerant
  // parser never throws on adversarial input.
  const collect = (node: tsc.Node): void => {
    const children = node.getChildren(sourceFile);
    if (children.length === 0) {
      const gap = node.getFullStart();
      for (const range of tsc.getTrailingCommentRanges(source, gap) ?? []) charSpans.set(range.pos, range.end);
      for (const range of tsc.getLeadingCommentRanges(source, gap) ?? []) charSpans.set(range.pos, range.end);
      return;
    }
    for (const child of children) collect(child);
  };
  collect(sourceFile);
  return [...charSpans.entries()].map(([start, end]) => [toByte(start), toByte(end)] as const).sort((a, b) => a[0] - b[0]);
}

// ─── The differential property over one source ───────────────────────────────

/**
 * null when conforming: the scan failed loudly with RN102 only, or every
 * prose byte lies inside one reference comment token span. Otherwise a
 * counterexample message (prose-growing divergence, or a non-RN102 refusal).
 */
export function proseWithinReferenceComments(source: string, label: string): string | null {
  const outcome = tsJsProfile.scan(source, label as never);
  if (!outcome.ok) {
    const foreign = outcome.diagnostics.filter((diagnostic) => diagnostic.code !== "RN102");
    if (foreign.length === 0) return null; // loud failure is the sanctioned direction
    return `${label}: refused with non-RN102 diagnostics ${JSON.stringify(foreign.map((d) => d.code))} over source ${JSON.stringify(source)}`;
  }
  const reference = referenceCommentByteSpans(source);
  for (const region of outcome.regions) {
    if (region.kind !== "prose") continue;
    const contained = reference.some(([start, end]) => start <= region.startByte && region.endByte <= end);
    if (contained) continue;
    const snippet = Buffer.from(source, "utf8").subarray(region.startByte, region.endByte).toString("utf8");
    return (
      `${label}: prose-growing divergence — bytes [${region.startByte}, ${region.endByte}) ` +
      `${JSON.stringify(snippet)} are prose but lie in no reference comment token ` +
      `(reference comment spans: ${JSON.stringify(reference)}) over source ${JSON.stringify(source)}`
    );
  }
  return null;
}

// ─── Drive 1 + 2: every committed fixture, then the real-world corpus ────────

function fixtureConformance(dir: URL, extensions: readonly string[]): string | null {
  const names = readdirSync(fileURLToPath(dir))
    .filter((name) => extensions.some((extension) => name.endsWith(extension)))
    .sort();
  if (names.length === 0) return `no fixtures matching ${JSON.stringify(extensions)} under ${dir.pathname}`;
  for (const name of names) {
    const source = readFileSync(fileURLToPath(new URL(name, dir)), "utf8");
    const divergence = proseWithinReferenceComments(source, name);
    if (divergence !== null) return divergence;
  }
  return null;
}

/** Every committed ts fixture (including .ts.rn compounds and the RN102 vector). */
export function checkFixtureConformance(): string | null {
  return fixtureConformance(TS_DIR, [".ts", ".ts.rn"]);
}

/** The H11 real-world ts corpus files. */
export function checkRealWorldConformance(): string | null {
  return fixtureConformance(REAL_DIR, [".ts"]);
}

// ─── Drive 3: the seeded generator over the dangerous grammar ────────────────

const arbContext = fc.constantFrom("if (x) ", "while (ok) ", "foo() ", "f(a, b) ", "arr[i] ", "m[0] ");
const arbSlashBody = fc.constantFrom("a", "re", "a[//]b", "[/*]", " [//]", "a\\/", "[a/]x", "ab+c", "a//b", "a/* c", "2 /* c");
const arbTail = fc.constantFrom("", ".test(y);", " && b();", ";");
const arbTrailingComment = fc.constantFrom("", " // note", " /* b */");

/** The `)`/`]`-ambiguity family: context, `/`, dangerous body, optional tail. */
const arbSlashLine = fc
  .tuple(arbContext, arbSlashBody, arbTail, arbTrailingComment)
  .map(([context, body0, tail, comment]) => {
    const body = body0.startsWith("/") || body0.startsWith("*") ? `a${body0}` : body0;
    return `${context}/${body}${tail}${comment}`;
  });

/** Unambiguous-regex statements (assignment context) with in-body lookalikes. */
const arbRegexLine = fc
  .tuple(fc.constantFrom("const r = ", "let p = ", "return "), arbSlashBody)
  .map(([head, body0]) => {
    const body = body0.startsWith("/") || body0.startsWith("*") ? `a${body0}` : body0;
    return `${head}/${body}/.test(z);`;
  });

/** Template literals: interpolation with embedded comments and division; multi-line openings. */
const arbTemplateLine = fc.constantFrom(
  "const t = `plain ${x} text`;",
  "const t = `a ${x /* inner */} b`;",
  "const t = `a ${(v) / w / 2} b`;",
  "const u = `open\n// looks like a comment`;",
  "const u = `one\ntwo ${y}\n// three`;",
  "if (a) /re/ + `\n// text`;",
);

/** Line-continued strings whose second line opens with comment lookalikes. */
const arbStringLine = fc.constantFrom(
  "const s = 'x\\\n// inside';",
  "const s = \"y\\\n/* also inside\";",
  "const a = (b) / 'x\\\n// inside';",
);

/** ASI shapes: value-context line ends, regex-opening next line. */
const arbAsiPair = fc.constantFrom(
  "debugger\n/[//]x/.test(y);",
  "return\n/a[//]b/.test(y);",
  "f(x)\n/[/*]q/.test(y);",
);

/** Genuine comments (the prose the scanner may keep or hide, never invent). */
const arbCommentLine = fc.constantFrom("// real note", "/* one line */", "/* two\n * lines */");

const arbPlainLine = fc.constantFrom("f(a, b);", "const n = 1;", "let z = a + b;", "arr.push(9);");

const arbStatement = fc.oneof(
  { weight: 4, arbitrary: arbSlashLine },
  { weight: 2, arbitrary: arbRegexLine },
  { weight: 3, arbitrary: arbTemplateLine },
  { weight: 2, arbitrary: arbStringLine },
  { weight: 2, arbitrary: arbAsiPair },
  { weight: 2, arbitrary: arbCommentLine },
  { weight: 2, arbitrary: arbPlainLine },
);

/**
 * ECMA line terminators (§12.3): LF, CR, CRLF, LS (U+2028), PS (U+2029).
 * The scanner's line model must terminate comments and reset ASI context at
 * every one of them, so the separator between generated statements is drawn
 * from the full set rather than hardcoding LF.
 */
const arbLineSeparator = fc.constantFrom("\n", "\r", "\r\n", "\u2028", "\u2029");

/** 1–5 statements of the dangerous grammar, each with a drawn terminator. */
export const arbDangerousSource: fc.Arbitrary<string> = fc
  .array(fc.tuple(arbStatement, arbLineSeparator), { minLength: 1, maxLength: 5 })
  .map((pairs) => pairs.map(([statement, separator]) => statement + separator).join(""));

/** Seed and run count pinned so a red run replays byte-identically. */
export const ORACLE_SEED = 20260813;
export const ORACLE_RUNS = 300;

/** RENOWN_ORACLE_SEED overrides the pinned seed for multi-seed verification. */
export function oracleSeed(): number {
  const raw = process.env["RENOWN_ORACLE_SEED"];
  if (raw === undefined) return ORACLE_SEED;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : ORACLE_SEED;
}

// ─── ADR-0009 §1 envelope: the CI property checks parse-clean sources only ───

/** Diagnostic count of the reference parse — 0 means grammar-accepted under
 * the ADR-0009 §1 approximation ("as approximated by the oracle's reference
 * parse"). */
export function referenceParseDiagnosticCount(source: string): number {
  const sourceFile = tsc.createSourceFile("oracle-envelope.ts", source, tsc.ScriptTarget.Latest, false, tsc.ScriptKind.TS);
  const diagnostics = (sourceFile as unknown as { parseDiagnostics?: readonly unknown[] }).parseDiagnostics;
  return diagnostics?.length ?? 0;
}

/**
 * The CI verdict for one generated case: reference-parse-rejected sources are
 * skipped (ADR-0009 §1 scopes the obligation to the grammar-accepted
 * envelope); clean sources get the full differential check. The unconditional
 * check stays available as proseWithinReferenceComments for deep-run
 * triage-flagging.
 */
export function ciOracleVerdict(
  source: string,
  label: string,
): { readonly skipped: boolean; readonly divergence: string | null } {
  if (referenceParseDiagnosticCount(source) > 0) return { skipped: true, divergence: null };
  return { skipped: false, divergence: proseWithinReferenceComments(source, label) };
}

/**
 * The reviewer's seed-424242 counterexample, pinned as a named triage vector
 * (R1 gate condition 1). Reference parseDiagnostics = 2 — see the header's
 * grammar-rejected-residue list for the adjudication. The CI property must
 * always skip it; deep runs triage-flag it against the family.
 */
export const TRIAGE_SEED_424242 =
  "f(x)\n/[/*]q/.test(y);\nconst t = `a ${x /* inner */} b`;\n// real note\n";
