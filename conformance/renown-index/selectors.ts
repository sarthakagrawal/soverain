/**
 * `@soverain/conformance` — the renown-index selector suite's corpus session
 * and its four checkers.
 *
 * Contract: specs/contracts/m2-interfaces.rn §5.2 — this module indexes the
 * §5.1 query corpus into a temp `SOVERAIN_HOME`, pins the §6.7 worked example
 * (written `deadpan` → S3 and S4; scope `deadpan` → S1 only, with contributions
 * from S3 and S4; inspection of S3's `deadpan` → `confidence[0.7]`; scope
 * `confidence` → no result; reverse inspection by dimension `confidence` over
 * `[0,0.8]` → S3's `deadpan`), the §6.5 overlap vectors, and G4; its first run
 * computes `conformance/fixtures/renown/query-expected.json` (full result
 * records, ids included), self-checks it against those pins, and freezes it
 * (`[ADR-0006]`, the golden-vector pattern conformance/ir already uses). §5.3
 * adds the `QUERY_EXPECTED` entry to `conformance/fixtures-m2.ts`.
 * Normative: renown-spec-1.0.md §6.4 (exact), §6.5 (overlap), §6.6 (dimension),
 * §6.7 (the worked example), §10.2 G4 (matching/indexing correspondence).
 *
 * Every checker returns `null` when its pin holds and a human-readable
 * counterexample otherwise (the M1 `propositions.ts` convention), so a failing
 * assertion reports *why* rather than just `false`.
 *
 * Three properties shape the code below:
 *
 * 1. **Nothing here re-derives a query answer.** The checkers call the package's
 *    public surface and compare its records; the only thing computed locally is
 *    the *identity* a record is expected to carry, and that is read off the
 *    fixture bytes (`only` + `nodeId`) rather than transcribed as a magic
 *    number, so an edit to a fixture surfaces as a relocated pin instead of a
 *    silent miss.
 * 2. **Packages are reached by relative path.** The conformance workspace
 *    declares no dependencies (§0), so both packages are imported through their
 *    `src/index.ts` front doors — never past them.
 * 3. **Every session is hermetic.** A session owns one `mkdtemp` root holding
 *    both the corpus copy and the `SOVERAIN_HOME` the index lives under, and
 *    `close()` removes it. Nothing reads `~/.renown` or the development repo.
 */
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { parseRagLexeme, type Modifier } from "../../packages/renown-core/src/index.ts";
import {
  indexCorpus,
  inspectOccurrence,
  inspectReverse,
  openIndex,
  parseSelector,
  queryScope,
  queryWritten,
  type IndexHandle,
  type QueryOutcome,
  type Selector,
  type SelectorMode,
} from "../../packages/renown-index/src/index.ts";
import { QUERY_CORPUS_DIR, QUERY_EXPECTED } from "../fixtures-m2.ts";

// ─── The session ─────────────────────────────────────────────────────────────

export interface QueryCorpusSession {
  /** The realpath the indexer walked — what every query names the corpus by. */
  readonly corpusRoot: string;
  readonly handle: IndexHandle;
  close(): void;
}

/** The two documents the checkers below pin, by their corpus-relative DocumentId. */
const WORKED_EXAMPLE = "worked-example.rn";
const MODIFIERS = "modifiers.rn";

/**
 * Copy the §5.1 corpus into a temp root, index it under a temp `SOVERAIN_HOME`,
 * hand back the handle.
 *
 * The corpus is *copied* rather than indexed in place for two reasons: the
 * indexer records a corpus by its realpath, so indexing the repo fixture
 * directory would make one suite's database the next suite's stale state; and
 * `violations.rn` is meant to fail, which a hermetic copy lets us observe
 * without any of it reaching the development tree.
 *
 * A corpus-level failure (`RX006`/`RX008`) is thrown rather than returned: it
 * means the fixture environment itself is broken, which is not a pin a checker
 * could report a counterexample for. Failed *documents* are a different thing —
 * `violations.rn` is expected to fail, and `indexCorpus` still reports `ok`.
 */
