/**
 * `@soverain/renown-recall` — increment 1 of `renown recall`, rag-native
 * retrieval (the RAG replacement).
 *
 * Contract: specs/contracts/recall-interfaces.rn §3 (pipeline), §4 (gap
 * report), §7 (increment-1 scope); the committed red suite
 * `test/recall.test.ts` pins the design [ADR-0031].
 *
 * {<Retrieval REUSES the existing posting machinery: candidates come from
 * `queryScope` over the containment forest, so a hit is a distinct top-level
 * sequence that inherits at least one resolved rag — no new index structure
 * exists here. ^decision ^reuse>}
 *
 * {<Every score is goodwill exact-rational arithmetic — `{numerator,
 * denominator}` canonical integer strings, reduced, no float anywhere in the
 * score path — so a replay of the same corpus and query reproduces the same
 * ordering byte-for-byte. ^invariant ^determinism>}
 *
 * {<The engine is synchronous and pure of ambient environment: the registry it
 * resolves against is the one the corpus was indexed under (the stored
 * `declarations`), never `process.env`. ^constraint ^purity>}
 */
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";

import {
  addShare as add,
  compareShare as compare,
  foldRational as rational,
  type Rational,
} from "@soverain/renown-algebra";
import {
  parseSelector,
  queryScope,
  type ScopeMatch,
  type SpanOut,
} from "@soverain/renown-index";
import type { IndexHandle } from "@soverain/renown-index";

// ─── The pinned envelope (recall-interfaces.rn §7) ───────────────────────────

export type Resolution = "exact" | "family" | "near-miss";

export interface RecallWhy {
  readonly rag: string;
  readonly term: string;
  readonly resolution: Resolution;
  readonly via: "written" | "inherited";
  readonly weight: Rational;
}

export interface RecallHit {
  readonly sequenceId: string;
  readonly span: SpanOut;
  readonly score: Rational;
  readonly why: readonly RecallWhy[];
}

export interface RecallGap {
  readonly term: string;
  readonly lexeme: string;
  readonly spans: readonly SpanOut[];
}

export interface RecallResolved {
  readonly term: string;
  readonly rag: string;
  readonly resolution: Resolution;
}

export interface RecallExplain {
  readonly rag: string;
  readonly weight: Rational;
  readonly df: number;
  readonly documents: number;
}

export interface RecallEnvelope {
  readonly ok: true;
  readonly corpus: { readonly root: string; readonly documents: number; readonly failed: number };
  readonly query: { readonly text: string; readonly terms: readonly string[] };
  readonly resolved: readonly RecallResolved[];
  readonly hits: readonly RecallHit[];
  readonly gaps: readonly RecallGap[];
  readonly explain: readonly RecallExplain[];
}

// ─── §3.1 term extraction ────────────────────────────────────────────────────

/** The increment-1 closed stopword list, pinned by the suite. */
const STOPWORDS: ReadonlySet<string> = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "how", "in",
  "is", "it", "of", "on", "or", "that", "the", "to", "was", "what", "when",
  "where", "which", "who", "why", "with",
]);

function extractTerms(question: string): readonly string[] {
  return question
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((term) => term.length > 0 && !STOPWORDS.has(term));
}

// ─── §3.2 the resolution ladder ──────────────────────────────────────────────

/** familyKey: lowercase ASCII, `_` → `-` (the hyphen/case family). */
function familyKey(name: string): string {
  return name.toLowerCase().replace(/_/g, "-");
}

/**
 * Damerau-Levenshtein (optimal string alignment) distance, capped at 2: the
 * ladder only ever asks "is this within 1?", so anything beyond is just "no".
 */
function damerauLevenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 1) return 2;
  const rows = a.length + 1;
  const cols = b.length + 1;
  const dp: number[][] = [];
  for (let i = 0; i < rows; i += 1) dp.push(new Array<number>(cols).fill(0));
  for (let i = 0; i < rows; i += 1) dp[i]![0] = i;
  for (let j = 0; j < cols; j += 1) dp[0]![j] = j;
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(
        dp[i - 1]![j]! + 1,
        dp[i]![j - 1]! + 1,
        dp[i - 1]![j - 1]! + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, dp[i - 2]![j - 2]! + 1);
      }
      dp[i]![j] = best;
    }
  }
  return Math.min(dp[a.length]![b.length]!, 2);
}

interface ResolutionOutcome {
  readonly resolved: readonly RecallResolved[];
  readonly gapTerms: readonly string[];
}

