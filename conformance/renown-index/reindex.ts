/**
 * `@soverain/conformance` — the incremental-reindex pins and the unified CLI's
 * `check|strip` byte-identity cross-check.
 *
 * Contract: specs/contracts/m2-interfaces.md §5.2 — reindex idempotence
 * (§2.3.4), hash-based invalidation (§2.3 pin 3: touch the mtime → skipped;
 * change the bytes → re-parsed), registry-digest invalidation, removed-file
 * cleanup (§2.3.3), plus the byte-identity cross-check of the unified front door
 * against `packages/renown-core`'s bin over `RAG_AS_RULE_RN` (m1-interfaces
 * §1.7, m2 §2.5 pin 1). This task also owns `checkpoints/m2-demo.sh` and
 * `conformance/node-smoke-m2.mjs` (architecture.rn §4 addenda 6+9); m2 §6.5 pins
 * the demo's expected failing documents.
 *
 * Every checker returns `null` when its pin holds and a human-readable
 * counterexample otherwise (the M1 `propositions.ts` convention that
 * `selectors.ts` follows), so a failing assertion reports *why* rather than just
 * `false`.
 *
 * Four properties shape the code below:
 *
 * 1. **Every checker owns its corpus.** A reindex pin is a statement about a
 *    corpus *changing*, so these suites cannot share the read-only session
 *    `selectors.ts` opens: each one `mkdtemp`s a root, writes its own documents,
 *    mutates them, and removes the root on the way out. Nothing reads
 *    `~/.renown`, the development repo, or the network — `SOVERAIN_HOME` is an
 *    explicit key in an explicit `env` record, never `process.env`.
 * 2. **The corpus is written here, not borrowed.** The §5.1 fixture corpus is
 *    frozen input for the selector suite; mutating a copy of it would make these
 *    pins depend on bytes that exist for another reason. Three tiny documents —
 *    two that parse, one that does not — are enough to separate "re-parsed" from
 *    "skipped" from "dropped".
 * 3. **Invalidation is observed from both sides.** A counter alone would pass if
 *    the indexer reported `parsed: 1` and wrote nothing, so every checker that
 *    claims a re-parse also asks the *queries* what changed, and every checker
 *    that claims a skip also asks whether the answers stayed identical.
 * 4. **The CLI cross-check compares bytes, not shapes.** Both front doors are
 *    spawned over the same absolute operand and their stdout, stderr and exit
 *    codes are compared as buffers — that is the whole content of "byte
 *    identity", and rendering the streams as strings first would hide exactly
 *    the encoding and trailing-newline differences it exists to catch.
 */
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  indexCorpus,
  openIndex,
  parseSelector,
  queryScope,
  queryWritten,
  type IndexHandle,
  type IndexReport,
  type Selector,
} from "../../packages/renown-index/src/index.ts";
import {
  RAG_AS_RULE_MD,
  RAG_AS_RULE_RN,
  RENOWN_INDENTED_DIGRAPH,
  RENOWN_SEQ_OVER_INDENTED,
} from "../fixtures.ts";

// ─── The hermetic corpus session ─────────────────────────────────────────────

/** The three documents every reindex corpus starts from. */
const ALPHA = "alpha.rn";
const BETA = "beta.rn";
const BROKEN = "broken.rn";

/** The corpus registry layer; `.json` has no profile, so the walk never indexes it. */
const REGISTRY = "renown-registry.json";

const DOCUMENTS: Readonly<Record<string, string>> = {
  [ALPHA]: "{<Alpha reads ^wink5 and ^deadpan(confidence[0.7])>}\n",
  [BETA]: "{<Beta reads ^wink[4,6] and ^deadpan>}\n",
  // §2.3.5: a document that fails to parse is recorded with its diagnostics and
  // contributes no rows — and it must still be *skipped* on an unchanged
  // re-index, which is what makes `failed: 0` in pin 4 a real claim.
  [BROKEN]: "{<Broken opens a sequence the document never closes\n",
};

