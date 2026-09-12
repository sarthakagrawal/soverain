/**
 * `@soverain/conformance` — G10–G14 round-trip and canonicalization
 * guarantees, checked against the real corpus and by seeded property.
 *
 * Contract: specs/contracts/r1-interfaces.rn §5.2.2 (both subtasks).
 * Normative: specs/normative/renown-spec-1.0.md §10.2 G10–G14 (the theorems,
 * verbatim), §3.2–§3.3 (atom lexing), §6.4 (exact canonicalization vectors).
 *
 * Every checker returns `null` when its proposition holds and a
 * human-readable counterexample otherwise (propositions.ts convention) —
 * the implementation under test never grades itself.
 *
 * st1 (G10 real-corpus round-trip + G12 line stability): the tracked repo
 * `.md`/`.rn` corpus is walked with `git ls-files` — hermetic by
 * `test-preload.ts`'s spawn wrapper, never the ambient git identity — and
 * every listed file is put through the real `check`/`strip` pair (m1
 * §1.3/§1.6, mirroring `renown-index`'s CLI `check` verb: parse, then
 * `validateGraph`). G10's fixpoint claim is bounded by its own hypothesis:
 * a clean source (no `{<`, `>}`, `\^` spelling) strips to itself; a source
 * that does carry those spellings only reclaims idempotence once its own
 * stripped output re-enters the clean hypothesis, because an escape rewrite
 * can legally re-activate a digraph spelling in the output (measured on
 * main: renown-spec-0.7.md). G12 is checked over the §5.1 code corpus via
 * `stripHostDocument` plus one inline `.txt` vector via `renown-core`'s own
 * `stripDocument`/`textProfile`: physical line count and order survive, and
 * the deletion-only alignment is the identity on every source line that
 * carries no annotation byte — the §2.4 map semantics, asserted without
 * importing `compile.ts`.
 *
 * Pure of implementation trust, not of IO: this module reads the tracked
 * corpus itself (`git ls-files` + `readFileSync`) so every checker is
 * self-contained and callable with no arguments from the test suite.
 */
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import {
  compareDecimal,
  exactEquals,
  exactKey,
  markdownProfile,
  metaTree,
  occurrenceLexeme,
  parseDocument,
  parseRagLexeme,
  profileForPath,
  ragNamePattern,
  stripDocument,
  textProfile,
  validateGraph,
  type CanonicalDecimal,
  type DocumentId,
  type Modifier,
  type RagId,
  type RagName,
  type RenownGraph,
  type SequenceId,
} from "../../packages/renown-core/src/index.ts";
import {
  pythonProfile,
  stripHostDocument,
  tsJsProfile,
  type CodeProfile,
} from "../../packages/renown-profiles-code/src/index.ts";
import {
  checkDeclarations,
  mergeRegistryLayers,
  parseRegistryFile,
  type DimensionDeclaration,
  type RegistryEnvironment,
} from "../../packages/renown-index/src/index.ts";

// ─── Repo layout ──────────────────────────────────────────────────────────────

const REPO_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const CODE_CORPUS_ROOT = fileURLToPath(new URL("../fixtures/renown-profiles/", import.meta.url));

// ─── The tracked prose corpus (§5.2.2 st1) ───────────────────────────────────

/** A path segment beginning with `.` — hidden directories/files excluded wholesale. */
function hasDotSegment(relPath: string): boolean {
  return relPath.split("/").some((segment) => segment.startsWith("."));
}

let cachedProseFiles: readonly string[] | null = null;

/**
 * Absolute paths of every tracked `*.md`/`*.rn` file, dot-segment paths
 * excluded, and only where M1's `profileForPath` actually dispatches —
 * compound `.ts.rn`/`.py.rn` names belong to the code-corpus (C) stream and
 * are excluded here, not silently mis-checked as prose.
 */
export function listTrackedProseFiles(): readonly string[] {
  if (cachedProseFiles !== null) return cachedProseFiles;

  const result = spawnSync("git", ["ls-files", "-z", "--", "*.md", "*.rn"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`git ls-files failed (exit ${String(result.status)}): ${result.stderr}`);
  }

  const files: string[] = [];
  for (const relPath of result.stdout.split("\0")) {
    if (relPath.length === 0) continue;
    if (hasDotSegment(relPath)) continue;
    const absPath = join(REPO_ROOT, relPath);
    if (profileForPath(absPath) === null) continue;
    files.push(absPath);
  }

  cachedProseFiles = Object.freeze(files);
  return cachedProseFiles;
}

// ─── `check` (m1 §1.3/§1.4, mirroring renown-index's CLI `check` verb) ───────

interface CheckOutcome {
  readonly ok: boolean;
  readonly codes: readonly string[];
}

function check(source: string, documentId: DocumentId): CheckOutcome {
  const parsed = parseDocument(source, { documentId, profile: markdownProfile });
  if (!parsed.ok) return { ok: false, codes: parsed.diagnostics.map((d) => d.code) };
  const violations = validateGraph(parsed.graph);
  return { ok: violations.length === 0, codes: [] };
}

// ─── G10's clean hypothesis (§10.2 G10) ──────────────────────────────────────

const DIGRAPH_SPELLINGS: readonly string[] = ["{<", ">}", "\\^"];

function hasDigraphSpelling(text: string): boolean {
  return DIGRAPH_SPELLINGS.some((spelling) => text.includes(spelling));
}