export function openQueryCorpus(): QueryCorpusSession {
  const base = mkdtempSync(join(realpathSync(tmpdir()), "soverain-query-corpus-"));
  const corpusPath = join(base, "corpus");
  cpSync(fileURLToPath(QUERY_CORPUS_DIR), corpusPath, { recursive: true });

  const env = { SOVERAIN_HOME: join(base, "home") } as const;
  const handle = openIndex({ env });

  let outcome;
  try {
    outcome = indexCorpus(handle, corpusPath, env);
  } catch (thrown) {
    handle.close();
    rmSync(base, { recursive: true, force: true });
    throw thrown;
  }

  if (!outcome.ok) {
    handle.close();
    rmSync(base, { recursive: true, force: true });
    throw new Error(
      `indexing the query corpus failed: ${outcome.errors
        .map((error) => `${error.code} ${error.path}: ${error.message}`)
        .join("; ")}`,
    );
  }

  return {
    corpusRoot: outcome.report.corpusRoot,
    handle,
    close(): void {
      handle.close();
      rmSync(base, { recursive: true, force: true });
    },
  };
}

// ─── Expected identities, read off the fixture bytes ─────────────────────────

function documentBytes(session: QueryCorpusSession, path: string): Buffer {
  return readFileSync(join(session.corpusRoot, path));
}

/**
 * The single byte offset at which `needle` occurs. Uniqueness is the assertion:
 * a fixture edit that repeats or removes an anchor must break loudly here
 * rather than quietly relocate a pin onto the wrong occurrence.
 */
function only(source: Buffer, path: string, needle: string): number {
  const bytes = Buffer.from(needle, "utf8");
  const at = source.indexOf(bytes);
  if (at === -1) throw new Error(`${path} no longer contains \`${needle}\``);
  if (source.indexOf(bytes, at + 1) !== -1) {
    throw new Error(`\`${needle}\` is no longer unique in ${path}`);
  }
  return at;
}

/** An m1 §1.9.2 node id: the byte span the node covers, in its document. */
function nodeId(path: string, startByte: number, endByte: number): string {
  return `${path}#b${startByte}-${endByte}`;
}

/**
 * A node addressed by the text it opens with and the text it closes with —
 * one anchor when the whole span is spellable, two when it straddles lines.
 */
function spanId(source: Buffer, path: string, opens: string, closes: string): string {
  const start = only(source, path, opens);
  return nodeId(path, start, only(source, path, closes) + Buffer.byteLength(closes, "utf8"));
}

/** A rag occurrence: the lexeme span, which starts one byte past its `^` mark. */
function markId(source: Buffer, path: string, mark: string, lexeme: string): string {
  const start = only(source, path, mark) + 1;
  return nodeId(path, start, start + Buffer.byteLength(lexeme, "utf8"));
}

/** §6.7's S1, S3, S4 and the three occurrences the five pins name. */
interface WorkedIds {
  readonly s1: string;
  readonly s3: string;
  readonly s4: string;
  readonly s3Deadpan: string;
  readonly s4Deadpan: string;
  readonly confidence: string;
}

function workedIds(session: QueryCorpusSession): WorkedIds {
  const source = documentBytes(session, WORKED_EXAMPLE);
  const at = (opens: string, closes: string): string =>
    spanId(source, WORKED_EXAMPLE, opens, closes);
  return {
    s1: at("{<They have won", " now.>}"),
    s3: at("{<forever ^deadpan(confidence[0.7])>}", "{<forever ^deadpan(confidence[0.7])>}"),
    s4: at("{<to a writing life ^deadpan,posh>}", "{<to a writing life ^deadpan,posh>}"),
    // Both level-0 `deadpan`s are written bare; their meta-tag distinguishes them.
    s3Deadpan: markId(source, WORKED_EXAMPLE, "^deadpan(", "deadpan"),
    s4Deadpan: markId(source, WORKED_EXAMPLE, "^deadpan,posh", "deadpan"),
    confidence: nodeId(
      WORKED_EXAMPLE,
      only(source, WORKED_EXAMPLE, "confidence[0.7]"),
      only(source, WORKED_EXAMPLE, "confidence[0.7]") + "confidence[0.7]".length,
    ),
  };
}