/**
 * A registry layer `alpha.rn` violates and `beta.rn` does not: `confidence[0.7]`
 * falls outside the declared `[0,0.5]`. Adding it changes the environment digest
 * *and* one document's verdict, so a digest-driven re-parse is visible in the
 * query answers rather than only in a counter.
 */
const CONFIDENCE_REGISTRY = `${JSON.stringify(
  {
    schemaVersion: "renown/registry@1",
    dimensions: {
      "confidence-level": {
        scale: "probability",
        encoding: "unit",
        domain: { lo: "0", hi: "0.5", loClosed: true, hiClosed: true },
        pool: "none",
      },
    },
    tags: { confidence: { dimension: "confidence-level" } },
  },
  null,
  2,
)}\n`;

interface Corpus {
  /** The realpath the indexer walks — also what a query names the corpus by. */
  readonly root: string;
  readonly handle: IndexHandle;
  /** Runs `indexCorpus`; a corpus-level failure (RX003/RX006/RX008) throws. */
  index(): IndexReport;
  path(name: string): string;
  write(name: string, contents: string): void;
  remove(name: string): void;
  close(): void;
}

/**
 * A temp root holding both the corpus and the `SOVERAIN_HOME` its index lives
 * under. The corpus directory sits inside a `mkdtemp` holder so the holder can
 * be removed wholesale, and the holder is resolved through `realpathSync`
 * because a corpus is recorded — and queried — by its realpath: on macOS
 * `tmpdir()` answers a symlink, and an unresolved root would name a corpus the
 * index has never heard of.
 */
function openCorpus(label: string): Corpus {
  const holder = realpathSync(mkdtempSync(join(tmpdir(), `soverain-reindex-${label}-`)));
  const root = join(holder, "corpus");
  const env: Readonly<Record<string, string | undefined>> = { SOVERAIN_HOME: join(holder, "home") };

  let handle: IndexHandle;
  try {
    mkdirSync(root, { recursive: true });
    for (const [name, contents] of Object.entries(DOCUMENTS)) {
      writeFileSync(join(root, name), contents, "utf8");
    }
    handle = openIndex({ env });
  } catch (thrown) {
    rmSync(holder, { recursive: true, force: true });
    throw thrown;
  }

  return {
    root,
    handle,
    index(): IndexReport {
      const outcome = indexCorpus(handle, root, env);
      if (!outcome.ok) {
        throw new Error(
          `indexCorpus failed: ${outcome.errors
            .map((error) => `${error.code} ${error.path}: ${error.message}`)
            .join("; ")}`,
        );
      }
      return outcome.report;
    },
    path: (name) => join(root, name),
    write(name, contents): void {
      writeFileSync(join(root, name), contents, "utf8");
    },
    remove(name): void {
      rmSync(join(root, name), { force: true });
    },
    close(): void {
      handle.close();
      rmSync(holder, { recursive: true, force: true });
    },
  };
}

/** Runs `body` against a fresh corpus and always removes the temp holder. */
function withCorpus(label: string, body: (corpus: Corpus) => string | null): string | null {
  let corpus: Corpus;
  try {
    corpus = openCorpus(label);
  } catch (thrown) {
    return `could not open the ${label} corpus: ${(thrown as Error).message}`;
  }
  try {
    return body(corpus);
  } catch (thrown) {
    return `${label}: ${(thrown as Error).message}`;
  } finally {
    corpus.close();
  }
}

// ─── Reading the corpus back ─────────────────────────────────────────────────

function selector(lexeme: string): Selector {
  const outcome = parseSelector(lexeme, { mode: "exact" });
  if (!outcome.ok) {
    throw new Error(
      `\`${lexeme}\` is not a selector: ${outcome.errors.map((error) => error.message).join("; ")}`,
    );
  }
  return outcome.selector;
}

