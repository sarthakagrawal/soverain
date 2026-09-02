/**
 * `@soverain/renown-identity` — `renown query` identity-expansion
 * integration.
 *
 * Contract: specs/contracts/r2-interfaces.rn §2.6. R1 pinned the seam (r1
 * §2.1.6): whenever `--expand-same-as <p>` or `--identity-class <c>` appears
 * on `renown query`, the router (and this package's own `./cli.ts`, for the
 * flagless case too — §0.5 leaves `runQuery` there a thin lazy forward)
 * delegates the **whole invocation** — `runCli(["query", ...argvAfterVerb],
 * env)` — here, flags and all. This module is therefore the one place that
 * answers every `renown query` invocation reaching this package, base and
 * identity-flagged alike:
 *
 *  1. **Base fidelity** (§2.6.1): the invocation minus the identity flags
 *     runs against the exported m2 surface (`parseSelector`,
 *     `queryWritten`/`queryScope`/`inspectOccurrence`/`inspectReverse`) and
 *     renders exactly the m2 §2.5 `--json` object — byte-equal to the native
 *     router for the same flagless invocation. The root/selector/rendering
 *     logic below is therefore a deliberate mirror of
 *     `@soverain/renown-index`'s own `src/cli.ts` `query` path: that logic is
 *     the m2 CLI's, not part of the m2 library surface, so there is nothing
 *     to import — only to reproduce (the same local-duplication pattern
 *     `edits.ts`/`binding.ts` already use for sibling surfaces).
 *  2. **`--expand-same-as <p>`** (§2.6.2): the queried handle plus every
 *     handle reachable by one `same-as` edge with likelihood ≥ `p`, edges
 *     read from *every* card in the corpus in both directions (the judgment
 *     lives on one card; symmetry is a read rule), competing judgments never
 *     pooled (G15) — every clearing judgment is itemized. No transitive
 *     closure. The base query runs once per handle in the set; results merge
 *     under the m2 ordering (path, then startByte).
 *  3. **`--identity-class <def-vN>`** (§2.6.3): valid only with
 *     `--written`/`--scope` and an exact single-handle selector; matches are
 *     filtered to occurrences whose §2.3 binding lands in the named class —
 *     unbound occurrences are excluded and counted, never silently dropped.
 *
 * The two identity flags are mutually exclusive (RI008, exit 2).
 */
import { readFileSync, realpathSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  canonicalDecimal,
  compareDecimal,
  parseRagLexeme,
  type CanonicalDecimal,
  type DocumentId,
  type Modifier,
  type RagName,
} from "@soverain/renown-core";
import {
  RenownIndexError,
  inspectOccurrence,
  inspectReverse,
  loadRegistryEnvironment,
  openIndex,
  parseSelector,
  queryScope,
  queryWritten,
  type Coverage,
  type IndexHandle,
  type OccurrenceHit,
  type OpenIndexOptions,
  type QueryOptions,
  type RagTreeOut,
  type RegistryEnvironment,
  type RxIssue,
  type ScopeContribution,
  type ScopeMatch,
  type Selector,
  type SelectorMode,
  type SpanOut,
  type WrittenMatch,
} from "@soverain/renown-index";
import { readCard, readLockFile, type CardOutcome, type EntityCard } from "./cards.js";
import { createBindingResolver, systemLineage, type HandleOccurrence, type LockFile as BindingLockFile } from "./binding.js";

const EXIT_OK = 0;
const EXIT_USAGE = 2;

// ─── Reporting (mirrors the m2 CLI's own private helpers) ───────────────────