/**
 * G10: every tracked prose file that passes `check` also strips; a clean
 * source (outside G10's hypothesis nothing is claimed) strips to itself
 * byte-identically, and a source carrying digraph spellings only claims a
 * strip fixpoint once its own stripped output has re-entered the clean
 * hypothesis — an escape rewrite can legally leave the output still
 * carrying a digraph spelling (renown-spec-0.7.md, measured on main), and
 * G10 makes no idempotence claim there.
 */
export function checkG10RoundTrip(): string | null {
  for (const path of listTrackedProseFiles()) {
    const source = readFileSync(path, "utf8");
    const documentId = path as DocumentId;
    if (!check(source, documentId).ok) continue;

    const stripped = stripDocument(source, { documentId, profile: markdownProfile });
    if (!stripped.ok) {
      return `${path}: passes check but stripDocument fails (${stripped.diagnostics.map((d) => d.code).join(", ")})`;
    }
    const output = stripped.output;

    if (!hasDigraphSpelling(source)) {
      if (output !== source) {
        return `${path}: clean source (no {<, >}, \\^ spellings) does not strip to itself`;
      }
      continue;
    }

    if (hasDigraphSpelling(output)) continue;

    const strippedAgain = stripDocument(output, { documentId, profile: markdownProfile });
    if (!strippedAgain.ok) {
      return `${path}: stripped output re-enters the clean hypothesis but does not itself strip (${strippedAgain.diagnostics.map((d) => d.code).join(", ")})`;
    }
    if (strippedAgain.output !== output) {
      return `${path}: stripped output re-enters the clean hypothesis but is not a strip fixpoint`;
    }
  }
  return null;
}

/** G10, the clean-source identity subset alone. */
export function checkG10CleanIdentity(): string | null {
  for (const path of listTrackedProseFiles()) {
    const source = readFileSync(path, "utf8");
    if (hasDigraphSpelling(source)) continue;

    const documentId = path as DocumentId;
    if (!check(source, documentId).ok) continue;

    const stripped = stripDocument(source, { documentId, profile: markdownProfile });
    if (!stripped.ok) {
      return `${path}: clean source passes check but does not strip (${stripped.diagnostics.map((d) => d.code).join(", ")})`;
    }
    if (stripped.output !== source) {
      return `${path}: clean source strip(source) !== source`;
    }
  }
  return null;
}

// ─── The published divergence set (§1.9.7, CONFLICTS #4) ────────────────────

const KNOWN_DIVERGENCES: readonly { readonly suffix: string; readonly code: string }[] = [
  // §1.9.7 / CONFLICTS #4 — the two spec divergences, measured on main.
  { suffix: "conformance/fixtures/renown/indented-code-digraph.md", code: "RN001" },
  { suffix: "conformance/fixtures/renown/sequence-over-indented-code.md", code: "RN008" },
  // r4 §1.1 — the `adopt` input vector. It carries a literal `{<` open digraph
  // in ordinary prose *by design* (that collision is the whole point of the
  // fixture: r4 §1.3 step 05 runs `adopt-scan` on a temp copy and expects exit
  // 1), so it belongs in the published divergence set rather than being
  // filtered out of the corpus walk — an exclusion would disarm the exact-set
  // law below for the entire `renown-e2e` fixture tree. Measured at the same
  // pipeline state as the two above — the m1 §1.3 `check` pair (parse, then
  // `validateGraph`) that this module's `check()` mirrors, matching
  // `renown check <path> --json` → exit 1, RN001 "`{<` is never closed" at
  // startLine 12, the bare unclosed digraph on line 12 of the fixture.
  { suffix: "conformance/fixtures/renown-e2e/adopt/collisions.md", code: "RN001" },
  // ADR-0050, the dialectical-development program — four rendered prompts under
  // dialectic/prompts/rendered/ are byte records of prompts that were sent. Each
  // carries the token `^SOUL` inside a sentence about a DD002 diagnostic, and
  // RN003 (malformed tag token) is the code `check` measures on it. A record of
  // what was sent is not edited after the fact, so the four are admitted here
  // rather than filtered out of the walk, as the law below asks.
  { suffix: "dialectic/prompts/rendered/eng-x4-run-records-in-corpus-luna.md", code: "RN003" },
  { suffix: "dialectic/prompts/rendered/eng-x4-run-records-in-corpus-luna-2.md", code: "RN003" },
  { suffix: "dialectic/prompts/rendered/eng-x4-run-records-in-corpus-luna-3.md", code: "RN003" },
  { suffix: "dialectic/prompts/rendered/eng-x4-run-records-in-corpus-luna-4.md", code: "RN003" },
  // main's own divergence, measured before this program began: the prompt of
  // 2026-09-02 17:52 opens a `{<` on its line 7 that is never closed (RN001).
  // prompts/ is a verbatim dataset and is never edited, so the file is admitted
  // with the code `check` measures, as the law below asks; on main this entry
  // is the difference between "found 4" and green.
  { suffix: "prompts/2026-09-02-1752-evaluate-the-noir-proposal-in-native-renown.md", code: "RN001" },
];

/**
 * The published divergences fail `check` loudly with their
 * measured codes, and they are the ONLY tracked prose files that fail —
 * never silently skipped from the corpus walk.
 *
 * The count is pinned exactly, in both directions: a new tracked prose file
 * that fails `check` must be admitted to the table above (with the code it was
 * measured at) rather than excluded from the walk, and a divergence that stops
 * diverging must leave the table. Weakening this to an inequality, or
 * filtering any subtree out of `listTrackedProseFiles`, would silently
 * disarm the guard.
 */