interface DocumentRow {
  readonly path: string;
  readonly status: string;
  readonly digest: string;
}

function documentRows(corpus: Corpus): readonly DocumentRow[] {
  return corpus.handle.db
    .prepare(
      "SELECT d.path AS path, d.status AS status, d.content_sha256 AS digest FROM documents d " +
        "JOIN corpora c ON c.corpus_id = d.corpus_id WHERE c.root = ? ORDER BY d.path",
    )
    .all(corpus.root)
    .map((row) => ({
      path: String(row["path"]),
      status: String(row["status"]),
      digest: String(row["digest"]),
    }));
}

function documentRow(corpus: Corpus, path: string): DocumentRow | null {
  return documentRows(corpus).find((row) => row.path === path) ?? null;
}

/**
 * The answers pin 4 calls "identical query results", as one comparable string:
 * a written search (occurrence identities and spans), a scope search (maximal
 * matches and their contributions), and the stored per-document state both are
 * derived from. Comparing whole outcome records rather than a count is what
 * makes "identical" mean identical.
 */
function answers(corpus: Corpus): string {
  return JSON.stringify({
    written: queryWritten(corpus.handle, corpus.root, selector("wink")),
    scope: queryScope(corpus.handle, corpus.root, selector("deadpan")),
    documents: documentRows(corpus),
  });
}

/** The stored diagnostics of one document, as their RN codes in stored order. */
function diagnosticCodes(corpus: Corpus, path: string): readonly string[] {
  const row = corpus.handle.db
    .prepare(
      "SELECT d.diagnostics AS diagnostics FROM documents d " +
        "JOIN corpora c ON c.corpus_id = d.corpus_id WHERE c.root = ? AND d.path = ?",
    )
    .get(corpus.root, path);
  const stored = row?.["diagnostics"];
  if (typeof stored !== "string") return [];
  return (JSON.parse(stored) as readonly { readonly code: string }[]).map((entry) => entry.code);
}

/**
 * Every row one document owns, per table (§2.3.3: "all rows for one document are
 * replaced inside one transaction"). The modifier tables are the interesting
 * ones: they key on `(corpus_id, rag_id)` and carry no path, so they can only be
 * reached through the occurrences that name them — which is also the only way
 * the indexer can delete them.
 */
function rowCounts(corpus: Corpus, path: string): Readonly<Record<string, number>> {
  const empty = { documents: 0, sequences: 0, occurrences: 0, intervals: 0, setValues: 0 };
  const corpusRow = corpus.handle.db
    .prepare("SELECT corpus_id FROM corpora WHERE root = ?")
    .get(corpus.root);
  if (corpusRow === undefined) return empty;
  const id = Number(corpusRow["corpus_id"]);

  const count = (sql: string, ...params: readonly (string | number)[]): number =>
    Number(corpus.handle.db.prepare(sql).get(...params)?.["n"] ?? 0);
  const ownedRags =
    "rag_id IN (SELECT rag_id FROM occurrences WHERE corpus_id = ? AND document_path = ?)";

  return {
    documents: count("SELECT COUNT(*) AS n FROM documents WHERE corpus_id = ? AND path = ?", id, path),
    sequences: count(
      "SELECT COUNT(*) AS n FROM sequences WHERE corpus_id = ? AND document_path = ?",
      id,
      path,
    ),
    occurrences: count(
      "SELECT COUNT(*) AS n FROM occurrences WHERE corpus_id = ? AND document_path = ?",
      id,
      path,
    ),
    intervals: count(
      `SELECT COUNT(*) AS n FROM modifier_intervals WHERE corpus_id = ? AND ${ownedRags}`,
      id,
      id,
      path,
    ),
    setValues: count(
      `SELECT COUNT(*) AS n FROM modifier_set_values WHERE corpus_id = ? AND ${ownedRags}`,
      id,
      id,
      path,
    ),
  };
}