/** Deterministic pick when a family key names several candidates. */
function firstByName(names: readonly string[]): string {
  return [...names].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))[0]!;
}

function resolveTerms(terms: readonly string[], candidates: ReadonlySet<string>): ResolutionOutcome {
  const families = new Map<string, string[]>();
  for (const name of candidates) {
    const key = familyKey(name);
    const held = families.get(key);
    if (held === undefined) families.set(key, [name]);
    else held.push(name);
  }

  const resolved: RecallResolved[] = [];
  const gapTerms: string[] = [];
  const resolvedTerms = new Set<string>();
  const gapped = new Set<string>();

  const record = (entry: RecallResolved): void => {
    if (!resolvedTerms.has(entry.term)) {
      resolvedTerms.add(entry.term);
      resolved.push(entry);
    }
  };

  let i = 0;
  while (i < terms.length) {
    const term = terms[i]!;

    // (1) exact — the term equals a rag name verbatim.
    if (candidates.has(term)) {
      record({ term, rag: term, resolution: "exact" });
      i += 1;
      continue;
    }

    // (2) family, bigram first: the term and its successor joined by `-`;
    // a resolved bigram consumes both terms.
    const successor = terms[i + 1];
    if (successor !== undefined) {
      const bigram = families.get(familyKey(`${term}-${successor}`));
      if (bigram !== undefined) {
        record({ term: `${term} ${successor}`, rag: firstByName(bigram), resolution: "family" });
        i += 2;
        continue;
      }
    }

    // (2) family, the term alone.
    const family = families.get(familyKey(term));
    if (family !== undefined) {
      record({ term, rag: firstByName(family), resolution: "family" });
      i += 1;
      continue;
    }

    // (3) near-miss: within DL distance 1 of exactly one candidate name —
    // ambiguity gaps, never guesses.
    const near: string[] = [];
    for (const name of candidates) {
      if (damerauLevenshtein(term, name) <= 1) near.push(name);
    }
    if (near.length === 1) {
      record({ term, rag: near[0]!, resolution: "near-miss" });
      i += 1;
      continue;
    }

    // A term that resolves to nothing becomes a gap, never a silent drop.
    if (!gapped.has(term)) {
      gapped.add(term);
      gapTerms.push(term);
    }
    i += 1;
  }

  return { resolved, gapTerms };
}

// ─── Index reads ─────────────────────────────────────────────────────────────

interface CorpusFacts {
  readonly corpusId: number;
  readonly root: string;
  readonly documents: number;
  readonly failed: number;
  readonly okDocuments: number;
}

function corpusFacts(handle: IndexHandle, corpusRoot: string): CorpusFacts {
  const root = realpathSync(corpusRoot);
  const found = handle.db.prepare("SELECT corpus_id FROM corpora WHERE root = ?").get(root);
  if (found === undefined) throw new Error(`corpus root is not indexed: ${root}`);
  const corpusId = Number(found["corpus_id"]);

  const counts = handle.db
    .prepare(
      "SELECT COUNT(*) AS documents, COUNT(CASE WHEN status = 'failed' THEN 1 END) AS failed " +
        "FROM documents WHERE corpus_id = ?",
    )
    .get(corpusId);
  const documents = counts === undefined ? 0 : Number(counts["documents"]);
  const failed = counts === undefined ? 0 : Number(counts["failed"]);
  return { corpusId, root, documents, failed, okDocuments: documents - failed };
}

/** Declared tag names ∪ coined (written) names: the resolution candidates. */
function candidateNames(handle: IndexHandle, corpusId: number): ReadonlySet<string> {
  const names = new Set<string>();
  for (const row of handle.db
    .prepare("SELECT tag_name FROM declarations WHERE corpus_id = ?")
    .all(corpusId)) {
    names.add(String(row["tag_name"]));
  }
  for (const row of handle.db
    .prepare(
      "SELECT DISTINCT o.name AS name FROM occurrences o " +
        "JOIN documents d ON d.corpus_id = o.corpus_id AND d.path = o.document_path AND d.status = 'ok' " +
        "WHERE o.corpus_id = ?",
    )
    .all(corpusId)) {
    names.add(String(row["name"]));
  }
  return names;
}

