/**
 * `@soverain/conformance` — G10–G14 round-trip and canonicalization
 * guarantees, checked against the real corpus and by seeded property.
 *
 * Contract: specs/contracts/r1-interfaces.md §5.2.2 (both subtasks).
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
import {
  markdownProfile,
  parseDocument,
  profileForPath,
  stripDocument,
  textProfile,
  validateGraph,
  type DocumentId,
} from "../../packages/renown-core/src/index.ts";
import {
  pythonProfile,
  stripHostDocument,
  tsJsProfile,
  type CodeProfile,
} from "../../packages/renown-profiles-code/src/index.ts";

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
  { suffix: "conformance/fixtures/renown/indented-code-digraph.md", code: "RN001" },
  { suffix: "conformance/fixtures/renown/sequence-over-indented-code.md", code: "RN008" },
];

/**
 * The two published divergence fixtures fail `check` loudly with their
 * measured codes, and they are the ONLY tracked prose files that fail —
 * never silently skipped from the corpus walk.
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