/** The occurrence lexemes a written search answers with, in result order. */
function writtenLexemes(corpus: Corpus, lexeme: string): readonly string[] {
  const outcome = queryWritten(corpus.handle, corpus.root, selector(lexeme));
  if (!outcome.ok) {
    throw new Error(
      `written \`${lexeme}\` failed: ${outcome.errors.map((error) => error.message).join("; ")}`,
    );
  }
  return outcome.matches.flatMap((match) => match.occurrences.map((hit) => hit.lexeme));
}

// ─── Reporting ───────────────────────────────────────────────────────────────

function firstFailure(reasons: readonly (string | null)[]): string | null {
  for (const reason of reasons) {
    if (reason !== null) return reason;
  }
  return null;
}

function sameNumber(label: string, actual: number, expected: number): string | null {
  return actual === expected ? null : `${label}: expected ${expected}, got ${actual}`;
}

function sameList(
  label: string,
  actual: readonly string[],
  expected: readonly string[],
): string | null {
  if (actual.length === expected.length && actual.every((item, i) => item === expected[i])) {
    return null;
  }
  return `${label}: expected [${expected.join(", ")}], got [${actual.join(", ")}]`;
}

/** The counters §2.3.4 pins for a re-index that must find nothing to do. */
function noOp(label: string, report: IndexReport): string | null {
  return firstFailure([
    sameNumber(`${label} parsed`, report.parsed, 0),
    sameNumber(`${label} failed`, report.failed, 0),
    sameNumber(`${label} removed`, report.removed, 0),
    sameNumber(`${label} skipped`, report.skipped, report.scanned),
  ]);
}

// ─── §2.3.4 idempotence ──────────────────────────────────────────────────────

/**
 * The pin verbatim: re-indexing an unchanged corpus reports
 * `parsed: 0, failed: 0, removed: 0` and identical query results.
 *
 * `failed: 0` is the sharp half. `broken.rn` fails on the first run and is still
 * a failed document afterwards — the counter reports *this run's* work, and a
 * failed document whose bytes did not move is skipped like any other, so an
 * implementation that re-parsed failures "to be safe" would break the pin here
 * rather than at some later scale.
 */
export function checkReindexIdempotence(): string | null {
  return withCorpus("idempotence", (corpus) => {
    const first = corpus.index();
    const before = answers(corpus);

    const firstRun = firstFailure([
      sameNumber("first run scanned", first.scanned, 3),
      sameNumber("first run parsed", first.parsed, 2),
      sameNumber("first run failed", first.failed, 1),
      sameNumber("first run skipped", first.skipped, 0),
      sameNumber("first run removed", first.removed, 0),
      first.corpusRoot === corpus.root
        ? null
        : `the report names ${first.corpusRoot}, not the corpus root ${corpus.root}`,
      // Without this the comparison below could hold vacuously — two identical
      // *failures* to answer are also identical.
      sameList("written wink (first run)", writtenLexemes(corpus, "wink"), ["wink5", "wink[4,6]"]),
      sameList(
        "documents (first run)",
        documentRows(corpus).map((row) => `${row.path}:${row.status}`),
        [`${ALPHA}:ok`, `${BETA}:ok`, `${BROKEN}:failed`],
      ),
    ]);
    if (firstRun !== null) return firstRun;

    const second = corpus.index();
    const pin = firstFailure([
      noOp("re-index", second),
      sameNumber("re-index scanned", second.scanned, first.scanned),
      second.registryDigest === first.registryDigest
        ? null
        : `re-index moved the registry digest with no registry change: ${first.registryDigest} → ${second.registryDigest}`,
    ]);
    if (pin !== null) return pin;

    const after = answers(corpus);
    if (after !== before) {
      return `re-indexing an unchanged corpus changed the answers:\n  before: ${before}\n  after:  ${after}`;
    }

    // A third run is not redundant: idempotence that only held once would be a
    // first-run artefact rather than the fixed point §2.3.4 names.
    const third = corpus.index();
    return firstFailure([
      noOp("third re-index", third),
      answers(corpus) === before ? null : "a third re-index changed the answers",
    ]);
  });
}