/**
 * `modifiers.rn`'s occurrences, in document order — which is also the order
 * every query returns them in (pin 7: `(path asc, startByte asc)`), so an
 * expected list below reads in the same order it is written in the fixture.
 */
const MARKS: readonly { readonly mark: string; readonly lexeme: string }[] = [
  { mark: "^vintage-1996", lexeme: "vintage-1996" },
  { mark: "^salience30", lexeme: "salience30" },
  { mark: "^wink5", lexeme: "wink5" },
  { mark: "^wink[4,6]", lexeme: "wink[4,6]" },
  { mark: "^wink{4,5}", lexeme: "wink{4,5}" },
  { mark: "^wink(0,1)", lexeme: "wink(0,1)" },
  { mark: "^wink1", lexeme: "wink1" },
  { mark: "^wink>", lexeme: "wink" },
  { mark: "^model_year1996", lexeme: "model_year1996" },
];

function modifierIds(session: QueryCorpusSession): ReadonlyMap<string, string> {
  const source = documentBytes(session, MODIFIERS);
  const ids = new Map<string, string>();
  for (const { mark, lexeme } of MARKS) {
    ids.set(lexeme, markId(source, MODIFIERS, mark, lexeme));
  }
  return ids;
}

// ─── Selectors ───────────────────────────────────────────────────────────────

function nameSelector(lexeme: string, mode: SelectorMode): Selector {
  const outcome = parseSelector(lexeme, { mode });
  if (!outcome.ok) {
    throw new Error(
      `\`${lexeme}\` is not a selector: ${outcome.errors.map((e) => e.message).join("; ")}`,
    );
  }
  return outcome.selector;
}

const exact = (lexeme: string): Selector => nameSelector(lexeme, "exact");
const overlap = (lexeme: string): Selector => nameSelector(lexeme, "overlap");

/**
 * A dimension denotation is spelled as a lexeme modifier and read by
 * renown-core: the modifier grammar lives in exactly one place (§6 note 2), so
 * `[0,0.8]` is parsed rather than assembled out of `CanonicalDecimal` casts.
 */
function dimension(name: string, denotation: string): Selector {
  const parsed = parseRagLexeme(`d${denotation}`);
  if (parsed === null || parsed.modifier === null) {
    throw new Error(`\`${denotation}\` is not a modifier`);
  }
  return { kind: "dimension", dimension: name, denotation: parsed.modifier as Modifier };
}

// ─── Reading a query outcome ─────────────────────────────────────────────────

/** The occurrence ids a written search returned, flattened in result order. */
function writtenIds(outcome: QueryOutcome<{ readonly occurrences: readonly { readonly ragId: string }[] }>): readonly string[] | string {
  if (!outcome.ok) return failure(outcome.errors);
  return outcome.matches.flatMap((match) => match.occurrences.map((hit) => hit.ragId));
}

function failure(errors: readonly { readonly code: string; readonly message: string }[]): string {
  return `query failed: ${errors.map((error) => `${error.code} ${error.message}`).join("; ")}`;
}

function sameList(label: string, actual: readonly string[] | string, expected: readonly string[]): string | null {
  if (typeof actual === "string") return `${label}: ${actual}`;
  if (actual.length === expected.length && actual.every((id, i) => id === expected[i])) return null;
  return `${label}: expected [${expected.join(", ")}], got [${actual.join(", ")}]`;
}

/** The first counterexample among independently evaluated pins, or `null`. */
function firstFailure(reasons: readonly (string | null)[]): string | null {
  for (const reason of reasons) {
    if (reason !== null) return reason;
  }
  return null;
}