function emitJsonLine(payload: unknown): void {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

function fail(message: string): number {
  process.stderr.write(`renown query: ${message}\n`);
  return EXIT_USAGE;
}

function reportIssues(errors: readonly RxIssue[], json: boolean): number {
  if (json) emitJsonLine({ ok: false, errors });
  else for (const item of errors) process.stderr.write(`renown query: ${item.code} ${item.path}: ${item.message}\n`);
  return EXIT_USAGE;
}

function reportThrown(error: unknown): number {
  const code = error instanceof RenownIndexError ? `${error.code}: ` : "";
  const message = error instanceof Error ? error.message : "could not open the index";
  process.stderr.write(`renown query: ${code}${message}\n`);
  return EXIT_USAGE;
}

function issue(code: RxIssue["code"], path: string, message: string): RxIssue {
  return { code, path, message };
}

// ─── Root resolution (m2 §2.5's walk-up rule, mirrored) ─────────────────────

function indexOptions(db: string | undefined): OpenIndexOptions {
  return db === undefined ? { env: process.env } : { db, env: process.env };
}

function parentOf(directory: string): string {
  const cut = directory.lastIndexOf("/");
  if (cut < 0) return directory;
  if (cut === 0) return "/";
  return directory.slice(0, cut);
}

function isIndexed(handle: IndexHandle, root: string): boolean {
  return handle.db.prepare("SELECT corpus_id FROM corpora WHERE root = ?").get(root) !== undefined;
}

type RootOutcome = { readonly ok: true; readonly root: string } | { readonly ok: false; readonly errors: readonly RxIssue[] };

function resolveRoot(handle: IndexHandle, requested: string | undefined): RootOutcome {
  const start = requested ?? process.cwd();
  let current: string;
  try {
    current = realpathSync(start);
  } catch (thrown) {
    return { ok: false, errors: [issue("RX003", start, `corpus root is not resolvable: ${(thrown as Error).message}`)] };
  }
  if (requested !== undefined) return { ok: true, root: current };
  for (;;) {
    if (isIndexed(handle, current)) return { ok: true, root: current };
    const parent = parentOf(current);
    if (parent === current) break;
    current = parent;
  }
  return { ok: false, errors: [issue("RX003", current, `no indexed corpus at or above '${start}'`)] };
}

/** The corpus line of the query envelope (m2 §2.5): how much was answerable. */
interface CorpusCounts {
  readonly documents: number;
  readonly failed: number;
}

function corpusCounts(handle: IndexHandle, corpusRoot: string): CorpusCounts {
  const row = handle.db
    .prepare(
      "SELECT COUNT(*) AS documents, " +
        "COUNT(CASE WHEN d.status = 'failed' THEN 1 END) AS failed " +
        "FROM documents d JOIN corpora c ON c.corpus_id = d.corpus_id WHERE c.root = ?",
    )
    .get(corpusRoot);
  if (row === undefined) return { documents: 0, failed: 0 };
  return { documents: Number(row["documents"]), failed: Number(row["failed"]) };
}

// ─── The selector (m2 §2.5, §2.4, mirrored) ──────────────────────────────────

const NAME_PLACEHOLDER = "x";

function denotationOf(text: string): Modifier | null {
  if (text.length === 0) return null;
  const parsed = parseRagLexeme(`${NAME_PLACEHOLDER}${text}`);
  return parsed === null ? null : parsed.modifier;
}

type SelectorBuild =
  | { readonly ok: true; readonly selector: Selector; readonly name: string | null }
  | { readonly ok: false; readonly errors: readonly RxIssue[] };

function buildSelector(lexeme: string, mode: SelectorMode, dimension: string | null): SelectorBuild {
  const body = lexeme.startsWith("^") ? lexeme.slice(1) : lexeme;

  if (body.startsWith("*")) {
    if (dimension === null) {
      return { ok: false, errors: [issue("RX004", lexeme, "`*` stands in for a name only with --dimension")] };
    }
    const denotation = denotationOf(body.slice(1));
    if (denotation === null) {
      return { ok: false, errors: [issue("RX004", lexeme, "a dimension selector needs a denotation, e.g. `*[0,0.2]`")] };
    }
    return { ok: true, selector: { kind: "dimension", dimension, denotation }, name: null };
  }

  const parsed = parseSelector(lexeme, { mode });
  if (!parsed.ok) return { ok: false, errors: parsed.errors };
  const selector = parsed.selector;
  if (dimension === null) return { ok: true, selector, name: null };

  if (selector.kind !== "name" || selector.modifier === null) {
    return { ok: false, errors: [issue("RX004", lexeme, "a dimension selector needs a denotation, e.g. `*[0,0.2]`")] };
  }
  return { ok: true, selector: { kind: "dimension", dimension, denotation: selector.modifier }, name: selector.name as string };
}

function restrictWritten(matches: readonly WrittenMatch[], name: string): readonly WrittenMatch[] {
  const kept: WrittenMatch[] = [];
  for (const match of matches) {
    const occurrences = match.occurrences.filter((hit) => hit.name === name);
    if (occurrences.length > 0) kept.push({ ...match, occurrences });
  }
  return kept;
}

function restrictScope(matches: readonly ScopeMatch[], name: string): readonly ScopeMatch[] {
  const kept: ScopeMatch[] = [];
  for (const match of matches) {
    const contributions = match.contributions.filter((made) => made.occurrence.name === name);
    if (contributions.length > 0) kept.push({ ...match, contributions });
  }
  return kept;
}

function restrictContributions(matches: readonly ScopeContribution[], name: string): readonly ScopeContribution[] {
  return matches.filter((made) => made.occurrence.name === name);
}

// ─── Human-readable rendering (unpinned, §2.5) ───────────────────────────────

function where(span: SpanOut): string {
  return `${span.path}:${span.startLine}`;
}

function writtenLines(matches: readonly WrittenMatch[]): readonly string[] {
  const lines: string[] = [];
  for (const match of matches) {
    lines.push(`${where(match.span)}  ${match.sequenceId}`);
    for (const hit of match.occurrences) lines.push(`    ^${hit.lexeme}  ${hit.ragId}`);
  }
  return lines;
}

function scopeLines(matches: readonly ScopeMatch[]): readonly string[] {
  const lines: string[] = [];
  for (const match of matches) {
    lines.push(`${where(match.span)}  ${match.sequenceId}`);
    for (const made of match.contributions) lines.push(`    ^${made.occurrence.lexeme}  on ${made.source}`);
  }
  return lines;
}

function contributionLines(matches: readonly ScopeContribution[]): readonly string[] {
  return matches.map((made) => `${where(made.occurrence.span)}  ^${made.occurrence.lexeme}  on ${made.source}`);
}

function treeLines(matches: readonly RagTreeOut[], depth = 0): readonly string[] {
  const lines: string[] = [];
  for (const node of matches) {
    const indent = "  ".repeat(depth);
    lines.push(`${indent}${where(node.occurrence.span)}  ^${node.occurrence.lexeme}`);
    lines.push(...treeLines(node.children, depth + 1));
  }
  return lines;
}

// ─── Answering one query (m2 §2.5, mirrored) ─────────────────────────────────

type QueryKind = "written" | "scope" | "inspect";

interface Answer {
  readonly kind: QueryKind;
  readonly matches: readonly unknown[];
  readonly coverage: Coverage | null;
  readonly lines: readonly string[];
}

type AnswerOutcome = { readonly ok: true; readonly answer: Answer } | { readonly ok: false; readonly errors: readonly RxIssue[] };

interface QueryRequest {
  readonly kind: QueryKind;
  readonly value: string;
  readonly reverse: boolean;
  readonly mode: SelectorMode;
  readonly dimension: string | null;
  readonly under: string | null;
}

function answerQuery(handle: IndexHandle, root: string, request: QueryRequest): AnswerOutcome {
  const options: QueryOptions | undefined = request.under === null ? undefined : { under: request.under };

  if (request.kind === "inspect" && !request.reverse) {
    const outcome = inspectOccurrence(handle, root, request.value);
    if (!outcome.ok) return { ok: false, errors: outcome.errors };
    return { ok: true, answer: { kind: "inspect", matches: outcome.matches, coverage: outcome.coverage, lines: treeLines(outcome.matches) } };
  }

  const built = buildSelector(request.value, request.mode, request.dimension);
  if (!built.ok) return { ok: false, errors: built.errors };
  const { selector, name } = built;

  if (request.kind === "written") {
    const outcome = queryWritten(handle, root, selector, options);
    if (!outcome.ok) return { ok: false, errors: outcome.errors };
    const matches = name === null ? outcome.matches : restrictWritten(outcome.matches, name);
    return { ok: true, answer: { kind: "written", matches, coverage: outcome.coverage, lines: writtenLines(matches) } };
  }

  if (request.kind === "scope") {
    const outcome = queryScope(handle, root, selector, options);
    if (!outcome.ok) return { ok: false, errors: outcome.errors };
    const matches = name === null ? outcome.matches : restrictScope(outcome.matches, name);
    return { ok: true, answer: { kind: "scope", matches, coverage: outcome.coverage, lines: scopeLines(matches) } };
  }

  const outcome = inspectReverse(handle, root, selector, options);
  if (!outcome.ok) return { ok: false, errors: outcome.errors };
  const matches = name === null ? outcome.matches : restrictContributions(outcome.matches, name);
  return { ok: true, answer: { kind: "inspect", matches, coverage: outcome.coverage, lines: contributionLines(matches) } };
}

// ─── Flag parsing (r1 §2.1.6: the whole invocation lands here, flags and all) ─

interface Values {
  readonly root?: string | undefined;
  readonly db?: string | undefined;
  readonly json?: boolean | undefined;
  readonly written?: string | undefined;
  readonly scope?: string | undefined;
  readonly inspect?: string | undefined;
  readonly reverse?: boolean | undefined;
  readonly under?: string | undefined;
  readonly exact?: boolean | undefined;
  readonly overlap?: boolean | undefined;
  readonly field?: boolean | undefined;
  readonly dimension?: string | undefined;
  readonly "expand-same-as"?: string | undefined;
  readonly "identity-class"?: string | undefined;
}

interface Requested {
  readonly kind: QueryKind;
  readonly value: string;
}

type RequestBuild =
  | { readonly ok: true; readonly requested: Requested; readonly mode: SelectorMode; readonly dimension: string | null; readonly under: string | null }
  | { readonly ok: false; readonly code: number };

/** The base-request shape (§2.5), independent of the two identity flags. */
function buildRequest(values: Values): RequestBuild {
  const overlap = values.overlap === true || values.field === true;
  if (values.exact === true && overlap) return { ok: false, code: fail("--exact and --overlap are mutually exclusive") };
  const mode: SelectorMode = overlap ? "overlap" : "exact";

  const dimension = values.dimension ?? null;
  if (dimension !== null && values.exact === true) {
    return { ok: false, code: fail("--dimension selects by declared dimension; --exact does not apply") };
  }

  const sugar = values.scope !== undefined && !values.scope.startsWith("^") && values.scope.endsWith("/");
  let under = values.under ?? null;
  if (sugar) {
    if (values.written === undefined && values.inspect === undefined) {
      return { ok: false, code: fail("--scope <path>/ is a path filter and needs --written or --inspect") };
    }
    if (under !== null) return { ok: false, code: fail("--scope <path>/ is already --under; pass one of them") };
    under = values.scope ?? null;
  }

  const kinds: Requested[] = [];
  if (values.written !== undefined) kinds.push({ kind: "written", value: values.written });
  if (!sugar && values.scope !== undefined) kinds.push({ kind: "scope", value: values.scope });
  if (values.inspect !== undefined) kinds.push({ kind: "inspect", value: values.inspect });

  const requested = kinds[0];
  if (requested === undefined) return { ok: false, code: fail("query needs one of --written, --scope, or --inspect") };
  if (kinds.length > 1) return { ok: false, code: fail("query takes exactly one of --written, --scope, or --inspect") };
  if (values.reverse === true && requested.kind !== "inspect") return { ok: false, code: fail("--reverse applies to --inspect") };

  return { ok: true, requested, mode, dimension, under };
}

// ─── §2.6.2 `--expand-same-as <p>` ────────────────────────────────────────────

interface Expansion {
  readonly from: string;
  readonly to: string;
  readonly likelihood: string;
  readonly judge: string | null;
  readonly basis: string | null;
  readonly card: string;
}

function declaredCardPath(environment: RegistryEnvironment, handle: string): string | null {
  return environment.entities.get(handle as RagName)?.card ?? environment.propositions.get(handle as RagName)?.card ?? null;
}

function declaredHandles(environment: RegistryEnvironment): readonly string[] {
  return [...new Set<string>([...environment.entities.keys(), ...environment.propositions.keys()])];
}

/** Every declared card that reads successfully, keyed by its own handle. */
function readAllCards(root: string, environment: RegistryEnvironment): ReadonlyMap<string, EntityCard> {
  const cards = new Map<string, EntityCard>();
  for (const handle of declaredHandles(environment)) {
    const cardPath = declaredCardPath(environment, handle);
    if (cardPath === null) continue;
    let source: string;
    try {
      source = readFileSync(`${root}/${cardPath}`, "utf8");
    } catch {
      continue;
    }
    const outcome: CardOutcome = readCard(source, cardPath, handle as RagName, environment);
    if (outcome.ok) cards.set(handle, outcome.card);
  }
  return cards;
}

/**
 * §2.6.2's symmetric read: every `same-as` judgment on any card, touching
 * `queried` from either side, at the physical judgment's own likelihood — no
 * pooling across competing judgments for the same pair (G15).
 */
function sameAsEdgesTouching(queried: string, cards: ReadonlyMap<string, EntityCard>): readonly Expansion[] {
  // §2.6.4's pinned envelope: `basis` is reserved (always `null`) here — the
  // card's `basis(...)` provenance child feeds judge prompts, not the query
  // envelope; only `judge` is surfaced for a same-as expansion.
  const edges: Expansion[] = [];
  for (const [ownHandle, card] of cards) {
    for (const judgment of card.sameAs) {
      if (ownHandle === queried) {
        edges.push({ from: queried, to: judgment.target, likelihood: judgment.likelihood, judge: judgment.judge, basis: null, card: card.path });
      } else if (judgment.target === queried) {
        edges.push({ from: queried, to: ownHandle, likelihood: judgment.likelihood, judge: judgment.judge, basis: null, card: card.path });
      }
    }
  }
  return edges;
}

function clears(likelihood: string, p: CanonicalDecimal): boolean {
  const value = canonicalDecimal(likelihood);
  return value !== null && compareDecimal(value, p) >= 0;
}

function byPosition(a: { readonly path: string; readonly startByte: number }, b: { readonly path: string; readonly startByte: number }): number {
  if (a.path < b.path) return -1;
  if (a.path > b.path) return 1;
  return a.startByte - b.startByte;
}

function mergeByPosition<T extends { readonly span: { readonly path: string; readonly startByte: number } }>(
  batches: readonly (readonly T[])[],
): readonly T[] {
  const merged = batches.flat();
  return [...merged].sort((a, b) => byPosition(a.span, b.span));
}

/**
 * `git rev-parse`'s repository discovery honours `GIT_DIR`/`GIT_INDEX_FILE`
 * over `cwd`, and a process invoked underneath a git hook (this package's own
 * pre-commit hook among them) has those exported into its environment,
 * pointing at the *development* repo. Passed through unfiltered, `--root
 * <scratch-corpus>` would silently resolve git history from the wrong
 * repository instead of reporting "not a repo" for an ungitted corpus.
 * `GIT_EXEC_PATH` is the one `GIT_*` variable that names a helper-program
 * location rather than a repository, so it survives the filter (mirrors this
 * repo's `test-preload.ts` hermetic-spawn convention for the same hazard).
 */
function sanitizeGitEnv(env: Readonly<Record<string, string | undefined>>): Readonly<Record<string, string | undefined>> {
  const sanitized: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(env)) {
    if (key.startsWith("GIT_") && key !== "GIT_EXEC_PATH") continue;
    sanitized[key] = value;
  }
  return sanitized;
}