/** df(r): distinct ok documents where r is written (level-0, on a sequence). */
function documentFrequency(handle: IndexHandle, corpusId: number, rag: string): number {
  const row = handle.db
    .prepare(
      "SELECT COUNT(DISTINCT o.document_path) AS df FROM occurrences o " +
        "JOIN documents d ON d.corpus_id = o.corpus_id AND d.path = o.document_path AND d.status = 'ok' " +
        "WHERE o.corpus_id = ? AND o.name = ? AND o.target_kind = 'sequence'",
    )
    .get(corpusId, rag);
  return row === undefined ? 0 : Number(row["df"]);
}

// ─── §3.4 the score algebra ──────────────────────────────────────────────────

/**
 * dist(o): containment steps from the sequence the occurrence is written on up
 * to the hit's maximal sequence — the tightest carriage weighs most.
 */
function containmentDistance(
  handle: IndexHandle,
  corpusId: number,
  source: string,
  top: string,
  cache: Map<string, number>,
): number {
  // {<The cache key joins the two sequence ids with a NUL separator, written
  // as the JS/TS NUL escape rather than a raw byte: a raw NUL earlier made
  // grep (and `git diff`) classify this whole file as binary — the engine
  // `renown recall` exists to replace treated as opaque by the very tool it
  // replaces. The escape yields the byte-identical runtime string (still a
  // NUL between the two ids) with the source itself staying plain text.
  // ^decision ^grep-visible>}
  const key = `${source}\u0000${top}`;
  const held = cache.get(key);
  if (held !== undefined) return held;

  const parentOf = handle.db.prepare(
    "SELECT parent_id FROM sequences WHERE corpus_id = ? AND sequence_id = ?",
  );
  let steps = 0;
  let current = source;
  while (current !== top) {
    const row = parentOf.get(corpusId, current);
    if (row === undefined || row["parent_id"] === null) {
      throw new Error(`sequence ${source} does not sit under ${top}`);
    }
    current = String(row["parent_id"]);
    steps += 1;
    if (steps > 10_000) throw new Error(`containment walk from ${source} did not terminate`);
  }
  cache.set(key, steps);
  return steps;
}

interface RagOnHit {
  readonly rag: string;
  written: boolean;
  contribution: Rational;
}

interface HitAccumulator {
  readonly sequenceId: string;
  readonly span: SpanOut;
  readonly rags: Map<string, RagOnHit>;
}

const ZERO_R = rational(0);

// ─── §4 gap spans ────────────────────────────────────────────────────────────

interface SequenceRow {
  readonly sequenceId: string;
  readonly span: SpanOut;
}

/**
 * The tightest indexed sequences whose raw document slice contains the gap
 * term as a word, case-insensitive — the spans an adopted rag would be
 * written on.
 */
function gapSpans(
  handle: IndexHandle,
  facts: CorpusFacts,
  term: string,
): readonly SpanOut[] {
  const word = new RegExp(`(?<![a-z0-9])${term}(?![a-z0-9])`, "i");
  const spans: SpanOut[] = [];

  for (const documentRow of handle.db
    .prepare("SELECT path FROM documents WHERE corpus_id = ? AND status = 'ok' ORDER BY path")
    .all(facts.corpusId)) {
    const path = String(documentRow["path"]);
    let content: Buffer;
    try {
      content = readFileSync(join(facts.root, path));
    } catch {
      continue;
    }

    const carriers: SequenceRow[] = [];
    for (const row of handle.db
      .prepare(
        "SELECT sequence_id, start_byte, end_byte, start_line, end_line FROM sequences " +
          "WHERE corpus_id = ? AND document_path = ? AND start_byte IS NOT NULL",
      )
      .all(facts.corpusId, path)) {
      const startByte = Number(row["start_byte"]);
      const endByte = Number(row["end_byte"]);
      const slice = content.subarray(startByte, endByte).toString("utf8");
      if (!word.test(slice)) continue;
      carriers.push({
        sequenceId: String(row["sequence_id"]),
        span: {
          path,
          startByte,
          endByte,
          startLine: Number(row["start_line"]),
          endLine: Number(row["end_line"]),
        },
      });
    }

    // Tightest: a carrier survives when no other carrier nests inside it.
    for (const candidate of carriers) {
      const holdsAnother = carriers.some(
        (other) =>
          other.sequenceId !== candidate.sequenceId &&
          other.span.startByte >= candidate.span.startByte &&
          other.span.endByte <= candidate.span.endByte,
      );
      if (!holdsAnother) spans.push(candidate.span);
    }
  }

  spans.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.startByte - b.startByte));
  return spans;
}