// ─── §6.7's five pins ────────────────────────────────────────────────────────

export function checkWorkedExample(session: QueryCorpusSession): string | null {
  const ids = workedIds(session);
  const { handle, corpusRoot } = session;

  // 1. written `deadpan` → S3 and S4, one occurrence each.
  const written = queryWritten(handle, corpusRoot, exact("deadpan"));
  if (!written.ok) return `written deadpan: ${failure(written.errors)}`;
  const writtenSequences = written.matches.map((match) => match.sequenceId);
  const writtenPin = firstFailure([
    sameList("written deadpan (sequences)", writtenSequences, [ids.s3, ids.s4]),
    sameList("written deadpan (occurrences)", writtenIds(written), [ids.s3Deadpan, ids.s4Deadpan]),
  ]);
  if (writtenPin !== null) return writtenPin;

  // 2. scope `deadpan` → S1 alone, with S3's and S4's occurrences as its
  //    contributions and those sequences as their sources (§6.2, G1).
  const scope = queryScope(handle, corpusRoot, exact("deadpan"));
  if (!scope.ok) return `scope deadpan: ${failure(scope.errors)}`;
  const scopePin = firstFailure([
    sameList("scope deadpan (maximal matches)", scope.matches.map((m) => m.sequenceId), [ids.s1]),
    sameList(
      "scope deadpan (contributions)",
      scope.matches.flatMap((m) => m.contributions.map((c) => c.occurrence.ragId)),
      [ids.s3Deadpan, ids.s4Deadpan],
    ),
    sameList(
      "scope deadpan (sources)",
      scope.matches.flatMap((m) => m.contributions.map((c) => c.source)),
      [ids.s3, ids.s4],
    ),
  ]);
  if (scopePin !== null) return scopePin;

  // 3. inspection of S3's `deadpan` → the meta-tag `confidence[0.7]`, and
  //    nothing under it (no inheritance closure, §6.3).
  const tree = inspectOccurrence(handle, corpusRoot, ids.s3Deadpan);
  if (!tree.ok) return `inspect S3 deadpan: ${failure(tree.errors)}`;
  const root = tree.matches[0];
  if (tree.matches.length !== 1 || root === undefined) {
    return `inspect S3 deadpan: expected one tree, got ${tree.matches.length}`;
  }
  const inspectPin = firstFailure([
    sameList("inspect S3 deadpan (root)", [root.occurrence.ragId], [ids.s3Deadpan]),
    sameList("inspect S3 deadpan (meta-tree)", root.children.map((c) => c.occurrence.ragId), [ids.confidence]),
    root.children[0]?.occurrence.lexeme === "confidence[0.7]"
      ? null
      : `inspect S3 deadpan: expected the meta-tag \`confidence[0.7]\`, got \`${root.children[0]?.occurrence.lexeme ?? "—"}\``,
    root.children.every((child) => child.children.length === 0)
      ? null
      : "inspect S3 deadpan: the meta-tag carries a meta-tree it was never written with",
  ]);
  if (inspectPin !== null) return inspectPin;

  // 4. scope `confidence` → no result: it is a meta-tag, written on a rag
  //    rather than on a sequence, so no scope search ever answers with it.
  const meta = queryScope(handle, corpusRoot, exact("confidence"));
  if (!meta.ok) return `scope confidence: ${failure(meta.errors)}`;
  if (meta.matches.length !== 0) {
    return `scope confidence: expected no result, got [${meta.matches.map((m) => m.sequenceId).join(", ")}]`;
  }

  // 5. reverse inspection by dimension `confidence` over `[0,0.8]` → S3's
  //    `deadpan` occurrence, reported against the sequence it was written on.
  const reverse = inspectReverse(handle, corpusRoot, dimension("confidence", "[0,0.8]"));
  if (!reverse.ok) return `reverse confidence[0,0.8]: ${failure(reverse.errors)}`;
  return firstFailure([
    sameList(
      "reverse confidence[0,0.8] (occurrences)",
      reverse.matches.map((c) => c.occurrence.ragId),
      [ids.s3Deadpan],
    ),
    sameList("reverse confidence[0,0.8] (sources)", reverse.matches.map((c) => c.source), [ids.s3]),
    reverse.coverage !== null && reverse.coverage.declaredNames.join(",") === "confidence"
      ? null
      : `reverse confidence[0,0.8]: expected the coverage report to declare \`confidence\`, got ${JSON.stringify(reverse.coverage)}`,
  ]);
}