// ─── §2.3 pin 3, half one: mtime is never an input ───────────────────────────

/**
 * Touch every file's timestamps an hour into the future, change no bytes,
 * re-index. Everything must skip.
 *
 * The pin reads "hash-based, never mtime-based", and this is the half a
 * plausible implementation gets wrong for performance reasons: `statSync` is
 * cheaper than reading the file. The counters below are what an mtime-driven
 * indexer cannot produce.
 */
export function checkMtimeOnlySkips(): string | null {
  return withCorpus("mtime", (corpus) => {
    const first = corpus.index();
    const before = answers(corpus);
    const answering = sameList("written wink (before the touch)", writtenLexemes(corpus, "wink"), [
      "wink5",
      "wink[4,6]",
    ]);
    if (answering !== null) return answering;

    const future = new Date(Date.now() + 3_600_000);
    let touched = 0;
    for (const name of Object.keys(DOCUMENTS)) {
      const path = corpus.path(name);
      const was = statSync(path).mtimeMs;
      utimesSync(path, future, future);
      if (statSync(path).mtimeMs === was) {
        return `touching ${name} did not move its mtime, so the pin would be untested`;
      }
      touched += 1;
    }
    if (touched !== first.scanned) {
      return `touched ${touched} files but the walk scanned ${first.scanned}`;
    }

    const second = corpus.index();
    const pin = noOp("mtime-only re-index", second);
    if (pin !== null) return pin;

    const after = answers(corpus);
    return after === before
      ? null
      : `an mtime-only touch changed the answers:\n  before: ${before}\n  after:  ${after}`;
  });
}

// ─── §2.3 pin 3, half two: bytes are always an input ─────────────────────────

/**
 * Rewrite one document's bytes while *restoring* its mtime, re-index.
 *
 * `^wink5` → `^wink7` is the same byte length, so neither the mtime nor the size
 * moves: the content digest is the only thing that changed, and it is the only
 * thing the pin allows to matter. Exactly one document re-parses, its old
 * occurrence stops answering and its new one starts — the row replacement of
 * §2.3.3, observed from the query side.
 */
export function checkContentChangeReparses(): string | null {
  return withCorpus("content", (corpus) => {
    corpus.index();
    const originalDigest = documentRow(corpus, ALPHA)?.digest ?? null;
    if (originalDigest === null) return `${ALPHA} was not indexed on the first run`;

    const beforePin = sameList("written wink (before)", writtenLexemes(corpus, "wink"), [
      "wink5",
      "wink[4,6]",
    ]);
    if (beforePin !== null) return beforePin;

    const source = DOCUMENTS[ALPHA] as string;
    const rewritten = source.replace("^wink5", "^wink7");
    if (rewritten === source) return `${ALPHA} no longer contains \`^wink5\` to rewrite`;
    if (rewritten.length !== source.length) {
      return "the rewrite changed the byte length, so a size heuristic would also have caught it";
    }

    const path = corpus.path(ALPHA);
    const stamp = statSync(path);
    writeFileSync(path, rewritten, "utf8");
    utimesSync(path, stamp.atime, stamp.mtime);
    if (statSync(path).mtimeMs !== stamp.mtimeMs) {
      return `rewriting ${ALPHA} moved its mtime, so the pin would be untested`;
    }

    const second = corpus.index();
    const counters = firstFailure([
      sameNumber("content-change parsed", second.parsed, 1),
      sameNumber("content-change failed", second.failed, 0),
      sameNumber("content-change removed", second.removed, 0),
      sameNumber("content-change skipped", second.skipped, second.scanned - 1),
    ]);
    if (counters !== null) return counters;

    const stored = documentRow(corpus, ALPHA);
    if (stored === null) return `${ALPHA} lost its document row on the re-parse`;
    if (stored.digest === originalDigest) {
      return `${ALPHA} kept its old content digest ${originalDigest} after a rewrite`;
    }

    // The replacement is total: the old occurrence is gone rather than left
    // beside the new one.
    return firstFailure([
      sameList("written wink (after)", writtenLexemes(corpus, "wink"), ["wink7", "wink[4,6]"]),
      sameList("written wink5 (after)", writtenLexemes(corpus, "wink5"), []),
      sameList("written wink7 (after)", writtenLexemes(corpus, "wink7"), ["wink7"]),
    ]);
  });
}

