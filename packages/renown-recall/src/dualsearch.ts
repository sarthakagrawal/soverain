/**
 * {<`dualsearch` — the permanent paired lane. It runs grep AND structured recall
 * for one intent, returns BOTH result sets to the agent (nothing is hidden or
 * replaced), and appends exactly one telemetry line. Policy, standing: grep is
 * never demoted; the two lanes ride together so we can observe, over real work,
 * what each finds. Overhead is one incremental index refresh (warm ≈ a
 * millisecond), one grep spawn the agent would have run anyway, and one
 * append. ^decision ^contract>}
 *
 * CLI: `bun run search --task "<task>" [--corpus <dir>] [--paths a,b] \
 *        [--grep <pattern>] [--query <question>] <terms...>`
 * The bare terms serve as both the grep pattern and the recall question unless
 * `--grep` / `--query` override them. `--task` else `SOVERAIN_TASK` else
 * "unattributed" attributes the query to what the agent was doing.
 */
import { resolve } from "node:path";

import { indexCorpus } from "../../renown-index/src/indexer.ts";
import { openIndex } from "../../renown-index/src/schema.ts";

import { recall } from "./recall.ts";
import { runGrep } from "./sprint.ts";
import { appendRetrievalEvent, type RetrievalEvent } from "./telemetry.ts";

export interface DualSearchRequest {
  readonly query: string;
  readonly grepPattern: string;
  readonly corpusRoot: string;
  readonly grepPaths: readonly string[];
  readonly task: string;
  readonly repoRoot: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly now?: () => string;
}

export interface DualSearchResult {
  readonly event: RetrievalEvent;
  /** Whether the telemetry line was durably appended. */
  readonly recorded: boolean;
}

/** Repo-root-relative form of a corpus-relative recall hit path. */
function rootRelative(corpusRoot: string, path: string): string {
  return corpusRoot === "." || corpusRoot === "" ? path : `${corpusRoot}/${path}`;
}

function jaccard(left: ReadonlySet<string>, right: ReadonlySet<string>): number {
  if (left.size === 0 && right.size === 0) return 1;
  let intersection = 0;
  for (const member of left) if (right.has(member)) intersection += 1;
  const union = left.size + right.size - intersection;
  return union === 0 ? 1 : intersection / union;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Run both lanes for one intent, log one telemetry event, return both sets.
 * The structured lane refreshes the corpus index incrementally (cheap when the
 * corpus is unchanged) so live results are never stale.
 */
export function dualSearch(request: DualSearchRequest): DualSearchResult {
  const now = request.now ?? (() => new Date().toISOString().replace(/\.\d{3}Z$/, "Z"));

  // Structured lane: incremental index refresh + one warm lookup.
  const handle = openIndex({ env: request.env });
  let structuredPaths: string[] = [];
  let structuredMs = 0;
  try {
    const corpusDir = resolve(request.repoRoot, request.corpusRoot);
    const indexed = indexCorpus(handle, corpusDir, request.env);
    if (!indexed.ok) {
      throw new Error(`corpus ${request.corpusRoot} did not index: ${JSON.stringify(indexed.errors)}`);
    }
    const started = performance.now();
    const envelope = recall(handle, indexed.report.corpusRoot, request.query);
    structuredMs = round(performance.now() - started);
    structuredPaths = [
      ...new Set(envelope.hits.map((hit) => rootRelative(request.corpusRoot, hit.span.path))),
    ].sort();
  } finally {
    handle.close();
  }

  // Grep lane: the scripted literal scan the agent would have run.
  const grep = runGrep(request.grepPattern, request.grepPaths, request.repoRoot);
  const grepPaths = [...new Set(grep.paths)].sort();

  const grepSet = new Set(grepPaths);
  const structuredSet = new Set(structuredPaths);
  const both = grepPaths.filter((path) => structuredSet.has(path));
  const onlyGrep = grepPaths.filter((path) => !structuredSet.has(path));
  const onlyStructured = structuredPaths.filter((path) => !grepSet.has(path));

  const event: RetrievalEvent = {
    ts: now(),
    task: request.task,
    query: request.query,
    grepPattern: request.grepPattern,
    corpusRoot: request.corpusRoot,
    grep: { count: grepPaths.length, ms: round(grep.latencyMs), paths: grepPaths },
    structured: { count: structuredPaths.length, ms: structuredMs, paths: structuredPaths },
    onlyGrep,
    onlyStructured,
    both,
    overlap: round(jaccard(grepSet, structuredSet)),
  };

  const appended = appendRetrievalEvent(event, request.env);
  return { event, recorded: appended.ok };
}

// ─── Standalone entry (`bun run search`) ─────────────────────────────────────

function parseArgs(argv: readonly string[]): {
  task: string | null;
  corpus: string;
  paths: string[] | null;
  grep: string | null;
  query: string | null;
  terms: string[];
} {
  let task: string | null = null;
  let corpus = ".";
  let paths: string[] | null = null;
  let grep: string | null = null;
  let query: string | null = null;
  const terms: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--task") task = argv[++i] ?? null;
    else if (arg === "--corpus") corpus = argv[++i] ?? ".";
    else if (arg === "--paths") paths = (argv[++i] ?? "").split(",").filter((p) => p.length > 0);
    else if (arg === "--grep") grep = argv[++i] ?? null;
    else if (arg === "--query") query = argv[++i] ?? null;
    else terms.push(arg);
  }
  return { task, corpus, paths, grep, query, terms };
}

export async function runCli(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): Promise<number> {
  const parsed = parseArgs(argv);
  const joined = parsed.terms.join(" ").trim();
  const query = parsed.query ?? joined;
  const grepPattern = parsed.grep ?? joined;
  if (query.length === 0 || grepPattern.length === 0) {
    process.stderr.write(
      "usage: search --task <task> [--corpus <dir>] [--paths a,b] [--grep <pattern>] [--query <q>] <terms...>\n",
    );
    return 2;
  }
  const task = parsed.task ?? env["SOVERAIN_TASK"] ?? "unattributed";
  const result = dualSearch({
    query,
    grepPattern,
    corpusRoot: parsed.corpus,
    grepPaths: parsed.paths ?? [parsed.corpus],
    task,
    repoRoot: process.cwd(),
    env,
  });
  const { event } = result;
  const lines = [
    `task: ${event.task}`,
    `grep (${event.grep.count} files, ${event.grep.ms}ms): ${event.grep.paths.join(", ") || "—"}`,
    `structured (${event.structured.count} files, ${event.structured.ms}ms): ${event.structured.paths.join(", ") || "—"}`,
    `only structured found: ${event.onlyStructured.join(", ") || "—"}`,
    `only grep found: ${event.onlyGrep.join(", ") || "—"}`,
    `overlap: ${event.overlap}${result.recorded ? "" : "  (telemetry write failed)"}`,
  ];
  process.stdout.write(`${lines.join("\n")}\n`);
  return 0;
}

if (import.meta.main) {
  runCli(process.argv.slice(2), process.env).then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      process.stderr.write(`search: ${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
    },
  );
}