export function checkKnownDivergencesFailLoudly(): string | null {
  const files = listTrackedProseFiles();

  const failing: string[] = [];
  const codesByPath = new Map<string, readonly string[]>();
  for (const path of files) {
    const source = readFileSync(path, "utf8");
    const outcome = check(source, path as DocumentId);
    if (!outcome.ok) {
      failing.push(path);
      codesByPath.set(path, outcome.codes);
    }
  }

  if (failing.length !== KNOWN_DIVERGENCES.length) {
    return `expected exactly ${String(KNOWN_DIVERGENCES.length)} known-divergence failures in the tracked prose corpus, found ${String(failing.length)}: ${failing.join(", ")}`;
  }

  for (const { suffix, code } of KNOWN_DIVERGENCES) {
    const path = files.find((candidate) => candidate.endsWith(suffix));
    if (path === undefined) {
      return `known-divergence fixture ${suffix} is not in the tracked prose corpus`;
    }
    const codes = codesByPath.get(path);
    if (codes === undefined) {
      return `known-divergence fixture ${suffix} unexpectedly passes check`;
    }
    if (!codes.includes(code)) {
      return `known-divergence fixture ${suffix} fails with [${codes.join(", ")}], expected ${code} among them`;
    }
  }

  return null;
}

// ─── G12 over the §5.1 code corpus + an inline text vector ───────────────────

/** `^`, `{<`, `>}` — any byte sequence that could carry renown decoration. */
const ANNOTATION_BYTES: readonly string[] = ["{<", ">}", "^"];

function hasAnnotationBytes(line: string): boolean {
  return ANNOTATION_BYTES.some((spelling) => line.includes(spelling));
}

/**
 * G12: physical line count and order survive a strip exactly, and the
 * deletion-only alignment is the identity — every source line carrying no
 * annotation byte is byte-identical to the output line at the same index
 * (the §2.4 line-map semantics, checked without importing `compile.ts`).
 */
function checkLineStability(source: string, output: string, label: string): string | null {
  const sourceLines = source.split("\n");
  const outputLines = output.split("\n");
  if (sourceLines.length !== outputLines.length) {
    return `${label}: physical line count changed (${String(sourceLines.length)} -> ${String(outputLines.length)})`;
  }
  for (let index = 0; index < sourceLines.length; index++) {
    const sourceLine = sourceLines[index] as string;
    if (hasAnnotationBytes(sourceLine)) continue;
    const outputLine = outputLines[index] as string;
    if (outputLine !== sourceLine) {
      return `${label}: line ${String(index)} carries no annotation byte but changed under strip (${JSON.stringify(sourceLine)} -> ${JSON.stringify(outputLine)})`;
    }
  }
  return null;
}

function walkFiles(dir: string): readonly string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...walkFiles(full));
    else if (entry.isFile()) found.push(full);
  }
  return found;
}

const CODE_EXTENSION = /\.(?:ts|py)(?:\.rn)?$/;
const RN102_VECTORS: readonly string[] = ["unterminated.ts", "unterminated.py"];

function codeProfileFor(path: string): CodeProfile {
  return path.endsWith(".py") || path.endsWith(".py.rn") ? pythonProfile : tsJsProfile;
}

/**
 * G12 over `conformance/fixtures/renown-profiles/**` (ts, py, and the
 * annotated `.ts.rn`/`.py.rn` compounds, via `stripHostDocument` with the
 * matching `CodeProfile`; the two unterminated RN102 vectors are excluded —
 * they are scan failures by design, not round-trip subjects) plus one
 * inline `.txt` vector via `renown-core`'s own `textProfile` strip.
 */
export function checkG12CodeCorpus(): string | null {
  const files = walkFiles(CODE_CORPUS_ROOT)
    .filter((path) => CODE_EXTENSION.test(path))
    .filter((path) => !RN102_VECTORS.some((name) => path.endsWith(`/${name}`)))
    .sort();

  for (const path of files) {
    const source = readFileSync(path, "utf8");
    const documentId = path as DocumentId;
    const profile = codeProfileFor(path);

    const outcome = stripHostDocument(source, documentId, profile);
    if (!outcome.ok) {
      return `${path}: expected to strip cleanly but failed (${outcome.diagnostics.map((d) => d.code).join(", ")})`;
    }
    const error = checkLineStability(source, outcome.output, path);
    if (error !== null) return error;
  }

  const textSource =
    "an untouched opening line\n{<a tagged sequence carrying ^demo>} with trailing prose\nan untouched closing line\n";
  const textDocumentId = "conformance/renown/inline-vector.txt" as DocumentId;
  const textStripped = stripDocument(textSource, { documentId: textDocumentId, profile: textProfile });
  if (!textStripped.ok) {
    return `inline .txt vector does not strip (${textStripped.diagnostics.map((d) => d.code).join(", ")})`;
  }
  const textError = checkLineStability(textSource, textStripped.output, "inline .txt vector");
  if (textError !== null) return textError;

  return null;
}