// ─── §6.5's overlap vectors ──────────────────────────────────────────────────

/**
 * Each row is a query against `modifiers.rn`, with the written lexemes it must
 * answer with, in document order. The spec's three worked lines appear as rows
 * 1, 2 and 4; the rest are the sharp edges those lines imply — an openness that
 * must exclude a touching endpoint (rows 3 and 4), and the integer restriction
 * an `integersOnly` dimension imposes *before* intersection (rows 8 and 9).
 */
const OVERLAP_VECTORS: readonly { readonly selector: string; readonly expected: readonly string[] }[] = [
  // §6.5: "query wink5 overlaps wink[4,6]".
  { selector: "wink5", expected: ["wink5", "wink[4,6]", "wink{4,5}"] },
  // §6.5: "query wink{4,5} overlaps wink[3,4]", read from the corpus's side —
  // `[3,4]` meets `{4,5}` at the single shared value 4, and misses `wink5`.
  { selector: "wink[3,4]", expected: ["wink[4,6]", "wink{4,5}"] },
  // Both ends open: 4 and 5 are excluded, so the set is missed and only the
  // interval that has room strictly between them survives.
  { selector: "wink(4,5)", expected: ["wink[4,6]"] },
  // §6.5: "query wink(0,1) does not overlap wink1" — a single touching point
  // matches only when both sides close there.
  { selector: "wink(0,1)", expected: ["wink(0,1)"] },
  { selector: "wink1", expected: ["wink1"] },
  { selector: "wink[4,6]", expected: ["wink5", "wink[4,6]", "wink{4,5}"] },
  { selector: "wink{4,5}", expected: ["wink5", "wink[4,6]", "wink{4,5}"] },
  // `salience` is ordinal/`integersOnly`: `[29.5,30.5]` first intersects the
  // integers down to `{30}`, which is exactly the written scalar.
  { selector: "salience[29.5,30.5]", expected: ["salience30"] },
  // …and `(30,31)` admits no integer at all, so it denotes nothing.
  { selector: "salience(30,31)", expected: [] },
  { selector: "model_year[1990,2000]", expected: ["model_year1996"] },
];

export function checkOverlapVectors(session: QueryCorpusSession): string | null {
  const ids = modifierIds(session);
  return firstFailure(
    OVERLAP_VECTORS.map((vector) =>
      sameList(
        `overlap ${vector.selector}`,
        writtenIds(queryWritten(session.handle, session.corpusRoot, overlap(vector.selector))),
        vector.expected.map((lexeme) => ids.get(lexeme) ?? `<no ${lexeme} in ${MODIFIERS}>`),
      ),
    ),
  );
}

// ─── §10.2 G4: neither complete mode refines the other ───────────────────────

/**
 * G4's operative clause: "modifier-free exact search sees unmodified
 * occurrences while overlap does not". The two halves are pinned against the
 * same name so the asymmetry is visible in one place — and both directions of
 * non-refinement are pinned with them, because a mode that merely returned
 * *more* would still refine.
 */