// ─── §2.3 pin 3, half three: the registry digest ─────────────────────────────

/**
 * Add a corpus registry layer, re-index; withdraw it, re-index again.
 *
 * Nothing about the *documents* changes on disk, so a purely content-driven
 * indexer would skip everything — and would then answer queries from rows built
 * under declarations that no longer hold. Both directions are pinned because the
 * digest is a function of the effective environment (§2.2 pin 4): withdrawing
 * the layer must restore the original digest exactly, which a monotonic
 * "environment has changed" flag would not.
 */
export function checkRegistryDigestInvalidation(): string | null {
  return withCorpus("registry", (corpus) => {
    const first = corpus.index();
    if (documentRow(corpus, ALPHA)?.status !== "ok") {
      return `${ALPHA} should index cleanly while no declaration is in force`;
    }

    corpus.write(REGISTRY, CONFIDENCE_REGISTRY);
    const second = corpus.index();
    const declared = firstFailure([
      second.registryDigest === first.registryDigest
        ? `adding a registry layer left the digest at ${first.registryDigest}`
        : null,
      // Every document is re-parsed: the digest is a corpus-wide input, so no
      // document's stored rows survive it — not even an unaffected one.
      sameNumber("registry-change scanned", second.scanned, first.scanned),
      sameNumber("registry-change skipped", second.skipped, 0),
      sameNumber("registry-change parsed", second.parsed, 1),
      sameNumber("registry-change failed", second.failed, 2),
      sameNumber("registry-change removed", second.removed, 0),
    ]);
    if (declared !== null) return declared;

    const violating = firstFailure([
      documentRow(corpus, ALPHA)?.status === "failed"
        ? null
        : `\`confidence[0.7]\` should violate the declared domain [0,0.5], but ${ALPHA} is \`${String(
            documentRow(corpus, ALPHA)?.status,
          )}\``,
      sameList(`${ALPHA} diagnostics`, diagnosticCodes(corpus, ALPHA), ["RN006"]),
      // A failed document contributes no rows at all (renown-spec §9.8).
      sameNumber(`${ALPHA} sequence rows`, rowCounts(corpus, ALPHA)["sequences"] ?? -1, 0),
      sameNumber(`${ALPHA} occurrence rows`, rowCounts(corpus, ALPHA)["occurrences"] ?? -1, 0),
      sameList("written wink under the declaration", writtenLexemes(corpus, "wink"), ["wink[4,6]"]),
    ]);
    if (violating !== null) return violating;

    corpus.remove(REGISTRY);
    const third = corpus.index();
    return firstFailure([
      third.registryDigest === first.registryDigest
        ? null
        : `withdrawing the layer left the digest at ${third.registryDigest}, not back at ${first.registryDigest}`,
      sameNumber("registry-withdrawal skipped", third.skipped, 0),
      sameNumber("registry-withdrawal parsed", third.parsed, 2),
      sameNumber("registry-withdrawal failed", third.failed, 1),
      documentRow(corpus, ALPHA)?.status === "ok"
        ? null
        : `${ALPHA} did not recover once the declaration was withdrawn`,
      sameList("written wink after withdrawal", writtenLexemes(corpus, "wink"), [
        "wink5",
        "wink[4,6]",
      ]),
    ]);
  });
}

