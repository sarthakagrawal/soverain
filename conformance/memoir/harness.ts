/**
 * `@soverain/conformance` — the memoir substrate's shared test harness.
 *
 * {<Contract: plans/PLAN_arc-hue-one-substrate_20260902.rn §P1 (T1.1 the
 * vocabulary, T1.2 the corpus, T1.3 the invariants) under [ADR-0048]. This
 * module is the one place the three memoir suites reach the shipped parser
 * and the shipped indexer from, so a change to either surface breaks in one
 * place rather than three. ^contract ^harness>}
 *
 * {<Imports are relative, never by package specifier: `conformance` is a
 * workspace with no `@soverain/*` dependencies of its own, and every existing
 * conformance module (`conformance/renown-algebra/oracle.ts` is the closest
 * precedent) reaches the packages by path for exactly that reason.
 * ^constraint ^imports>}
 *
 * {<Every indexer call runs against a hermetic `SOVERAIN_HOME` in a temp
 * directory. `loadRegistryEnvironment` reads the USER layer from
 * `resolveDataDir("renown", env)/registry.json` before the corpus layer, and
 * the two are merged conjunctively — a developer's own `~/.renown/registry.json`
 * declaring `at` or `will` would otherwise change what these tests observe, and
 * an empty `modifierKinds` intersection is RX006 rather than RN006.
 * ^constraint ^hermetic ^why>}
 */
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import {
  parseDocument,
  markdownProfile,
  metaTree,
  occurrenceLexeme,
  writtenTags,
  fullTags,
  type DocumentId,
  type RagId,
  type RagName,
  type RenownDiagnostic,
  type RenownGraph,
  type SequenceId,
} from "../../packages/renown-core/src/index.ts";
import { openIndex, indexCorpus } from "../../packages/renown-index/src/index.ts";

export const MEMOIR_DIR = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = join(MEMOIR_DIR, "..", "..");
export const RECORDS_DIR = join(MEMOIR_DIR, "records");
export const ADVERSARIAL_DIR = join(MEMOIR_DIR, "adversarial");
export const GOLDENS_DIR = join(MEMOIR_DIR, "goldens");
export const VOCABULARY_FILE = join(REPO_ROOT, "vocabulary", "memoir.rn");
export const REGISTRY_FILE = join(RECORDS_DIR, "renown-registry.json");
export const ADVERSARIAL_REGISTRY_FILE = join(ADVERSARIAL_DIR, "renown-registry.json");

// ─── Parsing, with a stable document id ──────────────────────────────────────

/**
 * {<A golden that embeds an absolute path is not a golden: sequence ids are
 * spelled `<documentId>#b<start>-<end>`, so the id has to be the corpus-relative
 * path or the bytes move with the checkout. ^rule ^stable-id>}
 */
export function parseRecord(source: string, documentId: string): RenownGraph {
  const outcome = parseDocument(source, { documentId: documentId as DocumentId, profile: markdownProfile });
  if (!outcome.ok) {
    throw new Error(`${documentId} did not parse: ${outcome.diagnostics.map((d) => `${d.code} ${d.message}`).join("; ")}`);
  }
  return outcome.graph;
}

export function parseRecordFile(path: string, documentId: string): RenownGraph {
  return parseRecord(readFileSync(path, "utf8"), documentId);
}

/** Parse diagnostics rather than a graph — used by the adversarial suite. */
export function parseDiagnostics(source: string, documentId = "probe.rn"): readonly RenownDiagnostic[] {
  const outcome = parseDocument(source, { documentId: documentId as DocumentId, profile: markdownProfile });
  return outcome.ok ? outcome.lints : outcome.diagnostics;
}

// ─── Indexing a corpus under a hermetic home ─────────────────────────────────

export interface IndexedCorpus {
  readonly ok: boolean;
  /** Every diagnostic the indexer recorded, flattened across documents. */
  readonly diagnostics: readonly { readonly path: string; readonly diagnostic: RenownDiagnostic }[];
  readonly failedPaths: readonly string[];
}

/**
 * Indexes `root` with `renown index`'s own library entry point under a fresh
 * hermetic home, and returns every diagnostic the indexer recorded per document.
 */
export function indexHermetic(root: string): IndexedCorpus {
  const home = mkdtempSync(join(tmpdir(), "memoir-home-"));
  const env = { ...process.env, SOVERAIN_HOME: home };
  const handle = openIndex({ db: join(home, "index.sqlite"), env });
  try {
    const outcome = indexCorpus(handle, root, env);
    if (!outcome.ok) {
      throw new Error(`indexing ${root} failed at the environment: ${outcome.errors.map((e) => `${e.code} ${e.message}`).join("; ")}`);
    }
    const failures = readFailedDocuments(handle, outcome.report.corpusRoot);
    return {
      ok: failures.length === 0,
      diagnostics: failures.flatMap((document) =>
        document.diagnostics.map((diagnostic) => ({ path: document.path, diagnostic })),
      ),
      failedPaths: failures.map((document) => document.path),
    };
  } finally {
    handle.close();
  }
}

interface FailedDocument {
  readonly path: string;
  readonly diagnostics: readonly RenownDiagnostic[];
}

/**
 * The indexer records a rejected document with its diagnostics in `documents`
 * (indexer.ts's own contract), which is where RN006 lands.
 */
function readFailedDocuments(handle: ReturnType<typeof openIndex>, corpusRoot: string): readonly FailedDocument[] {
  const rows = handle.db
    .prepare(
      "SELECT d.path AS path, d.diagnostics AS diagnostics FROM documents d " +
        "JOIN corpora c ON c.corpus_id = d.corpus_id " +
        "WHERE c.root = ? AND d.status = 'failed' ORDER BY d.path",
    )
    .all(corpusRoot);
  return rows.map((row) => {
    const stored = row["diagnostics"];
    return {
      path: String(row["path"]),
      diagnostics: typeof stored === "string" ? (JSON.parse(stored) as readonly RenownDiagnostic[]) : [],
    };
  });
}

/**
 * Writes `documents` (name → source) plus the memoir registry into a throwaway
 * corpus and indexes it. This is how a one-off probe record is checked against
 * the shipped declarations without adding a file to the committed corpus.
 */
export function indexProbe(documents: Readonly<Record<string, string>>, registryJson?: string): IndexedCorpus {
  const root = mkdtempSync(join(tmpdir(), "memoir-probe-"));
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "renown-registry.json"), registryJson ?? readFileSync(REGISTRY_FILE, "utf8"));
  for (const [name, source] of Object.entries(documents)) writeFileSync(join(root, name), source);
  return indexHermetic(root);
}

export function codesOf(indexed: IndexedCorpus): readonly string[] {
  return indexed.diagnostics.map((entry) => entry.diagnostic.code);
}

// ─── Re-exported parser surface, so the suites import one module ─────────────

export { metaTree, occurrenceLexeme, writtenTags, fullTags };
export type { RagId, RagName, RenownDiagnostic, RenownGraph, SequenceId };