const EXACT_VECTORS: readonly { readonly selector: string; readonly expected: readonly string[] }[] = [
  // §6.4: "a selector with no modifier matches every occurrence of that name",
  // bare `wink` included — the wildcard rule G4 keeps separate from equality.
  {
    selector: "wink",
    expected: ["wink5", "wink[4,6]", "wink{4,5}", "wink(0,1)", "wink1", "wink"],
  },
  // §6.4's canonicalization table: `5 ≡ [5] ≡ [5,5] ≡ {5}`, and `{4,5} ≠ [4,5]`.
  { selector: "wink5", expected: ["wink5"] },
  { selector: "wink[5]", expected: ["wink5"] },
  { selector: "wink[5,5]", expected: ["wink5"] },
  { selector: "wink{5}", expected: ["wink5"] },
  { selector: "wink[4,5]", expected: [] },
  { selector: "wink{4,5}", expected: ["wink{4,5}"] },
  // A name that merely looks numeric is still a bare occurrence.
  { selector: "vintage-1996", expected: ["vintage-1996"] },
];

export function checkExactBareVectors(session: QueryCorpusSession): string | null {
  const ids = modifierIds(session);
  const id = (lexeme: string): string => ids.get(lexeme) ?? `<no ${lexeme} in ${MODIFIERS}>`;
  const run = (selector: Selector): readonly string[] | string =>
    writtenIds(queryWritten(session.handle, session.corpusRoot, selector));

  const exactPins = EXACT_VECTORS.map((vector) =>
    sameList(`exact ${vector.selector}`, run(exact(vector.selector)), vector.expected.map(id)),
  );

  // The other half of G4: an absent modifier denotes the empty set (§6.5), so
  // the same modifier-free selector answers with nothing in overlap mode — and
  // in particular never with the bare occurrence exact mode just returned.
  const barePins = ["wink", "vintage-1996"].map((name) =>
    sameList(`overlap ${name} (absent modifier denotes the empty set)`, run(overlap(name)), []),
  );

  // Non-refinement, both ways, over one written corpus: overlap `wink5` holds
  // occurrences exact `wink5` does not, and exact `wink` holds the bare
  // occurrence no overlap query can ever return.
  const exactWink5 = run(exact("wink5"));
  const overlapWink5 = run(overlap("wink5"));
  const exactWink = run(exact("wink"));
  const refinement = firstFailure([
    typeof overlapWink5 === "string" || typeof exactWink5 === "string"
      ? "G4: `wink5` did not answer in both modes"
      : overlapWink5.some((hit) => !exactWink5.includes(hit))
        ? null
        : "G4: overlap `wink5` returned nothing beyond exact `wink5` — overlap would refine exact",
    typeof exactWink === "string"
      ? "G4: exact `wink` did not answer"
      : exactWink.includes(id("wink"))
        ? null
        : "G4: exact `wink` missed the bare occurrence it is the wildcard rule for",
  ]);

  return firstFailure([...exactPins, ...barePins, refinement]);
}

// ─── The frozen golden vectors (§5.2) ────────────────────────────────────────

/** The one golden-file schema this suite speaks. */
const GOLDEN_SCHEMA_VERSION = "soverain/renown-query-golden@1";

interface GoldenFile {
  readonly schemaVersion: string;
  readonly vectors: Readonly<Record<string, unknown>>;
}

/**
 * Every query the frozen file records, in the order it carries them. The
 * records are the §2.4 outcome shapes verbatim — matches, spans, node ids,
 * coverage — so the file pins the whole answer and not merely its cardinality.
 * Nothing in a record names the temp root: spans carry corpus-relative
 * DocumentIds, which is what makes the file reproducible across sessions.
 */