/** `git.repoRoot(root) !== null` is the corpus's binding basis for the whole invocation (§2.3). */
function bindingBasisFor(root: string, env: Readonly<Record<string, string | undefined>>): "git" | "pins-only" {
  const lineage = systemLineage(sanitizeGitEnv(env));
  return lineage.shelf(root) === null ? "pins-only" : "git";
}

async function runExpandSameAs(
  handle: IndexHandle,
  root: string,
  environment: RegistryEnvironment,
  request: Requested,
  mode: SelectorMode,
  dimension: string | null,
  under: string | null,
  rawP: string,
  json: boolean,
  env: Readonly<Record<string, string | undefined>>,
): Promise<number> {
  const p = canonicalDecimal(rawP);
  if (p === null) return fail(`--expand-same-as needs a canonical decimal in [0,1] (got '${rawP}')`);
  if (compareDecimal(p, "0" as CanonicalDecimal) < 0 || compareDecimal(p, "1" as CanonicalDecimal) > 0) {
    return fail(`--expand-same-as needs a value in [0,1] (got '${rawP}')`);
  }
  if (request.kind === "inspect") return fail("--expand-same-as needs --written or --scope (a handle query)");

  const built = buildSelector(request.value, mode, dimension);
  if (!built.ok) return reportIssues(built.errors, json);
  const selector = built.selector;
  if (selector.kind !== "name" || selector.mode !== "exact") {
    return fail("--expand-same-as needs an exact name selector on a declared handle");
  }
  const queried = selector.name as string;
  if (!environment.entities.has(queried as RagName) && !environment.propositions.has(queried as RagName)) {
    return fail(`--expand-same-as: '${queried}' is not a declared handle`);
  }

  const cards = readAllCards(root, environment);
  const allEdges = sameAsEdgesTouching(queried, cards);
  const expansions = allEdges.filter((edge) => clears(edge.likelihood, p)).sort((a, b) => (a.to < b.to ? -1 : a.to > b.to ? 1 : 0));

  const set = [queried, ...new Set(expansions.map((edge) => edge.to))];
  const batches: (readonly WrittenMatch[] | readonly ScopeMatch[])[] = [];
  for (const target of set) {
    const targetSelector: Selector =
      selector.kind === "name" ? { ...selector, name: target as RagName } : selector;
    const outcome =
      request.kind === "written"
        ? queryWritten(handle, root, targetSelector, under === null ? undefined : { under })
        : queryScope(handle, root, targetSelector, under === null ? undefined : { under });
    if (!outcome.ok) return reportIssues(outcome.errors, json);
    batches.push(outcome.matches as never);
  }
  const matches = mergeByPosition(batches as never);

  const base = { ok: true, kind: request.kind, matches, coverage: null as Coverage | null, corpus: corpusCounts(handle, root) };
  const bindingBasis = bindingBasisFor(root, env);
  const envelope = {
    ok: true,
    schema: "renown-identity-query/1",
    base,
    identity: { bindingBasis, expansions, classFilter: null as { readonly handle: string; readonly class: string; readonly excludedUnbound: number } | null },
  };
  if (json) emitJsonLine(envelope);
  else {
    process.stdout.write(`${base.matches.length} match(es) over ${base.corpus.documents} document(s), ${base.corpus.failed} failed\n`);
    for (const expansion of expansions) {
      process.stdout.write(`expanded via same-as[${expansion.likelihood}]: ${expansion.from} -> ${expansion.to} (${expansion.card})\n`);
    }
  }
  return EXIT_OK;
}