// ═══════════════════════════════════════════════════════════════════════════
// st2 — G13/G14 seeded properties (§5.2.2 st2)
// ═══════════════════════════════════════════════════════════════════════════
//
// G13 (renown-spec §10.2): exact name identity is stable under parse, compile,
// and exact-key round trips — an atom never decomposes into siblings or a
// tree. G14: a compiling modifier's denotation is admitted by its
// declaration, bound-by-bound including openness, and a declaration's
// `encoding` never rescales the written value (`90` stays `90`; RN006 fires
// rather than converting it to `0.9`). The G14 admission oracle below is
// re-derived directly from m2-interfaces §2.2 pin 3 rows (c)–(e) — the domain
// membership and `integersOnly` rows G14 talks about — rather than imported
// from `declarations.ts` or from `registry.ts` itself, so a real
// `checkDeclarations` bug has something independent to disagree with.

// ─── G13 — atomic non-decomposition (§3.2–§3.3 atom lexing) ─────────────────

/** Lowercase letter runs — the grammar's `letters` production. */
const ATOM_LETTER_RUNS: readonly string[] = [
  "a",
  "x",
  "wink",
  "posh",
  "vintage",
  "model",
  "score",
  "buyers",
  "regret",
  "poetic",
  "rhythm",
  "confidence",
];

/** Digit runs — the grammar's `digits` production, glued only after a separator. */
const ATOM_DIGIT_RUNS: readonly string[] = ["0", "1", "5", "9", "10", "1996", "2024", "007"];

const arbAtomSegment: fc.Arbitrary<string> = fc.oneof(
  fc.constantFrom(...ATOM_LETTER_RUNS).map((run) => `-${run}`),
  fc.constantFrom(...ATOM_LETTER_RUNS).map((run) => `_${run}`),
  fc.constantFrom(...ATOM_DIGIT_RUNS).map((run) => `-${run}`),
  fc.constantFrom(...ATOM_DIGIT_RUNS).map((run) => `_${run}`),
);

/** Valid v0.9 atoms: `letters name-part*`, digit segments included (§3.2). */
export const arbAtomName: fc.Arbitrary<string> = fc
  .tuple(fc.constantFrom(...ATOM_LETTER_RUNS), fc.array(arbAtomSegment, { maxLength: 3 }))
  .map(([head, segments]) => `${head}${segments.join("")}`);

/**
 * G13: a generated atom, written bare on its own occurrence, parses to
 * exactly one occurrence carrying that exact name — never siblings, never a
 * meta-tree, never a modifier it did not write. Strip removes the token
 * cleanly, and `exactKey` is stable across an independent parse → canonicalize
 * replay of the same source.
 */
export function checkG13AtomStability(name: string): string | null {
  if (!ragNamePattern.test(name)) {
    return `\`${name}\` is outside the v0.9 atom grammar (ragNamePattern)`;
  }

  const documentId = "conformance/renown/g13-atom.md" as DocumentId;
  const source = `{<some text carrying ^${name}>}\n`;

  const parsed = parseDocument(source, { documentId, profile: markdownProfile });
  if (!parsed.ok) {
    return `\`${name}\`: ${JSON.stringify(source)} does not parse (${parsed.diagnostics.map((d) => d.code).join(", ")})`;
  }
  if (parsed.graph.ragIds.size !== 1) {
    return `\`${name}\`: expected exactly one occurrence, found ${String(parsed.graph.ragIds.size)}`;
  }
  const [ragId] = parsed.graph.ragIds;
  const tree = metaTree(parsed.graph, ragId as RagId);
  if (tree.name !== name) {
    return `\`${name}\`: the parsed occurrence carries name \`${tree.name}\`, not the written atom — it decomposed`;
  }
  if (tree.children.length !== 0) {
    return `\`${name}\`: a bare atom produced ${String(tree.children.length)} meta-tag children — it decomposed into a tree`;
  }
  if (tree.modifier !== null) {
    return `\`${name}\`: a bare atom acquired a modifier during parse`;
  }

  const stripped = stripDocument(source, { documentId, profile: markdownProfile });
  if (!stripped.ok) {
    return `\`${name}\`: passes check but does not strip (${stripped.diagnostics.map((d) => d.code).join(", ")})`;
  }
  if (stripped.output.includes("^") || stripped.output.includes("{<") || stripped.output.includes(">}")) {
    return `\`${name}\`: strip left renown syntax behind (${JSON.stringify(stripped.output)})`;
  }

  const key = exactKey(tree.name, tree.modifier);
  if (key !== name) {
    return `\`${name}\`: exactKey after parse is \`${key}\`, not the atom itself`;
  }

  // An independent parse → canonicalize replay must land on the same key.
  const replayed = parseDocument(source, { documentId, profile: markdownProfile });
  if (!replayed.ok) {
    return `\`${name}\`: the replay parse fails where the first parse succeeded`;
  }
  const [replayedRagId] = replayed.graph.ragIds;
  const replayedTree = metaTree(replayed.graph, replayedRagId as RagId);
  const replayedKey = exactKey(replayedTree.name, replayedTree.modifier);
  if (replayedKey !== key) {
    return `\`${name}\`: exactKey is not stable across a parse → canonicalize replay (\`${key}\` then \`${replayedKey}\`)`;
  }

  return null;
}

/** A text sequence's level-0 written tags, in document order. */
function levelZeroOccurrences(
  graph: RenownGraph,
  sequenceId: SequenceId,
): readonly ReturnType<typeof metaTree>[] {
  const record = graph.sequences.get(sequenceId);
  if (record === undefined) return [];
  return record.sequence[2].map((ragId) => metaTree(graph, ragId));
}