// ─── The engine ──────────────────────────────────────────────────────────────

export function recall(handle: IndexHandle, corpusRoot: string, question: string): RecallEnvelope {
  const facts = corpusFacts(handle, corpusRoot);
  const terms = extractTerms(question);
  const candidates = candidateNames(handle, facts.corpusId);
  const { resolved, gapTerms } = resolveTerms(terms, candidates);

  // First resolution wins the why-entry naming for a rag reached twice.
  const resolutionByRag = new Map<string, RecallResolved>();
  for (const entry of resolved) {
    if (!resolutionByRag.has(entry.rag)) resolutionByRag.set(entry.rag, entry);
  }

  // The corpus-rarity table: weight(r) = documents/df(r), ok documents only.
  const weights = new Map<string, { readonly weight: Rational; readonly df: number }>();
  for (const rag of resolutionByRag.keys()) {
    const df = documentFrequency(handle, facts.corpusId, rag);
    if (df > 0) weights.set(rag, { weight: rational(facts.okDocuments, df), df });
  }

  // Retrieval: the up-set queryScope already computes, one probe per rag.
  const hitsById = new Map<string, HitAccumulator>();
  const distances = new Map<string, number>();
  for (const [rag, { weight }] of weights) {
    const parsed = parseSelector(rag);
    if (!parsed.ok) continue;
    const outcome = queryScope(handle, facts.root, parsed.selector);
    if (!outcome.ok) {
      throw new Error(outcome.errors.map((error) => `${error.code} ${error.path}: ${error.message}`).join("; "));
    }
    for (const match of outcome.matches as readonly ScopeMatch[]) {
      let hit = hitsById.get(match.sequenceId);
      if (hit === undefined) {
        hit = { sequenceId: match.sequenceId, span: match.span, rags: new Map() };
        hitsById.set(match.sequenceId, hit);
      }
      let onHit = hit.rags.get(rag);
      if (onHit === undefined) {
        onHit = { rag, written: false, contribution: ZERO_R };
        hit.rags.set(rag, onHit);
      }
      for (const made of match.contributions) {
        const dist = containmentDistance(handle, facts.corpusId, made.source, match.sequenceId, distances);
        if (dist === 0) onHit.written = true;
        // Each level-0 writing contributes weight × 1/(1 + dist): a
        // deliberate repetition is data (renown-spec §6.1).
        onHit.contribution = add(onHit.contribution, rational(weight.numerator, BigInt(weight.denominator) * BigInt(1 + dist)));
      }
    }
  }

  const hits: RecallHit[] = [];
  for (const hit of hitsById.values()) {
    let score = ZERO_R;
    const why: RecallWhy[] = [];
    for (const onHit of hit.rags.values()) {
      score = add(score, onHit.contribution);
      const resolution = resolutionByRag.get(onHit.rag)!;
      why.push({
        rag: onHit.rag,
        term: resolution.term,
        resolution: resolution.resolution,
        via: onHit.written ? "written" : "inherited",
        weight: weights.get(onHit.rag)!.weight,
      });
    }
    // Co-occurrence bonus: (m − 1)/1 when m ≥ 2 distinct rags meet here.
    if (hit.rags.size >= 2) score = add(score, rational(hit.rags.size - 1));
    why.sort((a, b) => (a.rag < b.rag ? -1 : a.rag > b.rag ? 1 : 0));
    hits.push({ sequenceId: hit.sequenceId, span: hit.span, score, why });
  }

  // Score descending; ties by (document path, span start) — byte-stable.
  hits.sort(
    (a, b) =>
      compare(b.score, a.score) ||
      (a.span.path < b.span.path ? -1 : a.span.path > b.span.path ? 1 : a.span.startByte - b.span.startByte),
  );

  const gaps: RecallGap[] = gapTerms.map((term) => ({
    term,
    lexeme: term,
    spans: gapSpans(handle, facts, term),
  }));

  const explain: RecallExplain[] = [...weights.entries()]
    .map(([rag, { weight, df }]) => ({ rag, weight, df, documents: facts.okDocuments }))
    .sort((a, b) => (a.rag < b.rag ? -1 : a.rag > b.rag ? 1 : 0));

  return {
    ok: true,
    corpus: { root: facts.root, documents: facts.documents, failed: facts.failed },
    query: { text: question, terms },
    resolved,
    hits,
    gaps,
    explain,
  };
}