// ─── §2.6.3 `--identity-class <def-vN>` ───────────────────────────────────────

const EXPLICIT_PIN = /^def-v[1-9][0-9]*$/;

function findPin(handle: IndexHandle, root: string, ragId: string): string | null {
  const result = inspectOccurrence(handle, root, ragId);
  if (!result.ok) return null;
  const node = result.matches[0];
  if (node === undefined) return null;
  for (const child of node.children) {
    if (EXPLICIT_PIN.test(child.occurrence.lexeme)) return child.occurrence.lexeme;
  }
  return null;
}

function handleOccurrenceFor(handle: IndexHandle, root: string, queried: string, hit: OccurrenceHit): HandleOccurrence {
  return {
    handle: queried as RagName,
    ragId: hit.ragId,
    document: hit.span.path,
    span: {
      documentId: hit.span.path as DocumentId,
      startByte: hit.span.startByte,
      endByte: hit.span.endByte,
      startLine: hit.span.startLine,
      endLine: hit.span.endLine,
    },
    pin: findPin(handle, root, hit.ragId),
  };
}

async function runIdentityClass(
  handle: IndexHandle,
  root: string,
  environment: RegistryEnvironment,
  request: Requested,
  mode: SelectorMode,
  dimension: string | null,
  under: string | null,
  className: string,
  json: boolean,
  env: Readonly<Record<string, string | undefined>>,
): Promise<number> {
  if (request.kind !== "written" && request.kind !== "scope") {
    return fail("--identity-class needs --written or --scope (a handle query)");
  }

  const built = buildSelector(request.value, mode, dimension);
  if (!built.ok) return reportIssues(built.errors, json);
  const selector = built.selector;
  if (selector.kind !== "name" || selector.mode !== "exact") {
    return fail("--identity-class needs an exact single-handle selector");
  }
  const queried = selector.name as string;
  if (!environment.entities.has(queried as RagName) && !environment.propositions.has(queried as RagName)) {
    return fail(`--identity-class: '${queried}' is not a declared handle`);
  }

  const cardPath = declaredCardPath(environment, queried);
  if (cardPath === null) return fail(`--identity-class: '${queried}' has no card`);
  let source: string;
  try {
    source = readFileSync(`${root}/${cardPath}`, "utf8");
  } catch (thrown) {
    return fail(`--identity-class: card unreadable: ${(thrown as Error).message}`);
  }
  const cardOutcome = readCard(source, cardPath, queried as RagName, environment);
  if (!cardOutcome.ok) return fail(`--identity-class: '${queried}'s card is invalid`);
  const card = cardOutcome.card;
  if (!card.classes.some((klass) => klass.label === className)) {
    return fail(`--identity-class: '${className}' is not a class on '${queried}'s card`);
  }

  const options: QueryOptions | undefined = under === null ? undefined : { under };
  const outcome = request.kind === "written" ? queryWritten(handle, root, selector, options) : queryScope(handle, root, selector, options);
  if (!outcome.ok) return reportIssues(outcome.errors, json);

  const lineage = systemLineage(sanitizeGitEnv(env));
  // `cards.ts`'s `LockFile` and `binding.ts`'s local mirror (§2.3's module
  // docstring) are structurally identical except `card`'s nullability, a
  // field `createBindingResolver` never reads (only `activeVersion` is
  // consulted) — the cast is safe.
  const lockOutcome = readLockFile(root);
  const lock: BindingLockFile | null = lockOutcome !== null && lockOutcome.ok ? (lockOutcome.lock as unknown as BindingLockFile) : null;
  const resolver = createBindingResolver({ corpusRoot: root, lineage, card, lock });

  let excludedUnbound = 0;
  const keep = (hit: OccurrenceHit): boolean => {
    const outcome = resolver.resolve(handleOccurrenceFor(handle, root, queried, hit));
    if (!outcome.bound) {
      excludedUnbound += 1;
      return false;
    }
    return outcome.class === className;
  };

  let matches: readonly WrittenMatch[] | readonly ScopeMatch[];
  if (request.kind === "written") {
    const kept: WrittenMatch[] = [];
    for (const match of outcome.matches as readonly WrittenMatch[]) {
      const occurrences = match.occurrences.filter(keep);
      if (occurrences.length > 0) kept.push({ ...match, occurrences });
    }
    matches = kept;
  } else {
    const kept: ScopeMatch[] = [];
    for (const match of outcome.matches as readonly ScopeMatch[]) {
      const contributions = match.contributions.filter((made) => keep(made.occurrence));
      if (contributions.length > 0) kept.push({ ...match, contributions });
    }
    matches = kept;
  }

  const base = { ok: true, kind: request.kind, matches, coverage: outcome.coverage, corpus: corpusCounts(handle, root) };
  const bindingBasis = bindingBasisFor(root, env);
  const envelope = {
    ok: true,
    schema: "renown-identity-query/1",
    base,
    identity: { bindingBasis, expansions: [] as readonly Expansion[], classFilter: { handle: queried, class: className, excludedUnbound } },
  };
  if (json) emitJsonLine(envelope);
  else {
    process.stdout.write(`${base.matches.length} match(es) in class ${className}, ${excludedUnbound} unbound occurrence(s) excluded\n`);
  }
  return EXIT_OK;
}