/**
 * G13's two worked vectors (renown-spec §3.2): `vintage-1996` is one atom —
 * the separator-delimited digit run belongs to the name — while
 * `model_year1996` is the atom `model_year` carrying the bare scalar `1996`,
 * because those digits are glued directly to the final letter run with no
 * separator.
 */
export function checkG13Vectors(): string | null {
  const documentId = "conformance/renown/g13-vectors.md" as DocumentId;
  const source = "{<a 1996 car ^car(vintage-1996)>} {<a 1996 car ^car(model_year1996,vintage[0.9])>}\n";

  const parsed = parseDocument(source, { documentId, profile: markdownProfile });
  if (!parsed.ok) {
    return `G13 vectors: source does not parse (${parsed.diagnostics.map((d) => d.code).join(", ")})`;
  }

  const textSequenceIds = [...parsed.graph.sequences.entries()]
    .filter(([id, record]) => record.virtualKind === null && record.span !== null && !parsed.graph.ragIds.has(id as RagId))
    .sort(([, a], [, b]) => (a.span?.startByte ?? 0) - (b.span?.startByte ?? 0))
    .map(([id]) => id);

  if (textSequenceIds.length !== 2) {
    return `G13 vectors: expected 2 text sequences, found ${String(textSequenceIds.length)}`;
  }
  const [firstId, secondId] = textSequenceIds;
  if (firstId === undefined || secondId === undefined) return "G13 vectors: missing a text sequence";

  const firstCar = levelZeroOccurrences(parsed.graph, firstId)[0];
  const secondCar = levelZeroOccurrences(parsed.graph, secondId)[0];
  if (firstCar === undefined || secondCar === undefined) {
    return "G13 vectors: expected one top-level `car` tag per sequence";
  }

  if (firstCar.children.length !== 1) {
    return `G13 vectors: \`^car(vintage-1996)\` should carry exactly one meta-child, found ${String(firstCar.children.length)}`;
  }
  const vintageChild = firstCar.children[0];
  if (
    vintageChild === undefined ||
    vintageChild.name !== "vintage-1996" ||
    vintageChild.modifier !== null ||
    vintageChild.children.length !== 0
  ) {
    return `G13 vectors: expected one atom \`vintage-1996\` with no modifier, got ${JSON.stringify(vintageChild)}`;
  }

  if (secondCar.children.length !== 2) {
    return `G13 vectors: \`^car(model_year1996,vintage[0.9])\` should carry exactly two meta-children, found ${String(secondCar.children.length)}`;
  }
  const [modelYear, vintageProb] = secondCar.children;
  if (
    modelYear === undefined ||
    modelYear.name !== "model_year" ||
    modelYear.modifier === null ||
    modelYear.modifier.kind !== "scalar" ||
    modelYear.modifier.value !== "1996"
  ) {
    return `G13 vectors: expected \`model_year1996\` to be atom \`model_year\` carrying scalar 1996, got ${JSON.stringify(modelYear)}`;
  }
  if (
    vintageProb === undefined ||
    vintageProb.name !== "vintage" ||
    vintageProb.modifier === null ||
    vintageProb.modifier.kind !== "scalar" ||
    vintageProb.modifier.value !== "0.9"
  ) {
    return `G13 vectors: expected \`vintage[0.9]\` to be atom \`vintage\` carrying scalar 0.9, got ${JSON.stringify(vintageProb)}`;
  }

  return null;
}

/** A lexeme's modifier, via the real lexer — `null` if the spelling is malformed. */
function modifierOf(spelling: string): Modifier | null {
  const parsed = parseRagLexeme(`probe${spelling}`);
  return parsed?.modifier ?? null;
}

/**
 * §6.4's exact-selector vector table, verbatim: `5 ≡ [5] ≡ [5,5] ≡ {5}`;
 * `{2,1,1} ≡ {1,2}`; `{4,5} ≠ [4,5]`; `[0,1) ≠ [0,1]`.
 */
export function checkExactKeyPartition(): string | null {
  const NAME = "probe" as RagName;

  const five = modifierOf("5");
  const fiveScalar = modifierOf("[5]");
  const fiveInterval = modifierOf("[5,5]");
  const fiveSet = modifierOf("{5}");
  if (five === null || fiveScalar === null || fiveInterval === null || fiveSet === null) {
    return "§6.4 vector `5 ≡ [5] ≡ [5,5] ≡ {5}`: one of the four spellings failed to parse";
  }
  const fiveKeys = [five, fiveScalar, fiveInterval, fiveSet].map((m) => exactKey(NAME, m));
  if (new Set(fiveKeys).size !== 1) {
    return `§6.4 vector \`5 ≡ [5] ≡ [5,5] ≡ {5}\` fails: keys are ${fiveKeys.join(", ")}`;
  }
  if (!exactEquals(five, fiveSet)) {
    return "§6.4 vector `5 ≡ {5}` fails under exactEquals despite matching exactKey";
  }

  const setDup = modifierOf("{2,1,1}");
  const setSorted = modifierOf("{1,2}");
  if (setDup === null || setSorted === null) {
    return "§6.4 vector `{2,1,1} ≡ {1,2}`: one of the two spellings failed to parse";
  }
  if (exactKey(NAME, setDup) !== exactKey(NAME, setSorted)) {
    return `§6.4 vector \`{2,1,1} ≡ {1,2}\` fails: keys are ${exactKey(NAME, setDup)} vs ${exactKey(NAME, setSorted)}`;
  }

  const setPair = modifierOf("{4,5}");
  const intervalPair = modifierOf("[4,5]");
  if (setPair === null || intervalPair === null) {
    return "§6.4 vector `{4,5} ≠ [4,5]`: one of the two spellings failed to parse";
  }
  if (exactKey(NAME, setPair) === exactKey(NAME, intervalPair)) {
    return `§6.4 vector \`{4,5} ≠ [4,5]\` fails: both key as \`${exactKey(NAME, setPair)}\``;
  }
  if (exactEquals(setPair, intervalPair)) {
    return "§6.4 vector `{4,5} ≠ [4,5]` fails under exactEquals";
  }

  const halfOpen = modifierOf("[0,1)");
  const closed = modifierOf("[0,1]");
  if (halfOpen === null || closed === null) {
    return "§6.4 vector `[0,1) ≠ [0,1]`: one of the two spellings failed to parse";
  }
  if (exactKey(NAME, halfOpen) === exactKey(NAME, closed)) {
    return `§6.4 vector \`[0,1) ≠ [0,1]\` fails: both key as \`${exactKey(NAME, halfOpen)}\``;
  }
  if (exactEquals(halfOpen, closed)) {
    return "§6.4 vector `[0,1) ≠ [0,1]` fails under exactEquals";
  }

  return null;
}

