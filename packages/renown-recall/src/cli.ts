/**
 * `@soverain/renown-recall` — the §2.1.2 future-package seam for the frozen
 * router: `runCli([verb, ...rest], env)`.
 *
 * Contract: specs/contracts/recall-interfaces.rn §7; the committed red suite
 * pins the seam [ADR-0031].
 *
 * {<The CLI owns indexing: the corpus is indexed incrementally through the
 * existing `indexCorpus` (per-corpus and digest-driven) before every recall,
 * so a fresh SOVERAIN_HOME answers exactly like a warm one. ^decision
 * ^seam>}
 *
 * {<§0 purity: configuration is read ONLY from the `env` argument, never
 * `process.env` — the argument is the whole ambient world this module is
 * handed. ^constraint ^purity>}
 *
 * {<Three verdicts that never collide: exit 0 with hits; exit 1 on an
 * answered recall with zero hits (the gap report is the value, the envelope
 * still prints); exit 2 on usage or environment failure — usage puts nothing
 * on stdout, environment may print the house RX-class `{"ok":false,…}` line
 * under --json but never a success envelope. ^decision ^exit-codes>}
 */
import { parseArgs } from "node:util";

import { indexCorpus } from "../../renown-index/src/indexer.ts";
import { openIndex, type IndexHandle, type OpenIndexOptions } from "../../renown-index/src/schema.ts";
import { recall, type RecallEnvelope, type RecallHit } from "./recall.ts";

const EXIT_HITS = 0;
const EXIT_NO_HITS = 1;
const EXIT_USAGE = 2;

const USAGE = "usage: renown recall --corpus <root> [--db <path>] [--json] <question words...>";

function usageError(message: string): number {
  process.stderr.write(`renown recall: ${message}\n${USAGE}\n`);
  return EXIT_USAGE;
}

function environmentError(errors: readonly unknown[], json: boolean): number {
  if (json) process.stdout.write(`${JSON.stringify({ ok: false, errors })}\n`);
  else {
    for (const error of errors) {
      const line =
        typeof error === "object" && error !== null && "message" in error
          ? String((error as { message: unknown }).message)
          : String(error);
      process.stderr.write(`renown recall: ${line}\n`);
    }
  }
  return EXIT_USAGE;
}

function humanLines(envelope: RecallEnvelope): readonly string[] {
  const lines: string[] = [];
  for (const hit of envelope.hits as readonly RecallHit[]) {
    lines.push(
      `${hit.span.path}:${hit.span.startLine}  ${hit.sequenceId}  score ${hit.score.numerator}/${hit.score.denominator}`,
    );
    for (const why of hit.why) {
      lines.push(`    ^${why.rag}  ${why.via}  (${why.resolution} from "${why.term}")`);
    }
  }
  for (const gap of envelope.gaps) {
    lines.push(`gap: "${gap.term}" resolves to no rag; candidate ^${gap.lexeme} over ${gap.spans.length} span(s)`);
  }
  lines.push(
    `${envelope.hits.length} hit(s) over ${envelope.corpus.documents} document(s), ${envelope.corpus.failed} failed`,
  );
  return lines;
}

export async function runCli(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): Promise<number> {
  // The verb rides the argv (router seam); this single-verb package ignores it.
  const rest = argv.slice(1);

  let corpus: string | undefined;
  let db: string | undefined;
  let json = false;
  let positionals: readonly string[];
  try {
    const parsed = parseArgs({
      args: [...rest],
      options: {
        corpus: { type: "string" },
        db: { type: "string" },
        json: { type: "boolean" },
      },
      allowPositionals: true,
      strict: true,
    });
    corpus = parsed.values.corpus;
    db = parsed.values.db;
    json = parsed.values.json === true;
    positionals = parsed.positionals;
  } catch (error) {
    return usageError(error instanceof Error ? error.message : "could not parse arguments");
  }

  if (corpus === undefined) return usageError("--corpus <root> is required");
  if (positionals.length === 0) return usageError("a question is required");
  const question = positionals.join(" ");

  const options: OpenIndexOptions = db === undefined ? { env } : { db, env };
  let handle: IndexHandle;
  try {
    handle = openIndex(options);
  } catch (error) {
    return environmentError([error instanceof Error ? error.message : String(error)], json);
  }

  try {
    const indexed = indexCorpus(handle, corpus, env);
    if (!indexed.ok) return environmentError(indexed.errors, json);

    let envelope: RecallEnvelope;
    try {
      envelope = recall(handle, indexed.report.corpusRoot, question);
    } catch (error) {
      return environmentError([error instanceof Error ? error.message : String(error)], json);
    }

    if (json) process.stdout.write(`${JSON.stringify(envelope)}\n`);
    else for (const line of humanLines(envelope)) process.stdout.write(`${line}\n`);
    return envelope.hits.length > 0 ? EXIT_HITS : EXIT_NO_HITS;
  } finally {
    handle.close();
  }
}