// ─── The verb entry point (r1 §2.1.2 seam) ───────────────────────────────────

async function runQueryVerb(rest: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number> {
  let values: Values;
  let positionals: readonly string[];
  try {
    const parsed = parseArgs({
      args: [...rest],
      options: {
        root: { type: "string" },
        db: { type: "string" },
        json: { type: "boolean" },
        written: { type: "string" },
        scope: { type: "string" },
        inspect: { type: "string" },
        reverse: { type: "boolean" },
        under: { type: "string" },
        exact: { type: "boolean" },
        overlap: { type: "boolean" },
        field: { type: "boolean" },
        dimension: { type: "string" },
        "expand-same-as": { type: "string" },
        "identity-class": { type: "string" },
      },
      allowPositionals: true,
      strict: true,
    });
    values = parsed.values;
    positionals = parsed.positionals;
  } catch (error) {
    return fail(error instanceof Error ? error.message : "could not parse arguments");
  }
  if (positionals.length > 0) return fail(`unexpected operand '${positionals[0]}'`);

  const expandSameAs = values["expand-same-as"];
  const identityClass = values["identity-class"];
  if (expandSameAs !== undefined && identityClass !== undefined) {
    return fail("--expand-same-as and --identity-class are mutually exclusive");
  }

  const built = buildRequest(values);
  if (!built.ok) return built.code;
  const { requested, mode, dimension, under } = built;
  const json = values.json === true;

  let handle: IndexHandle;
  try {
    handle = openIndex(indexOptions(values.db));
  } catch (error) {
    return reportThrown(error);
  }

  try {
    const root = resolveRoot(handle, values.root);
    if (!root.ok) return reportIssues(root.errors, json);

    if (expandSameAs === undefined && identityClass === undefined) {
      const answered = answerQuery(handle, root.root, {
        kind: requested.kind,
        value: requested.value,
        reverse: values.reverse === true,
        mode,
        dimension,
        under,
      });
      if (!answered.ok) return reportIssues(answered.errors, json);
      const answer = answered.answer;
      const corpus = corpusCounts(handle, root.root);

      if (json) {
        emitJsonLine({ ok: true, kind: answer.kind, matches: answer.matches, coverage: answer.coverage, corpus });
      } else {
        for (const line of answer.lines) process.stdout.write(`${line}\n`);
        if (answer.coverage !== null) {
          process.stdout.write(
            `declared: ${answer.coverage.declaredNames.join(", ")}\n` + `undeclared seen: ${answer.coverage.undeclaredNamesSeen.join(", ")}\n`,
          );
        }
        process.stdout.write(`${answer.matches.length} match(es) over ${corpus.documents} document(s), ${corpus.failed} failed\n`);
      }
      return EXIT_OK;
    }

    const environmentOutcome = loadRegistryEnvironment(root.root, env);
    if (!environmentOutcome.ok) return reportIssues(environmentOutcome.errors, json);
    const environment = environmentOutcome.environment;

    if (expandSameAs !== undefined) {
      return runExpandSameAs(handle, root.root, environment, requested, mode, dimension, under, expandSameAs, json, env);
    }
    return runIdentityClass(handle, root.root, environment, requested, mode, dimension, under, identityClass as string, json, env);
  } finally {
    handle.close();
  }
}

/** `runCli(argv, env)` — the r1 §2.1.2 seam; `argv = ["query", ...rest]`. */
export async function runCli(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number> {
  const [verb, ...rest] = argv;
  if (verb !== "query") {
    process.stderr.write(`renown: expand.ts only answers 'query' (got '${String(verb)}')\n`);
    return EXIT_USAGE;
  }
  return runQueryVerb(rest, env);
}