// ─── §2.3.3 removed files ────────────────────────────────────────────────────

/**
 * Delete one document, re-index: `removed: 1`, and not one row left behind in
 * any of the five tables that document owned rows in.
 *
 * The modifier tables are the ones worth counting. An order-of-deletion bug
 * orphans them silently, and a query that reads the interval index without
 * joining occurrences would then answer with a document that no longer exists.
 */
export function checkRemovedFileCleanup(): string | null {
  return withCorpus("removal", (corpus) => {
    corpus.index();
    const populated = rowCounts(corpus, BETA);
    if ((populated["occurrences"] ?? 0) === 0 || (populated["intervals"] ?? 0) === 0) {
      return `${BETA} owns no occurrence/interval rows to begin with: ${JSON.stringify(populated)}`;
    }

    corpus.remove(BETA);
    const second = corpus.index();
    const counters = firstFailure([
      sameNumber("removal scanned", second.scanned, 2),
      sameNumber("removal removed", second.removed, 1),
      sameNumber("removal parsed", second.parsed, 0),
      sameNumber("removal failed", second.failed, 0),
      sameNumber("removal skipped", second.skipped, 2),
    ]);
    if (counters !== null) return counters;

    const left = rowCounts(corpus, BETA);
    const orphans = Object.entries(left).filter(([, count]) => count !== 0);
    if (orphans.length > 0) {
      return `${BETA} left rows behind: ${orphans
        .map(([table, count]) => `${table}=${count}`)
        .join(", ")}`;
    }

    // …and the surviving documents are untouched: a sweep that dropped the wrong
    // rows would show up here rather than in a count.
    return firstFailure([
      sameList("written wink after removal", writtenLexemes(corpus, "wink"), ["wink5"]),
      documentRow(corpus, ALPHA)?.status === "ok" ? null : `${ALPHA} was disturbed by the removal`,
      documentRow(corpus, BROKEN)?.status === "failed"
        ? null
        : `${BROKEN} was disturbed by the removal`,
      documentRow(corpus, BETA) === null ? null : `${BETA} still has a document row`,
    ]);
  });
}

// ─── §2.5 pin 1 / m1 §1.7: check|strip, byte for byte ────────────────────────

/** The two front doors: the unified `renown` bin and renown-core's own. */
const UNIFIED_CLI = fileURLToPath(
  new URL("../../packages/renown-index/src/cli.ts", import.meta.url),
);
const CORE_CLI = fileURLToPath(new URL("../../packages/renown-core/src/cli.ts", import.meta.url));

/**
 * The runner is the interpreter this suite already runs under: both CLIs are
 * TypeScript behind a `#!/usr/bin/env bun` line, and spawning them through
 * `process.execPath` keeps the cross-check on the same binary that ran the suite
 * rather than on whatever `bun` happens to be first on `PATH`.
 */
const RUNNER = process.execPath;

interface Streams {
  readonly status: number;
  readonly stdout: Buffer;
  readonly stderr: Buffer;
}

function run(cli: string, args: readonly string[]): Streams {
  const result = spawnSync(RUNNER, [cli, ...args], { encoding: "buffer" });
  if (result.error !== undefined) throw new Error(`could not spawn ${cli}: ${result.error.message}`);
  return {
    status: result.status ?? -1,
    stdout: result.stdout ?? Buffer.alloc(0),
    stderr: result.stderr ?? Buffer.alloc(0),
  };
}

/** A byte difference, reported as the first offset and the two neighbourhoods. */
function describeDifference(stream: string, left: Buffer, right: Buffer): string {
  let at = 0;
  while (at < left.length && at < right.length && left[at] === right[at]) at += 1;
  const window = (buffer: Buffer): string =>
    JSON.stringify(buffer.subarray(Math.max(0, at - 20), at + 40).toString("utf8"));
  return `${stream} diverges at byte ${at} (${left.length} vs ${right.length} bytes):\n  unified: ${window(
    left,
  )}\n  core:    ${window(right)}`;
}