// ─── G14 — scalar confinement and narrowing (m2 §2.2.3 rows c–e) ────────────

const G14_DIMENSION = "confinement";
const G14_TAG = "denote" as RagName;

interface G14Domain {
  readonly lo: string | null;
  readonly hi: string | null;
  readonly loClosed: boolean;
  readonly hiClosed: boolean;
}

interface G14Spec {
  readonly scale: string;
  readonly encoding: "unit" | "percent" | null;
  readonly integersOnly: boolean;
  readonly domain: G14Domain | null;
  readonly modifierSpelling: string;
}

/** Scales other than `nominal-numeric` — row (b) is a syntax rule G14 does not talk about. */
const G14_SCALES: readonly string[] = [
  "ordered-identifier",
  "ordinal",
  "interval",
  "ratio",
  "probability",
  "log-odds",
];

const G14_ENCODINGS: readonly ("unit" | "percent" | null)[] = [null, "unit", "percent"];

const G14_DOMAINS: readonly (G14Domain | null)[] = [
  null,
  { lo: "0", hi: "10", loClosed: true, hiClosed: true },
  { lo: "0", hi: "10", loClosed: true, hiClosed: false },
  { lo: "0", hi: "10", loClosed: false, hiClosed: true },
  { lo: "0", hi: "10", loClosed: false, hiClosed: false },
  { lo: "0", hi: null, loClosed: true, hiClosed: true },
  { lo: null, hi: "10", loClosed: true, hiClosed: true },
];

/**
 * Every spelling here is grammar-legal on its own terms (§3.3 rule 3): bare
 * modifiers are unsigned integers only, so negative and fractional values are
 * always bracketed.
 */
const G14_MODIFIER_SPELLINGS: readonly string[] = [
  "0",
  "5",
  "10",
  "15",
  "[5]",
  "[10]",
  "[-5]",
  "[0.5]",
  "[10.5]",
  "[9.999]",
  "[0,10]",
  "[0,10)",
  "(0,10]",
  "(0,10)",
  "[5,8]",
  "[-5,5]",
  "[5,15]",
  "[3,7]",
  "[10,10]",
  "{0,10}",
  "{5,8}",
  "{-5,5}",
  "{5,5.5}",
  "{0,5,10}",
];

/** @2 dimension declaration + tag + a modifier occurrence — the st2 generator. */
export const arbG14Spec: fc.Arbitrary<unknown> = fc.record({
  scale: fc.constantFrom(...G14_SCALES),
  encoding: fc.constantFrom(...G14_ENCODINGS),
  integersOnly: fc.boolean(),
  domain: fc.constantFrom(...G14_DOMAINS),
  modifierSpelling: fc.constantFrom(...G14_MODIFIER_SPELLINGS),
});

function isG14Domain(value: unknown): value is G14Domain {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<G14Domain>;
  return (
    (candidate.lo === null || typeof candidate.lo === "string") &&
    (candidate.hi === null || typeof candidate.hi === "string") &&
    typeof candidate.loClosed === "boolean" &&
    typeof candidate.hiClosed === "boolean"
  );
}

function asG14Spec(spec: unknown): G14Spec | null {
  if (typeof spec !== "object" || spec === null) return null;
  const candidate = spec as Partial<G14Spec>;
  if (typeof candidate.scale !== "string") return null;
  if (candidate.encoding !== null && candidate.encoding !== "unit" && candidate.encoding !== "percent") return null;
  if (typeof candidate.integersOnly !== "boolean") return null;
  if (candidate.domain !== null && !isG14Domain(candidate.domain)) return null;
  if (typeof candidate.modifierSpelling !== "string") return null;
  return candidate as G14Spec;
}

/** The `renown/registry@2` file (m2 §2.2, r1 §1.1) for one generated G14 case. */
function buildG14RegistryFile(spec: G14Spec): unknown {
  const dimension: Record<string, unknown> = { scale: spec.scale, integersOnly: spec.integersOnly, pool: "none" };
  if (spec.encoding !== null) dimension["encoding"] = spec.encoding;
  if (spec.domain !== null) {
    const domain: Record<string, unknown> = {
      loClosed: spec.domain.loClosed,
      hiClosed: spec.domain.hiClosed,
    };
    if (spec.domain.lo !== null) domain["lo"] = spec.domain.lo;
    if (spec.domain.hi !== null) domain["hi"] = spec.domain.hi;
    dimension["domain"] = domain;
  }
  return {
    schemaVersion: "renown/registry@2",
    dimensions: { [G14_DIMENSION]: dimension },
    tags: { [G14_TAG]: { dimension: G14_DIMENSION } },
  };
}