const VECTORS: readonly {
  readonly name: string;
  readonly run: (session: QueryCorpusSession) => unknown;
}[] = [
  // §6.7's five pins.
  {
    name: "written/deadpan",
    run: (s) => queryWritten(s.handle, s.corpusRoot, exact("deadpan")),
  },
  { name: "scope/deadpan", run: (s) => queryScope(s.handle, s.corpusRoot, exact("deadpan")) },
  {
    name: "inspect/s3-deadpan",
    run: (s) => inspectOccurrence(s.handle, s.corpusRoot, workedIds(s).s3Deadpan),
  },
  { name: "scope/confidence", run: (s) => queryScope(s.handle, s.corpusRoot, exact("confidence")) },
  {
    name: "reverse/dimension-confidence[0,0.8]",
    run: (s) => inspectReverse(s.handle, s.corpusRoot, dimension("confidence", "[0,0.8]")),
  },
  // §6.6: a dimension selector in written search, with its coverage report.
  {
    name: "written/dimension-salience[0,50]",
    run: (s) => queryWritten(s.handle, s.corpusRoot, dimension("salience", "[0,50]")),
  },
  // §6.5 and G4, one record per vector row.
  ...OVERLAP_VECTORS.map((vector) => ({
    name: `overlap/${vector.selector}`,
    run: (s: QueryCorpusSession) =>
      queryWritten(s.handle, s.corpusRoot, overlap(vector.selector)),
  })),
  ...EXACT_VECTORS.map((vector) => ({
    name: `exact/${vector.selector}`,
    run: (s: QueryCorpusSession) => queryWritten(s.handle, s.corpusRoot, exact(vector.selector)),
  })),
  {
    name: "overlap/wink (absent modifier)",
    run: (s) => queryWritten(s.handle, s.corpusRoot, overlap("wink")),
  },
  {
    name: "overlap/vintage-1996 (absent modifier)",
    run: (s) => queryWritten(s.handle, s.corpusRoot, overlap("vintage-1996")),
  },
];

function computeRecords(session: QueryCorpusSession): GoldenFile {
  const vectors: Record<string, unknown> = {};
  for (const vector of VECTORS) {
    vectors[vector.name] = vector.run(session);
  }
  return { schemaVersion: GOLDEN_SCHEMA_VERSION, vectors };
}

/**
 * Recompute every record and compare it to the frozen file.
 *
 * The first run — the one that ran before `query-expected.json` existed —
 * self-checks the computed records against §6.7, §6.5 and G4 through the three
 * checkers above and only then writes the file. Once written the file is
 * committed and frozen (`[ADR-0006]`): from then on this is a pure comparison,
 * and a difference is a report of *which* vector moved, not a bare `false`.
 */
export function checkFrozenVectors(session: QueryCorpusSession): string | null {
  const computed = computeRecords(session);
  const path = fileURLToPath(QUERY_EXPECTED);

  if (!existsSync(path)) {
    const unsound = firstFailure([
      checkWorkedExample(session),
      checkOverlapVectors(session),
      checkExactBareVectors(session),
    ]);
    if (unsound !== null) return `refusing to freeze vectors that fail their own pins: ${unsound}`;
    writeFileSync(path, `${JSON.stringify(computed, null, 2)}\n`, "utf8");
    return null;
  }

  let frozen: GoldenFile;
  try {
    frozen = JSON.parse(readFileSync(path, "utf8")) as GoldenFile;
  } catch (thrown) {
    return `query-expected.json does not parse: ${(thrown as Error).message}`;
  }

  if (frozen.schemaVersion !== GOLDEN_SCHEMA_VERSION) {
    return `query-expected.json is schema \`${frozen.schemaVersion}\`, this suite speaks \`${GOLDEN_SCHEMA_VERSION}\``;
  }

  const recorded = frozen.vectors ?? {};
  const extra = Object.keys(recorded).filter(
    (name) => !VECTORS.some((vector) => vector.name === name),
  );
  if (extra.length > 0) {
    return `query-expected.json records vectors this suite no longer computes: ${extra.join(", ")}`;
  }

  for (const vector of VECTORS) {
    if (!Object.hasOwn(recorded, vector.name)) {
      return `query-expected.json is missing the frozen record for \`${vector.name}\``;
    }
    const expected = JSON.stringify(recorded[vector.name]);
    const actual = JSON.stringify(computed.vectors[vector.name]);
    if (actual !== expected) {
      return `\`${vector.name}\` no longer reproduces its frozen record:\n  frozen:     ${expected}\n  recomputed: ${actual}`;
    }
  }

  return null;
}