const FIXTURE_RN = fileURLToPath(RAG_AS_RULE_RN);
const FIXTURE_MD = fileURLToPath(RAG_AS_RULE_MD);
const FIXTURE_DIGRAPH = fileURLToPath(RENOWN_INDENTED_DIGRAPH);
const FIXTURE_SEQ_OVER = fileURLToPath(RENOWN_SEQ_OVER_INDENTED);

/**
 * §5.2 pins the cross-check over `RAG_AS_RULE_RN` in all four spellings — the
 * two verbs × `--json` and raw. The two published-divergence fixtures ride along
 * because fixture #1 is *accepted*: with only an accepted document, nothing in
 * the vector set exercises the diagnostic rendering or the exit-1 verdict, which
 * is half of what m1 §1.7 pins.
 */
const CLI_VECTORS: readonly (readonly string[])[] = [
  ["check", FIXTURE_RN],
  ["check", FIXTURE_RN, "--json"],
  ["strip", FIXTURE_RN],
  ["strip", FIXTURE_RN, "--json"],
  ["check", FIXTURE_DIGRAPH],
  ["check", FIXTURE_DIGRAPH, "--json"],
  ["check", FIXTURE_SEQ_OVER],
  ["check", FIXTURE_SEQ_OVER, "--json"],
  ["strip", FIXTURE_DIGRAPH, "--json"],
  // The profile override belongs to the same pinned surface (m1 §1.7).
  ["check", FIXTURE_RN, "--profile", "text"],
  ["strip", FIXTURE_RN, "--profile", "markdown", "--json"],
];

export function checkCliByteIdentity(): string | null {
  for (const args of CLI_VECTORS) {
    const label = `renown ${args.join(" ")}`;
    let unified: Streams;
    let core: Streams;
    try {
      unified = run(UNIFIED_CLI, args);
      core = run(CORE_CLI, args);
    } catch (thrown) {
      return `${label}: ${(thrown as Error).message}`;
    }

    if (unified.status !== core.status) {
      return `${label}: exit ${unified.status} through the unified front door, ${core.status} through the renown-core bin`;
    }
    if (!unified.stdout.equals(core.stdout)) {
      return `${label}: ${describeDifference("stdout", unified.stdout, core.stdout)}`;
    }
    if (!unified.stderr.equals(core.stderr)) {
      return `${label}: ${describeDifference("stderr", unified.stderr, core.stderr)}`;
    }
  }

  // The identity is only worth anything if the vectors exercised both verdicts:
  // an accepted document (exit 0, compiled bytes on stdout) and a rejected one
  // (exit 1, diagnostics on stderr).
  let accepted: Streams;
  let rejected: Streams;
  try {
    accepted = run(UNIFIED_CLI, ["strip", FIXTURE_RN]);
    rejected = run(UNIFIED_CLI, ["check", FIXTURE_DIGRAPH]);
  } catch (thrown) {
    return (thrown as Error).message;
  }
  if (accepted.status !== 0 || accepted.stdout.length === 0) {
    return `strip ${FIXTURE_RN} produced no accepted output (exit ${accepted.status}, ${accepted.stdout.length} bytes)`;
  }
  if (rejected.status !== 1 || rejected.stderr.length === 0) {
    return `check ${FIXTURE_DIGRAPH} reported no diagnostic (exit ${rejected.status}, ${rejected.stderr.length} bytes on stderr)`;
  }

  // …and that the stripped bytes really are fixture #1's Markdown twin, so the
  // identity above is an identity of *correct* outputs rather than of two
  // matching mistakes.
  const twin = readFileSync(FIXTURE_MD);
  return accepted.stdout.equals(twin)
    ? null
    : describeDifference("strip output vs rag-as-rule.md", accepted.stdout, twin);
}