function describeRxIssues(errors: readonly { readonly code: string; readonly path: string }[]): string {
  return errors.map((error) => `${error.code}@${error.path}`).join(", ");
}

/** A merged single-layer environment from a registry file, or why it failed. */
function environmentFromFile(file: unknown, label: string): RegistryEnvironment | string {
  const layerOutcome = parseRegistryFile(JSON.stringify(file));
  if (!layerOutcome.ok) return `${label} does not parse: ${describeRxIssues(layerOutcome.errors)}`;
  const envOutcome = mergeRegistryLayers([layerOutcome.layer]);
  if (!envOutcome.ok) return `${label} is not a valid environment: ${describeRxIssues(envOutcome.errors)}`;
  return envOutcome.environment;
}

interface OccurrenceVerdict {
  readonly modifier: Modifier | null;
  readonly fired: boolean;
}

/** Parses one `^`-token document, runs `checkDeclarations`, and reports its RN006 verdict. */
function occurrenceVerdict(token: string, environment: RegistryEnvironment, label: string): OccurrenceVerdict | string {
  const documentId = "conformance/renown/g14.md" as DocumentId;
  const source = `{<value ${token}>}\n`;

  const parsed = parseDocument(source, { documentId, profile: markdownProfile });
  if (!parsed.ok) {
    return `${label}: ${JSON.stringify(source)} does not parse (${parsed.diagnostics.map((d) => d.code).join(", ")})`;
  }
  if (parsed.graph.ragIds.size !== 1) {
    return `${label}: expected exactly one occurrence in ${JSON.stringify(source)}, found ${String(parsed.graph.ragIds.size)}`;
  }
  const [ragId] = parsed.graph.ragIds;
  const modifier = occurrenceLexeme(parsed.graph, ragId as RagId).modifier;

  const diagnostics = checkDeclarations(parsed.graph, environment);
  const nonRn006 = diagnostics.filter((d) => d.code !== "RN006");
  if (nonRn006.length > 0) {
    return `${label}: checkDeclarations emitted ${nonRn006.map((d) => d.code).join(", ")}, not RN006`;
  }

  return { modifier, fired: diagnostics.length > 0 };
}

/** Canonical decimals carry a fraction iff they spell one (trailing zeros trim). */
function isFractional(value: CanonicalDecimal): boolean {
  return value.includes(".");
}

/** m2 §2.2 pin 3(c): exact containment of a point, openness included. */
function holdsScalar(domain: DimensionDeclaration["domain"], value: CanonicalDecimal): boolean {
  if (domain === null) return true;
  if (domain.lo !== null) {
    const order = compareDecimal(value, domain.lo);
    if (order < 0 || (order === 0 && !domain.loClosed)) return false;
  }
  if (domain.hi !== null) {
    const order = compareDecimal(value, domain.hi);
    if (order > 0 || (order === 0 && !domain.hiClosed)) return false;
  }
  return true;
}

/**
 * m2 §2.2 pin 3(d): containment is proved bound-by-bound, including openness
 * — a written bound meeting the domain's bound at the same value is contained
 * only when it is no more inclusive there.
 */
function holdsInterval(
  domain: DimensionDeclaration["domain"],
  lower: CanonicalDecimal,
  upper: CanonicalDecimal,
  lowerClosed: boolean,
  upperClosed: boolean,
): boolean {
  if (domain === null) return true;
  if (domain.lo !== null) {
    const order = compareDecimal(lower, domain.lo);
    if (order < 0 || (order === 0 && lowerClosed && !domain.loClosed)) return false;
  }
  if (domain.hi !== null) {
    const order = compareDecimal(upper, domain.hi);
    if (order > 0 || (order === 0 && upperClosed && !domain.hiClosed)) return false;
  }
  return true;
}

/**
 * The §2.2.3 rows G14 talks about — (c) scalar/set domain membership, (d)
 * interval containment bound-by-bound, (e) `integersOnly` fractional members
 * — re-derived from the m2 contract text. `encoding` never enters this
 * function: containment is decided on the written value exactly as parsed, so
 * a value is never rescaled to agree with its dimension's encoding.
 */
function admitsDenotation(dimension: DimensionDeclaration | undefined, modifier: Modifier | null): boolean {
  if (modifier === null) return true;
  if (dimension === undefined) return true;
  const domain = dimension.domain;

  switch (modifier.kind) {
    case "scalar":
      if (!holdsScalar(domain, modifier.value)) return false;
      return !(dimension.integersOnly && isFractional(modifier.value));

    case "set":
      for (const value of modifier.values) {
        if (!holdsScalar(domain, value)) return false;
        if (dimension.integersOnly && isFractional(value)) return false;
      }
      return true;

    case "interval":
      return holdsInterval(domain, modifier.lower, modifier.upper, modifier.lowerClosed, modifier.upperClosed);
  }
}

/**
 * G14: a generated modifier against a generated @2 dimension is accepted by
 * `checkDeclarations` exactly when `admitsDenotation` — re-derived from the
 * contract text, not borrowed from `registry.ts` — says its denotation is.
 */
export function checkG14Admission(spec: unknown): string | null {
  const drawn = asG14Spec(spec);
  if (drawn === null) {
    return `G14 needs a {scale, encoding, integersOnly, domain, modifierSpelling} spec; got ${JSON.stringify(spec)}`;
  }

  const environment = environmentFromFile(buildG14RegistryFile(drawn), `the generated \`${G14_DIMENSION}\` registry`);
  if (typeof environment === "string") return environment;

  const label = `\`${G14_TAG}${drawn.modifierSpelling}\``;
  const verdict = occurrenceVerdict(`^${G14_TAG}${drawn.modifierSpelling}`, environment, label);
  if (typeof verdict === "string") return verdict;

  const dimension = environment.dimensions.get(G14_DIMENSION);
  const admitted = admitsDenotation(dimension, verdict.modifier);

  if (verdict.fired === admitted) {
    return `G14 disagreement for ${label}: the re-derived oracle says the denotation is ${admitted ? "admitted" : "not admitted"}, but checkDeclarations ${verdict.fired ? "fired RN006" : "accepted it"} (domain ${JSON.stringify(drawn.domain)}, integersOnly ${String(drawn.integersOnly)})`;
  }
  return null;
}

/**
 * G14's no-rescaling guarantee: a probability dimension encoded `"percent"`
 * over `[0,100]` admits both `^p90` and `^p[0.9]`; the identical occurrence
 * `^p90` against the same value re-declared `"unit"` over `[0,1]` fires
 * RN006 — `90` is never silently read as `0.9` because a domain changed its
 * `encoding` label.
 */
export function checkG14NoRescaling(): string | null {
  const tag = "p" as RagName;
  const dimension = "confidence";

  const percentFile = {
    schemaVersion: "renown/registry@2",
    dimensions: {
      [dimension]: {
        scale: "probability",
        encoding: "percent",
        domain: { lo: "0", hi: "100", loClosed: true, hiClosed: true },
        pool: "none",
      },
    },
    tags: { [tag]: { dimension } },
  };
  const unitFile = {
    schemaVersion: "renown/registry@2",
    dimensions: {
      [dimension]: {
        scale: "probability",
        encoding: "unit",
        domain: { lo: "0", hi: "1", loClosed: true, hiClosed: true },
        pool: "none",
      },
    },
    tags: { [tag]: { dimension } },
  };

  const percentEnv = environmentFromFile(percentFile, "the percent-encoded [0,100] registry");
  if (typeof percentEnv === "string") return percentEnv;
  const unitEnv = environmentFromFile(unitFile, "the unit-encoded [0,1] registry");
  if (typeof unitEnv === "string") return unitEnv;

  const p90UnderPercent = occurrenceVerdict(`^${tag}90`, percentEnv, "`^p90` under percent [0,100]");
  if (typeof p90UnderPercent === "string") return p90UnderPercent;
  if (p90UnderPercent.fired) {
    return "G14 no-rescaling: `^p90` must be admitted under a percent-encoded [0,100] domain, but RN006 fired";
  }

  const pPoint9UnderPercent = occurrenceVerdict(`^${tag}[0.9]`, percentEnv, "`^p[0.9]` under percent [0,100]");
  if (typeof pPoint9UnderPercent === "string") return pPoint9UnderPercent;
  if (pPoint9UnderPercent.fired) {
    return "G14 no-rescaling: `^p[0.9]` must be admitted under a percent-encoded [0,100] domain, but RN006 fired";
  }

  const p90UnderUnit = occurrenceVerdict(`^${tag}90`, unitEnv, "`^p90` under unit [0,1]");
  if (typeof p90UnderUnit === "string") return p90UnderUnit;
  if (!p90UnderUnit.fired) {
    return "G14 no-rescaling: `^p90` must fire RN006 under a unit-encoded [0,1] domain — 90 must never be silently read as 0.9";
  }

  return null;
}

/**
 * G14's openness pin: `[0,1]` against a domain of `[0,1)` fires RN006 on the
 * strength of the closed upper bound alone; `[0,1)` against the identical
 * domain is admitted.
 */
export function checkG14Openness(): string | null {
  const tag = "span" as RagName;
  const dimension = "span-dim";

  const file = {
    schemaVersion: "renown/registry@2",
    dimensions: {
      [dimension]: {
        scale: "ratio",
        domain: { lo: "0", hi: "1", loClosed: true, hiClosed: false },
        pool: "none",
      },
    },
    tags: { [tag]: { dimension } },
  };
  const environment = environmentFromFile(file, "the [0,1) registry");
  if (typeof environment === "string") return environment;

  const closedUpper = occurrenceVerdict(`^${tag}[0,1]`, environment, "`^span[0,1]` against domain [0,1)");
  if (typeof closedUpper === "string") return closedUpper;
  if (!closedUpper.fired) {
    return "G14 openness: `[0,1]` against a `[0,1)` domain must fire RN006 on the closed upper bound alone, but was accepted";
  }

  const admitted = occurrenceVerdict(`^${tag}[0,1)`, environment, "`^span[0,1)` against domain [0,1)");
  if (typeof admitted === "string") return admitted;
  if (admitted.fired) {
    return "G14 openness: `[0,1)` against a `[0,1)` domain must be admitted (identical bounds and openness), but RN006 fired";
  }

  return null;
}
