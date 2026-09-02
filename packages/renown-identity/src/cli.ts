/**
 * `@soverain/renown-identity` — `renown entities` + `renown judge` (+ the
 * `query` identity-expansion delegation).
 *
 * Contract: specs/contracts/r2-interfaces.rn §2.5 (verbs, shared flags, the
 * verb split — `scaffold`/`refresh` work from files + registry alone,
 * `list`/`report`/`audit` need the index, RX003 → exit 2 otherwise — and the
 * FROZEN `renown-entities-report/1`/`renown-entities-audit/1` envelopes),
 * §2.7 (`renown-receipt/1`, read-only here), §2.8 (the drift vocabulary
 * `entities scaffold` merges into the corpus registry), §5. `runCli(argv,
 * env)` is the r1 §2.1.2 seam (`argv = [verb, ...rest]`); the router
 * (`@soverain/renown-index`) reaches this file lazily, and this file reaches
 * `./expand.ts` the same way for `query` so that task's later landing needs
 * no edit here.
 *
 * `.renown/lock.json` (`computeLock`/`encodeLock`/`readLockFile`/
 * `writeLockFile`, r2 §2.1) has not landed in `cards.ts` yet (its own second
 * subtask) — this module carries a local, contract-mirrored implementation
 * of the same pinned shape and canonical-encoding rules, exactly as
 * `edits.ts` and `binding.ts` already do for `LockFile`/`GitHistory`. Once
 * the real exports land, callers of this file need no changes; only the
 * duplication here would shrink.
 *
 * Subtask 1 of 2: `entities list|scaffold|refresh|report`. `entities audit`
 * is wired through the same index-required gate this subtask needs (the verb
 * split is one property, shared by all three read verbs); its full audit
 * arithmetic and `renown judge` land in subtask 2.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { type } from "arktype";
import {
  markdownProfile,
  isRagNameForVersion,
  metaTree,
  parseDocument,
  validateGraph,
  writtenTags,
  type DocumentId,
  type Modifier,
  type RagName,
  type SourceSpan,
} from "@soverain/renown-core";
import {
  RenownIndexError,
  checkDeclarations,
  inspectOccurrence,
  loadRegistryEnvironment,
  openIndex,
  parseRegistryFile,
  queryWritten,
  type IndexHandle,
  type NameSelector,
  type OccurrenceHit,
  type RegistryEnvironment,
  type RxIssue,
} from "@soverain/renown-index";
import { encodeLock, readCard, scaffoldCardSource, type CardOutcome, type EntityCard } from "./cards.js";
import { createBindingResolver, systemLineage, RenownIdentityError, type HandleOccurrence } from "./binding.js";
import { lintIdentity, type LockFile as EditsLockFile } from "./edits.js";
import {
  recordedFixtureProvider,
  claudeCliProvider,
  validateJudgeOutput,
  type JudgeProvider,
  type JudgeRequest,
  type JudgeRequestContext,
  type JudgeRequestKind,
} from "./judge.js";

const EXIT_OK = 0;
const EXIT_FINDINGS = 1;
const EXIT_USAGE = 2;

const PKG_SELF = "@soverain/renown-identity";

// ─── §2.8 the drift vocabulary, mirrored byte-for-byte from the frozen
// fixture `conformance/fixtures/renown-identity/drift-vocabulary.json`
// [ADR-0008] ───────────────────────────────────────────────────────────────

const DRIFT_VOCABULARY_DIMENSIONS: Readonly<Record<string, unknown>> = {
  "drift-likelihood": {
    scale: "probability",
    encoding: "unit",
    integersOnly: false,
    domain: { lo: "0", hi: "1", loClosed: true, hiClosed: true },
    pool: "none",
  },
  "binds-likelihood": {
    scale: "probability",
    encoding: "unit",
    integersOnly: false,
    domain: { lo: "0", hi: "1", loClosed: true, hiClosed: true },
    pool: "none",
  },
  "same-as-likelihood": {
    scale: "probability",
    encoding: "unit",
    integersOnly: false,
    domain: { lo: "0", hi: "1", loClosed: true, hiClosed: true },
    pool: "none",
  },
};

const DRIFT_VOCABULARY_TAGS: Readonly<Record<string, unknown>> = {
  "scope-narrowed": { dimension: "drift-likelihood", required: true, modifierKinds: ["scalar"] },
  "scope-widened": { dimension: "drift-likelihood", required: true, modifierKinds: ["scalar"] },
  "referent-split": { dimension: "drift-likelihood", required: true, modifierKinds: ["scalar"] },
  "referent-merged": { dimension: "drift-likelihood", required: true, modifierKinds: ["scalar"] },
  renamed: { dimension: "drift-likelihood", required: true, modifierKinds: ["scalar"] },
  "attribute-changed": { dimension: "drift-likelihood", required: true, modifierKinds: ["scalar"] },
  binds: { dimension: "binds-likelihood", required: true, modifierKinds: ["scalar"] },
  "same-as": { dimension: "same-as-likelihood", required: true, modifierKinds: ["scalar"] },
};

// ─── §2.1's `renown-lock/1`, mirrored locally (see module docstring) ────────

interface LockClass {
  readonly label: string;
  readonly members: readonly string[];
}

interface LockHandleEntry {
  readonly card: string | null;
  readonly cardSha256: string | null;
  readonly activeVersion: string | null;
  readonly versions: number;
  readonly classes: readonly LockClass[];
  readonly frozen: boolean;
}

interface LockFile {
  readonly schema: "renown-lock/1";
  readonly registryDigest: string;
  readonly handles: Readonly<Record<string, LockHandleEntry>>;
}

// ─── Small JSON helpers ──────────────────────────────────────────────────────

function deepEqualJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((value, index) => deepEqualJson(value, b[index]));
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const keys = Object.keys(ao).sort();
  const otherKeys = Object.keys(bo).sort();
  if (keys.length !== otherKeys.length || keys.some((key, index) => key !== otherKeys[index])) return false;
  return keys.every((key) => deepEqualJson(ao[key], bo[key]));
}

// ─── Reporting ───────────────────────────────────────────────────────────────

function emitJsonLine(payload: unknown): void {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

function usageFail(scope: string, message: string): number {
  process.stderr.write(`renown ${scope}: ${message}\n`);
  return EXIT_USAGE;
}

function reportRxIssues(scope: string, issues: readonly RxIssue[]): number {
  for (const item of issues) process.stderr.write(`renown ${scope}: ${item.code} ${item.path}: ${item.message}\n`);
  return EXIT_USAGE;
}

function reportThrown(scope: string, error: unknown): number {
  const code = error instanceof RenownIndexError ? `${error.code}: ` : "";
  const message = error instanceof Error ? error.message : "could not open the index";
  process.stderr.write(`renown ${scope}: ${code}${message}\n`);
  return EXIT_USAGE;
}

// ─── Arg parsing ─────────────────────────────────────────────────────────────

interface CommonFlags {
  readonly root?: string;
  readonly db?: string;
  readonly json?: boolean;
  readonly handle?: string;
}

type ParsedArgs =
  | { readonly ok: true; readonly values: CommonFlags; readonly positionals: readonly string[] }
  | { readonly ok: false; readonly message: string };

function parseCommon(rest: readonly string[]): ParsedArgs {
  try {
    const { values, positionals } = parseArgs({
      args: rest as string[],
      options: {
        root: { type: "string" },
        db: { type: "string" },
        json: { type: "boolean" },
        handle: { type: "string" },
      },
      allowPositionals: true,
    });
    return { ok: true, values, positionals };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "could not parse arguments" };
  }
}

// ─── Root resolution (§2.5) ──────────────────────────────────────────────────

function resolveRootPlain(
  requested: string | undefined,
): { readonly ok: true; readonly root: string } | { readonly ok: false; readonly message: string } {
  const start = requested ?? process.cwd();
  try {
    return { ok: true, root: realpathSync(start) };
  } catch (error) {
    return { ok: false, message: `corpus root is not resolvable: ${error instanceof Error ? error.message : String(error)}` };
  }
}

/** The m2 §2.5 walk-up rule: the nearest ancestor of `cwd` registered as a corpus root. */
function parentOf(directory: string): string {
  const cut = directory.lastIndexOf("/");
  if (cut < 0) return directory;
  if (cut === 0) return "/";
  return directory.slice(0, cut);
}

function isIndexed(indexHandle: IndexHandle, root: string): boolean {
  return indexHandle.db.prepare("SELECT corpus_id FROM corpora WHERE root = ?").get(root) !== undefined;
}

function resolveRootWalkUp(
  indexHandle: IndexHandle,
  requested: string | undefined,
): { readonly ok: true; readonly root: string } | { readonly ok: false; readonly issue: RxIssue } {
  const start = requested ?? process.cwd();
  let current: string;
  try {
    current = realpathSync(start);
  } catch (error) {
    return {
      ok: false,
      issue: {
        code: "RX003",
        path: start,
        message: `corpus root is not resolvable: ${error instanceof Error ? error.message : String(error)}`,
      },
    };
  }
  if (requested !== undefined) return { ok: true, root: current };
  for (;;) {
    if (isIndexed(indexHandle, current)) return { ok: true, root: current };
    const parent = parentOf(current);
    if (parent === current) break;
    current = parent;
  }
  return { ok: false, issue: { code: "RX003", path: current, message: `no indexed corpus at or above '${start}'` } };
}

function requireIndexed(indexHandle: IndexHandle, root: string): RxIssue | null {
  if (isIndexed(indexHandle, root)) return null;
  return { code: "RX003", path: root, message: "corpus root is not indexed" };
}

// ─── Cards, summaries, lock (§2.1/§2.5) ──────────────────────────────────────

function declaredCardPath(environment: RegistryEnvironment, handle: string): string | null {
  return environment.entities.get(handle as RagName)?.card ?? environment.propositions.get(handle as RagName)?.card ?? null;
}

function declaredKind(environment: RegistryEnvironment, handle: string): string | null {
  return environment.entities.get(handle as RagName)?.kind ?? null;
}

function declaredHandles(environment: RegistryEnvironment): readonly string[] {
  return [...new Set<string>([...environment.entities.keys(), ...environment.propositions.keys()])].sort();
}

function readCardIfPresent(
  root: string,
  cardPath: string | null,
  handle: string,
  environment: RegistryEnvironment,
): CardOutcome | null {
  if (cardPath === null) return null;
  let source: string;
  try {
    source = readFileSync(join(root, cardPath), "utf8");
  } catch {
    return null;
  }
  return readCard(source, cardPath, handle as RagName, environment);
}

interface CardSummary {
  readonly card: string | null;
  readonly cardSha256: string | null;
  readonly activeVersion: string | null;
  readonly versions: number;
  readonly classes: readonly LockClass[];
  readonly frozen: boolean;
}

function summarize(cardPath: string | null, outcome: CardOutcome | null): CardSummary {
  if (outcome !== null && outcome.ok) {
    const card = outcome.card;
    return {
      card: card.path,
      cardSha256: card.sha256,
      activeVersion: card.frozen ? null : (card.versions.find((version) => version.active)?.atom ?? null),
      versions: card.versions.length,
      classes: card.classes,
      frozen: card.frozen,
    };
  }
  return { card: cardPath, cardSha256: null, activeVersion: null, versions: 0, classes: [], frozen: false };
}

function computeLockForRoot(root: string, environment: RegistryEnvironment): LockFile {
  const handles: Record<string, LockHandleEntry> = {};
  for (const handle of declaredHandles(environment)) {
    const cardPath = declaredCardPath(environment, handle);
    const outcome = readCardIfPresent(root, cardPath, handle, environment);
    const summary = summarize(cardPath, outcome);
    handles[handle] = {
      card: summary.card,
      cardSha256: summary.cardSha256,
      activeVersion: summary.activeVersion,
      versions: summary.versions,
      classes: summary.classes,
      frozen: summary.frozen,
    };
  }
  return { schema: "renown-lock/1", registryDigest: environment.digest, handles };
}

function writeLockFileLocal(root: string, lock: LockFile): void {
  const dir = join(root, ".renown");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "lock.json"), encodeLock(lock));
}

function readLockFileLocal(root: string): LockFile | null {
  let text: string;
  try {
    text = readFileSync(join(root, ".renown", "lock.json"), "utf8");
  } catch {
    return null;
  }
  try {
    return JSON.parse(text) as LockFile;
  } catch {
    return null;
  }
}

/**
 * `GIT_DIR`/`GIT_WORK_TREE`/etc pin *which* repository `git` resolves to,
 * overriding path-based discovery entirely. A parent process (a git hook
 * running this CLI's own test suite, notably) may have these exported for
 * its own commit; `systemGitHistory` forwards the whole `env` object
 * verbatim to every spawned `git`, so left unstripped they hijack every
 * corpus's `repoRoot` lookup into the invoking hook's repository instead of
 * the corpus's own (or its honest "no git here" null).
 */
const GIT_REPO_PINNING_ENV_KEYS: readonly string[] = [
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_COMMON_DIR",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_CEILING_DIRECTORIES",
];

function gitSafeEnv(env: Readonly<Record<string, string | undefined>>): Readonly<Record<string, string | undefined>> {
  const next: Record<string, string | undefined> = { ...env };
  for (const key of GIT_REPO_PINNING_ENV_KEYS) delete next[key];
  return next;
}

/** Degrades to "no git" honestly (§2.3) rather than crashing when git itself is unavailable in the environment. */
function safeRepoRoot(gitHistory: { repoRoot(pathInside: string): string | null }, root: string): string | null {
  try {
    return gitHistory.repoRoot(root);
  } catch {
    return null;
  }
}

// ─── Index queries shared by list/report/audit ───────────────────────────────

function occurrencesOf(indexHandle: IndexHandle, root: string, handle: string): readonly OccurrenceHit[] {
  const selector: NameSelector = { kind: "name", name: handle as RagName, modifier: null, mode: "exact" };
  const result = queryWritten(indexHandle, root, selector);
  if (!result.ok) return [];
  const hits: OccurrenceHit[] = [];
  for (const match of result.matches) hits.push(...match.occurrences);
  return hits;
}

const EXPLICIT_PIN = /^def-v[1-9][0-9]*$/;

/** §2.3's explicit pin: a direct meta child of the occurrence matching `def-vN`. */
function findPin(indexHandle: IndexHandle, root: string, ragId: string): string | null {
  const result = inspectOccurrence(indexHandle, root, ragId);
  if (!result.ok) return null;
  const node = result.matches[0];
  if (node === undefined) return null;
  for (const child of node.children) {
    if (EXPLICIT_PIN.test(child.occurrence.lexeme)) return child.occurrence.lexeme;
  }
  return null;
}

function handleOccurrenceFor(handle: string, hit: OccurrenceHit, pin: string | null): HandleOccurrence {
  return {
    handle: handle as RagName,
    ragId: hit.ragId,
    document: hit.span.path,
    span: {
      documentId: hit.span.path as DocumentId,
      startByte: hit.span.startByte,
      endByte: hit.span.endByte,
      startLine: hit.span.startLine,
      endLine: hit.span.endLine,
    },
    pin,
  };
}

// ─── `renown entities scaffold` (§2.5, §2.8) ─────────────────────────────────

async function runEntitiesScaffold(rest: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number> {
  const parsed = parseCommon(rest);
  if (!parsed.ok) return usageFail("entities scaffold", parsed.message);
  if (parsed.positionals.length > 0) return usageFail("entities scaffold", `unexpected operand '${parsed.positionals[0]}'`);
  const rootResolved = resolveRootPlain(parsed.values.root);
  if (!rootResolved.ok) return usageFail("entities scaffold", rootResolved.message);
  const root = rootResolved.root;
  const json = parsed.values.json ?? false;

  const registryPath = join(root, "renown-registry.json");
  let rawText: string | undefined;
  try {
    rawText = readFileSync(registryPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      return usageFail("entities scaffold", `cannot read registry: ${(error as Error).message}`);
    }
  }

  let rawObj: Record<string, unknown>;
  if (rawText === undefined) {
    rawObj = { schemaVersion: "renown/registry@2", dimensions: {}, tags: {} };
  } else {
    const validated = parseRegistryFile(rawText);
    if (!validated.ok) return reportRxIssues("entities scaffold", validated.errors);
    rawObj = JSON.parse(rawText) as Record<string, unknown>;
  }

  const existingDimensions = (rawObj.dimensions as Record<string, unknown> | undefined) ?? {};
  const existingTags = (rawObj.tags as Record<string, unknown> | undefined) ?? {};

  const conflicts: string[] = [];
  const missingDimensions: string[] = [];
  for (const [name, shape] of Object.entries(DRIFT_VOCABULARY_DIMENSIONS)) {
    if (Object.prototype.hasOwnProperty.call(existingDimensions, name)) {
      if (!deepEqualJson(existingDimensions[name], shape)) conflicts.push(`dimensions.${name}`);
    } else {
      missingDimensions.push(name);
    }
  }
  const missingTags: string[] = [];
  for (const [name, shape] of Object.entries(DRIFT_VOCABULARY_TAGS)) {
    if (Object.prototype.hasOwnProperty.call(existingTags, name)) {
      if (!deepEqualJson(existingTags[name], shape)) conflicts.push(`tags.${name}`);
    } else {
      missingTags.push(name);
    }
  }

  if (conflicts.length > 0) {
    return usageFail(
      "entities scaffold",
      `registry declaration(s) conflict with the §2.8 drift vocabulary and were left untouched: ${conflicts.join(", ")}`,
    );
  }

  if (missingDimensions.length > 0 || missingTags.length > 0) {
    const nextDimensions: Record<string, unknown> = { ...existingDimensions };
    for (const name of missingDimensions) nextDimensions[name] = DRIFT_VOCABULARY_DIMENSIONS[name];
    const nextTags: Record<string, unknown> = { ...existingTags };
    for (const name of missingTags) nextTags[name] = DRIFT_VOCABULARY_TAGS[name];
    const nextRegistry = { ...rawObj, dimensions: nextDimensions, tags: nextTags };
    writeFileSync(registryPath, `${JSON.stringify(nextRegistry, null, 2)}\n`);
  }

  const environmentOutcome = loadRegistryEnvironment(root, env);
  if (!environmentOutcome.ok) return reportRxIssues("entities scaffold", environmentOutcome.errors);
  const environment = environmentOutcome.environment;

  const cardsCreated: string[] = [];
  for (const handle of declaredHandles(environment)) {
    const cardPath = declaredCardPath(environment, handle);
    if (cardPath === null) continue;
    const absolute = join(root, cardPath);
    if (existsSync(absolute)) continue;
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, scaffoldCardSource(handle as RagName, declaredKind(environment, handle)));
    cardsCreated.push(cardPath);
  }

  writeLockFileLocal(root, computeLockForRoot(root, environment));

  const envelope = {
    ok: true,
    schema: "renown-entities-scaffold/1",
    cardsCreated,
    registryAdditions: { dimensions: missingDimensions, tags: missingTags },
  };
  if (json) emitJsonLine(envelope);
  else {
    for (const path of cardsCreated) process.stdout.write(`created ${path}\n`);
    for (const name of missingDimensions) process.stdout.write(`registry: +dimension ${name}\n`);
    for (const name of missingTags) process.stdout.write(`registry: +tag ${name}\n`);
  }
  return EXIT_OK;
}

// ─── `renown entities refresh` (§2.1, §7.2) ──────────────────────────────────

async function runEntitiesRefresh(rest: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number> {
  const parsed = parseCommon(rest);
  if (!parsed.ok) return usageFail("entities refresh", parsed.message);
  if (parsed.positionals.length > 0) return usageFail("entities refresh", `unexpected operand '${parsed.positionals[0]}'`);
  const rootResolved = resolveRootPlain(parsed.values.root);
  if (!rootResolved.ok) return usageFail("entities refresh", rootResolved.message);
  const root = rootResolved.root;
  const json = parsed.values.json ?? false;

  const environmentOutcome = loadRegistryEnvironment(root, env);
  if (!environmentOutcome.ok) return reportRxIssues("entities refresh", environmentOutcome.errors);
  const environment = environmentOutcome.environment;

  const lock = computeLockForRoot(root, environment);
  writeLockFileLocal(root, lock);

  const envelope = { ok: true, schema: "renown-entities-refresh/1", handles: Object.keys(lock.handles).length };
  if (json) emitJsonLine(envelope);
  else process.stdout.write(`refreshed ${String(Object.keys(lock.handles).length)} handle(s)\n`);
  return EXIT_OK;
}

// ─── `renown entities list` (§2.5) ───────────────────────────────────────────

async function runEntitiesList(rest: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number> {
  const parsed = parseCommon(rest);
  if (!parsed.ok) return usageFail("entities list", parsed.message);
  if (parsed.positionals.length > 0) return usageFail("entities list", `unexpected operand '${parsed.positionals[0]}'`);
  const json = parsed.values.json ?? false;

  let indexHandle: IndexHandle;
  try {
    indexHandle = openIndex({ ...(parsed.values.db !== undefined ? { db: parsed.values.db } : {}), env });
  } catch (error) {
    return reportThrown("entities list", error);
  }

  try {
    const rootResolved = resolveRootWalkUp(indexHandle, parsed.values.root);
    if (!rootResolved.ok) return reportRxIssues("entities list", [rootResolved.issue]);
    const root = rootResolved.root;
    const indexedIssue = requireIndexed(indexHandle, root);
    if (indexedIssue !== null) return reportRxIssues("entities list", [indexedIssue]);

    const environmentOutcome = loadRegistryEnvironment(root, env);
    if (!environmentOutcome.ok) return reportRxIssues("entities list", environmentOutcome.errors);
    const environment = environmentOutcome.environment;

    const rows = declaredHandles(environment).map((handle) => {
      const cardPath = declaredCardPath(environment, handle);
      const summary = summarize(cardPath, readCardIfPresent(root, cardPath, handle, environment));
      return {
        handle,
        kind: declaredKind(environment, handle),
        versions: summary.versions,
        active: summary.activeVersion,
        classes: summary.classes,
        frozen: summary.frozen,
        occurrences: occurrencesOf(indexHandle, root, handle).length,
      };
    });

    const envelope = { ok: true, schema: "renown-entities-list/1", handles: rows };
    if (json) emitJsonLine(envelope);
    else for (const row of rows) process.stdout.write(`${row.handle}  versions=${String(row.versions)} active=${String(row.active)} frozen=${String(row.frozen)} occurrences=${String(row.occurrences)}\n`);
    return EXIT_OK;
  } finally {
    indexHandle.close();
  }
}

// ─── `renown entities report` (§2.5, FROZEN envelope) ────────────────────────

async function runEntitiesReport(rest: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number> {
  const parsed = parseCommon(rest);
  if (!parsed.ok) return usageFail("entities report", parsed.message);
  if (parsed.positionals.length > 0) return usageFail("entities report", `unexpected operand '${parsed.positionals[0]}'`);
  const json = parsed.values.json ?? false;

  let indexHandle: IndexHandle;
  try {
    indexHandle = openIndex({ ...(parsed.values.db !== undefined ? { db: parsed.values.db } : {}), env });
  } catch (error) {
    return reportThrown("entities report", error);
  }

  try {
    const rootResolved = resolveRootWalkUp(indexHandle, parsed.values.root);
    if (!rootResolved.ok) return reportRxIssues("entities report", [rootResolved.issue]);
    const root = rootResolved.root;
    const indexedIssue = requireIndexed(indexHandle, root);
    if (indexedIssue !== null) return reportRxIssues("entities report", [indexedIssue]);

    const environmentOutcome = loadRegistryEnvironment(root, env);
    if (!environmentOutcome.ok) return reportRxIssues("entities report", environmentOutcome.errors);
    const environment = environmentOutcome.environment;

    const allHandles = declaredHandles(environment);
    const requested = parsed.values.handle;
    if (requested !== undefined && !allHandles.includes(requested)) {
      return usageFail("entities report", `unknown handle '${requested}'`);
    }
    const handles = requested === undefined ? allHandles : [requested];

    const lineageHistory = systemLineage(gitSafeEnv(env));
    const repoRoot = lineageHistory.shelf(root)?.root ?? null;
    const bindingBasis = repoRoot === null ? "pins-only" : "git";
    const lineage = repoRoot === null ? null : lineageHistory;

    const handleEntries = handles.map((handle) => {
      const cardPath = declaredCardPath(environment, handle);
      const outcome = readCardIfPresent(root, cardPath, handle, environment);
      const summary = summarize(cardPath, outcome);
      const card: EntityCard | null = outcome !== null && outcome.ok ? outcome.card : null;
      const resolver = createBindingResolver({ corpusRoot: root, lineage, card, lock: null });

      const occurrences = occurrencesOf(indexHandle, root, handle).map((hit) => {
        const pin = findPin(indexHandle, root, hit.ragId);
        const resolved = resolver.resolve(handleOccurrenceFor(handle, hit, pin));
        return {
          ragId: `${hit.span.path}#b${String(hit.span.startByte)}-${String(hit.span.endByte)}`,
          document: hit.span.path,
          span: hit.span,
          binding: resolved.bound ? resolved.version : null,
          basis: resolved.bound ? resolved.basis : null,
          class: resolved.bound ? resolved.class : null,
          reason: resolved.bound ? null : resolved.reason,
        };
      });

      return {
        handle,
        card: summary.card,
        frozen: summary.frozen,
        activeVersion: summary.activeVersion,
        versions: summary.versions,
        classes: summary.classes,
        occurrences,
      };
    });

    const envelope = { ok: true, schema: "renown-entities-report/1", bindingBasis, handles: handleEntries };
    if (json) emitJsonLine(envelope);
    else for (const entry of handleEntries) process.stdout.write(`${entry.handle}  ${String(entry.occurrences.length)} occurrence(s)\n`);
    return EXIT_OK;
  } finally {
    indexHandle.close();
  }
}

// ─── `renown entities audit` (§2.5, §2.7, FROZEN envelope) ───────────────────

const RECEIPT_SPAN_SCHEMA = type({ "+": "reject", startByte: "number", endByte: "number" });
const RECEIPT_HANDLE_SCHEMA = type("string").narrow(
  (value, ctx) =>
    isRagNameForVersion(value, "renown/1.1") ||
    ctx.reject({ expected: "a Renown 1.1 rag name", actual: value }),
);
const RECEIPT_SCHEMA = type({
  "+": "reject",
  schema: "'renown-receipt/1'",
  servedAt: "string",
  channel: "'lsp'|'mcp'",
  writer: "string",
  handle: RECEIPT_HANDLE_SCHEMA,
  defVersion: "string",
  contextSha256: "string",
  document: "string | null",
  span: RECEIPT_SPAN_SCHEMA.or(type("null")),
});

interface Receipt {
  readonly handle: string;
  readonly document: string | null;
  readonly span: { readonly startByte: number; readonly endByte: number } | null;
}

interface ReceiptsRead {
  readonly receipts: readonly Receipt[];
  readonly malformed: number;
  readonly files: number;
}

/** §2.7: every line of every `*.jsonl` under `.renown/receipts/`; malformed lines counted, skipped, never fatal. */
function readReceipts(root: string): ReceiptsRead | null {
  const dir = join(root, ".renown", "receipts");
  let entries: readonly string[];
  try {
    entries = readdirSync(dir).filter((name) => name.endsWith(".jsonl"));
  } catch {
    return null;
  }
  const receipts: Receipt[] = [];
  let malformed = 0;
  for (const name of entries) {
    const text = readFileSync(join(dir, name), "utf8");
    for (const line of text.split("\n")) {
      if (line.trim() === "") continue;
      let parsedLine: unknown;
      try {
        parsedLine = JSON.parse(line);
      } catch {
        malformed += 1;
        continue;
      }
      const validated = RECEIPT_SCHEMA(parsedLine);
      if (validated instanceof type.errors) {
        malformed += 1;
        continue;
      }
      receipts.push({ handle: validated.handle, document: validated.document, span: validated.span });
    }
  }
  return { receipts, malformed, files: entries.length };
}

function spanContains(outer: { readonly startByte: number; readonly endByte: number }, inner: { readonly startByte: number; readonly endByte: number }): boolean {
  return outer.startByte <= inner.startByte && inner.endByte <= outer.endByte;
}

/** §2.5's honest join: span containment when the receipt carries a span, document grain otherwise. */
function isInformed(
  receipts: readonly Receipt[],
  handle: string,
  document: string,
  span: { readonly startByte: number; readonly endByte: number },
): { readonly informed: boolean; readonly grain: "span" | "document"; readonly hasMatch: boolean } {
  const matching = receipts.filter((receipt) => receipt.handle === handle && receipt.document === document);
  const withSpan = matching.filter((receipt): receipt is Receipt & { span: { startByte: number; endByte: number } } => receipt.span !== null);
  if (withSpan.length > 0) {
    return { informed: withSpan.some((receipt) => spanContains(receipt.span, span)), grain: "span", hasMatch: true };
  }
  return { informed: matching.length > 0, grain: "document", hasMatch: matching.length > 0 };
}

async function runEntitiesAudit(rest: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number> {
  const parsed = parseCommon(rest);
  if (!parsed.ok) return usageFail("entities audit", parsed.message);
  if (parsed.positionals.length > 0) return usageFail("entities audit", `unexpected operand '${parsed.positionals[0]}'`);
  const json = parsed.values.json ?? false;

  let indexHandle: IndexHandle;
  try {
    indexHandle = openIndex({ ...(parsed.values.db !== undefined ? { db: parsed.values.db } : {}), env });
  } catch (error) {
    return reportThrown("entities audit", error);
  }

  try {
    const rootResolved = resolveRootWalkUp(indexHandle, parsed.values.root);
    if (!rootResolved.ok) return reportRxIssues("entities audit", [rootResolved.issue]);
    const root = rootResolved.root;
    const indexedIssue = requireIndexed(indexHandle, root);
    if (indexedIssue !== null) return reportRxIssues("entities audit", [indexedIssue]);

    const environmentOutcome = loadRegistryEnvironment(root, env);
    if (!environmentOutcome.ok) return reportRxIssues("entities audit", environmentOutcome.errors);
    const environment = environmentOutcome.environment;

    const allHandles = declaredHandles(environment);
    const cardOutcomes: CardOutcome[] = [];
    const cardByHandle = new Map<string, EntityCard>();
    for (const handle of allHandles) {
      const outcome = readCardIfPresent(root, declaredCardPath(environment, handle), handle, environment);
      if (outcome !== null) {
        cardOutcomes.push(outcome);
        if (outcome.ok) cardByHandle.set(handle, outcome.card);
      }
    }

    const lineageHistory = systemLineage(gitSafeEnv(env));
    const repoRoot = lineageHistory.shelf(root)?.root ?? null;
    const lineage = repoRoot === null ? null : lineageHistory;

    const occurrencesByHandle = new Map<string, readonly OccurrenceHit[]>();
    const handleOccurrences: HandleOccurrence[] = [];
    for (const handle of allHandles) {
      const hits = occurrencesOf(indexHandle, root, handle);
      occurrencesByHandle.set(handle, hits);
      for (const hit of hits) handleOccurrences.push(handleOccurrenceFor(handle, hit, findPin(indexHandle, root, hit.ragId)));
    }

    const lintReport = lintIdentity({
      corpusRoot: root,
      environment,
      cards: cardOutcomes,
      lock: readLockFileLocal(root) as unknown as EditsLockFile | null,
      lineage,
      occurrences: handleOccurrences,
    });
    const frozenHandleViolations = lintReport.findings.filter((finding) => finding.kind === "frozen-handle-use").length;
    const unclassifiedEdits = lintReport.findings.filter((finding) => finding.kind === "unclassified-edit").length;
    const errorFindings = lintReport.findings.filter((finding) => finding.severity === "error");

    const receiptsRead = readReceipts(root);
    const receiptsSummary = receiptsRead === null ? null : { records: receiptsRead.receipts.length, malformed: receiptsRead.malformed, files: receiptsRead.files };
    const note = receiptsRead === null ? "no receipts recorded (write-time service not yet in use)" : null;

    let informedCount = 0;
    let totalCount = 0;
    let rawCount = 0;
    let judgedCount = 0;
    const backlog: { readonly ragId: string; readonly document: string; readonly handle: string }[] = [];
    const receiptGrainByHandle = new Map<string, "span" | "document">();

    for (const handle of allHandles) {
      const card = cardByHandle.get(handle);
      const bindsRagIds = new Set((card?.binds ?? []).map((binds) => binds.ragId).filter((id): id is string => id !== null));
      for (const hit of occurrencesByHandle.get(handle) ?? []) {
        if (card !== undefined && hit.span.path === card.path) continue;
        totalCount += 1;
        const informedResult =
          receiptsRead === null
            ? { informed: false, hasMatch: false, grain: "document" as const }
            : isInformed(receiptsRead.receipts, handle, hit.span.path, hit.span);
        if (informedResult.hasMatch) receiptGrainByHandle.set(handle, informedResult.grain);
        if (informedResult.informed) {
          informedCount += 1;
          continue;
        }
        rawCount += 1;
        const ragId = `${hit.span.path}#b${String(hit.span.startByte)}-${String(hit.span.endByte)}`;
        if (bindsRagIds.has(ragId)) judgedCount += 1;
        else backlog.push({ ragId, document: hit.span.path, handle });
      }
    }

    const informedUseRate = receiptsRead === null ? null : totalCount === 0 ? 0 : informedCount / totalCount;

    const envelope = {
      ok: true,
      schema: "renown-entities-audit/1",
      receipts: receiptsSummary,
      informedUseRate,
      ...(note !== null ? { note } : {}),
      ...(receiptsRead !== null
        ? { receiptJoins: [...receiptGrainByHandle].map(([handle, joinGrain]) => ({ handle, joinGrain })) }
        : {}),
      rawUses: { count: rawCount, judged: judgedCount, backlog },
      unclassifiedEdits,
      frozenHandleViolations,
      findings: lintReport.findings,
    };

    if (json) emitJsonLine(envelope);
    else for (const finding of lintReport.findings) process.stdout.write(`${finding.severity} ${finding.kind} ${finding.handle}: ${finding.message}\n`);

    return errorFindings.length > 0 || frozenHandleViolations > 0 ? EXIT_FINDINGS : EXIT_OK;
  } finally {
    indexHandle.close();
  }
}

// ─── `renown judge` (§2.4.5, §2.5) ───────────────────────────────────────────

const JUDGE_KINDS: ReadonlySet<string> = new Set(["edit-drift", "raw-use-binds", "same-as"]);
const JUDGE_PROVIDERS: ReadonlySet<string> = new Set(["recorded", "claude"]);

const PROMPT_TEMPLATE_PATH = fileURLToPath(new URL("../prompts/judge-card-diff.rn", import.meta.url));

interface JudgeFlags {
  readonly root?: string;
  readonly db?: string;
  readonly json?: boolean;
  readonly kind?: string;
  readonly against?: string;
  readonly contexts?: string;
  readonly provider?: string;
  readonly fixtures?: string;
  readonly write?: boolean;
}

function parseJudgeArgs(
  rest: readonly string[],
): { readonly ok: true; readonly values: JudgeFlags; readonly positionals: readonly string[] } | { readonly ok: false; readonly message: string } {
  try {
    const { values, positionals } = parseArgs({
      args: rest as string[],
      options: {
        root: { type: "string" },
        db: { type: "string" },
        json: { type: "boolean" },
        kind: { type: "string" },
        against: { type: "string" },
        contexts: { type: "string" },
        provider: { type: "string" },
        fixtures: { type: "string" },
        write: { type: "boolean" },
      },
      allowPositionals: true,
    });
    return { ok: true, values, positionals };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : "could not parse arguments" };
  }
}

/** The §2.4's rendered prompt (`{{token}}` substitution); ignored by the recorded provider, used by the interlocked claude-cli one. */
function renderJudgePrompt(request: JudgeRequest): string {
  const template = readFileSync(PROMPT_TEMPLATE_PATH, "utf8");
  return template
    .replaceAll("{{kind}}", request.kind)
    .replaceAll("{{handle}}", request.handle)
    .replaceAll("{{counterpartHandle}}", request.counterpartHandle ?? "(none)")
    .replaceAll("{{cardSource}}", request.cardSource)
    .replaceAll("{{beforeText}}", request.beforeText ?? "(none)")
    .replaceAll("{{afterText}}", request.afterText ?? "(none)")
    .replaceAll("{{counterpartCardSource}}", request.counterpartCardSource ?? "(none)")
    .replaceAll("{{contexts}}", JSON.stringify(request.contexts, null, 2));
}

/** The exact `{<…>}` bytes of each top-level sequence in an accepted judge output, in source order. */
function extractSequenceTexts(raw: string): readonly string[] {
  const parsed = parseDocument(raw, { documentId: "judge-output" as DocumentId, profile: markdownProfile });
  if (!parsed.ok) return [];
  const topLevel = [...parsed.graph.sequences.values()]
    .filter((record) => record.virtualKind === null && record.sequence[0] === parsed.documentRootId)
    .sort((a, b) => (a.span?.startByte ?? 0) - (b.span?.startByte ?? 0));
  const texts: string[] = [];
  for (const record of topLevel) {
    if (record.span !== null) texts.push(raw.slice(record.span.startByte, record.span.endByte));
  }
  return texts;
}

const JUDGE_EDIT_KINDS: ReadonlySet<string> = new Set(["clarify", "narrow", "widen", "split", "merge"]);
const JUDGE_DEF_V_NAME = "def-v";
const JUDGE_BARE_POSITIVE_INTEGER = /^[1-9][0-9]*$/;

function judgeDefVersionNumber(name: string, modifier: Modifier | null): number | null {
  if (name !== JUDGE_DEF_V_NAME || modifier === null || modifier.kind !== "scalar") return null;
  return JUDGE_BARE_POSITIVE_INTEGER.test(modifier.value) ? Number(modifier.value) : null;
}

interface JudgeCardVersion {
  readonly n: number;
  readonly text: string;
  readonly editKind: string | null;
  readonly hasDrift: boolean;
  readonly supersededBy: number | null;
  /** The `{<…>}` bytes of the sequence carrying this version — §2.4.5's insertion site. */
  readonly span: SourceSpan | null;
}

/**
 * A minimal, judge-request-only reading of a card's `def-vN` versions.
 * Unlike `cards.ts`'s `readCard`, this never applies the §2.1 structure
 * rules — a card mid-edit awaiting a drift judgment is *expected* to fail
 * `missing-drift`; that is exactly the state `renown judge --kind
 * edit-drift` reads it in, so gating on `readCard`'s `ok: true` would make
 * the one card state this verb exists for unreadable.
 */
function readCardVersionsForJudge(source: string, path: string, environment: RegistryEnvironment): readonly JudgeCardVersion[] | null {
  const parsed = parseDocument(source, { documentId: path as DocumentId, profile: markdownProfile });
  if (!parsed.ok) return null;
  if (validateGraph(parsed.graph).length > 0) return null;
  if (checkDeclarations(parsed.graph, environment).length > 0) return null;

  const graph = parsed.graph;
  const topLevel = [...graph.sequences.values()].filter(
    (record) => record.virtualKind === null && record.sequence[0] === parsed.documentRootId,
  );
  const versions: JudgeCardVersion[] = [];
  for (const record of topLevel) {
    const prose = record.sequence[1];
    for (const pair of writtenTags(graph, record.id)) {
      const n = judgeDefVersionNumber(pair.name, pair.modifier);
      if (n === null) continue;
      const tree = metaTree(graph, pair.occurrence);
      let editKind: string | null = null;
      let hasDrift = false;
      let supersededBy: number | null = null;
      for (const child of tree.children) {
        if (child.name === "edit") {
          const kind = child.children[0]?.name;
          if (kind !== undefined && JUDGE_EDIT_KINDS.has(kind)) editKind = kind;
        } else if (child.name === "drift") {
          hasDrift = true;
        } else if (child.name === "superseded_by") {
          const target = child.children[0];
          supersededBy = target === undefined ? null : judgeDefVersionNumber(target.name, target.modifier);
        }
      }
      versions.push({ n, text: prose, editKind, hasDrift, supersededBy, span: record.span });
    }
  }
  return versions;
}

/** The version whose edit is drift-judgment-pending: a non-clarify edit kind with no drift(…) recorded yet. */
function pendingDriftVersion(
  versions: readonly JudgeCardVersion[],
): { readonly before: string; readonly after: string | null; readonly span: SourceSpan | null } | null {
  const pending = versions.find(
    (version) => version.editKind !== null && version.editKind !== "clarify" && !version.hasDrift && version.supersededBy !== null,
  );
  if (pending === undefined) return null;
  const target = versions.find((version) => version.n === pending.supersededBy);
  return { before: pending.text, after: target?.text ?? null, span: pending.span };
}

/**
 * The `drift(…)` subtree of one accepted `edit-drift` sequence, as source
 * bytes. The §2.4.4 gate has already established that every top-level written
 * pair of an accepted `edit-drift` output is a `drift(…)` — this only has to
 * find where that subtree starts and where its parenthesis balance closes.
 */
function driftSubtreeText(sequenceText: string): string | null {
  const start = sequenceText.indexOf("^drift(");
  if (start < 0) return null;
  let depth = 0;
  for (let index = start + "^drift".length; index < sequenceText.length; index += 1) {
    const character = sequenceText[index];
    if (character === "(") depth += 1;
    else if (character === ")") {
      depth -= 1;
      if (depth === 0) return sequenceText.slice(start + 1, index + 1);
    }
  }
  return null;
}

/**
 * §2.4.5's second write mode: an accepted `edit-drift` tree is *inserted* into
 * the meta-tree of the version the working card already marks
 * `superseded_by` — completing the in-progress edit the §2.2 lint demands,
 * rather than appending a free-standing sequence the lint would never read.
 * Definition prose, version atoms and `active` markers are untouched: the
 * edit is exactly the drift subtree, spliced into that one meta group.
 */
function insertDriftIntoVersion(cardSource: string, span: SourceSpan, driftTrees: readonly string[]): string | null {
  if (driftTrees.length === 0) return null;
  const sequence = cardSource.slice(span.startByte, span.endByte);
  const close = sequence.lastIndexOf(">}");
  if (close < 0) return null;
  const head = sequence.slice(0, close);
  const addition = driftTrees.join(",");
  // A version already carrying a meta group (`^def-v1(superseded_by(…),edit(…))`)
  // gains one more child; a bare `^def-v1` gains the group itself.
  const rewritten = head.endsWith(")")
    ? `${head.slice(0, -1)},${addition})`
    : `${head}(${addition})`;
  return `${cardSource.slice(0, span.startByte)}${rewritten}${sequence.slice(close)}${cardSource.slice(span.endByte)}`;
}

async function runJudge(rest: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number> {
  const parsed = parseJudgeArgs(rest);
  if (!parsed.ok) return usageFail("judge", parsed.message);
  const [handle, ...extra] = parsed.positionals;
  if (handle === undefined) return usageFail("judge", "missing <handle> operand");
  if (extra.length > 0) return usageFail("judge", `unexpected operand '${extra[0]}'`);

  const kind = parsed.values.kind ?? "raw-use-binds";
  if (!JUDGE_KINDS.has(kind)) return usageFail("judge", `--kind must be one of edit-drift, raw-use-binds, same-as (got '${kind}')`);

  const providerName = parsed.values.provider ?? "recorded";
  if (!JUDGE_PROVIDERS.has(providerName)) return usageFail("judge", `--provider must be recorded or claude (got '${providerName}')`);

  const rootResolved = resolveRootPlain(parsed.values.root);
  if (!rootResolved.ok) return usageFail("judge", rootResolved.message);
  const root = rootResolved.root;
  const json = parsed.values.json ?? false;

  const environmentOutcome = loadRegistryEnvironment(root, env);
  if (!environmentOutcome.ok) return reportRxIssues("judge", environmentOutcome.errors);
  const environment = environmentOutcome.environment;

  const cardPath = declaredCardPath(environment, handle);
  if (cardPath === null) return usageFail("judge", `unknown handle '${handle}' (no declared card)`);
  const cardFullPath = join(root, cardPath);
  let cardSource: string;
  try {
    cardSource = readFileSync(cardFullPath, "utf8");
  } catch (error) {
    return usageFail("judge", `cannot read card '${cardPath}': ${error instanceof Error ? error.message : String(error)}`);
  }

  let beforeText: string | null = null;
  let afterText: string | null = null;
  let pendingSpan: SourceSpan | null = null;
  if (kind === "edit-drift") {
    const versions = readCardVersionsForJudge(cardSource, cardPath, environment);
    if (versions === null) return usageFail("judge", `card '${cardPath}' does not parse cleanly`);
    const pending = pendingDriftVersion(versions);
    if (pending === null) return usageFail("judge", `no version on '${handle}' is awaiting a drift judgment`);
    beforeText = pending.before;
    afterText = pending.after;
    pendingSpan = pending.span;
  }

  let counterpartHandle: RagName | null = null;
  let counterpartCardSource: string | null = null;
  if (kind === "same-as") {
    const against = parsed.values.against;
    if (against === undefined) return usageFail("judge", "--kind same-as requires --against <handle>");
    const counterpartPath = declaredCardPath(environment, against);
    if (counterpartPath === null) return usageFail("judge", `unknown counterpart handle '${against}' (no declared card)`);
    try {
      counterpartCardSource = readFileSync(join(root, counterpartPath), "utf8");
    } catch (error) {
      return usageFail("judge", `cannot read counterpart card '${counterpartPath}': ${error instanceof Error ? error.message : String(error)}`);
    }
    counterpartHandle = against as RagName;
  }

  let contexts: readonly JudgeRequestContext[] = [];
  if (parsed.values.contexts !== undefined) {
    let contextsText: string;
    try {
      contextsText = readFileSync(parsed.values.contexts, "utf8");
    } catch (error) {
      return usageFail("judge", `cannot read --contexts file: ${error instanceof Error ? error.message : String(error)}`);
    }
    try {
      contexts = JSON.parse(contextsText) as readonly JudgeRequestContext[];
    } catch {
      return usageFail("judge", `--contexts file '${parsed.values.contexts}' is not valid JSON`);
    }
  }

  const request: JudgeRequest = {
    kind: kind as JudgeRequestKind,
    handle: handle as RagName,
    cardSource,
    beforeText,
    afterText,
    counterpartHandle,
    counterpartCardSource,
    contexts,
  };

  let provider: JudgeProvider;
  if (providerName === "recorded") {
    if (parsed.values.fixtures === undefined) return usageFail("judge", "--provider recorded requires --fixtures <dir>");
    provider = recordedFixtureProvider(parsed.values.fixtures);
  } else {
    provider = claudeCliProvider(env);
  }

  let raw: string;
  try {
    raw = await provider.respond(request, renderJudgePrompt(request));
  } catch (error) {
    const code = error instanceof RenownIdentityError ? `${error.code}: ` : "";
    const message = error instanceof Error ? error.message : "the judge provider failed";
    process.stderr.write(`renown judge: ${code}${message}\n`);
    return EXIT_USAGE;
  }

  const trimmed = raw.trim();
  let accepted = true;
  let rejections: readonly { readonly code: string; readonly message: string }[] = [];
  let annotations: readonly string[] = [];

  if (trimmed !== "") {
    const outcome = validateJudgeOutput(raw, request, environment);
    if (!outcome.ok) {
      accepted = false;
      rejections = outcome.reasons.map((reason) => ({ code: "RI007", message: reason }));
    } else {
      annotations = extractSequenceTexts(raw);
    }
  }

  let written = false;
  if (accepted && (parsed.values.write ?? false) && annotations.length > 0) {
    const beforeCard = readFileSync(cardFullPath, "utf8");
    // §2.4.5: `edit-drift` inserts into the superseded version's meta-tree;
    // every other kind appends whole sequences to the card's Judgments end.
    const inserted =
      kind === "edit-drift" && pendingSpan !== null && beforeCard === cardSource
        ? insertDriftIntoVersion(
            beforeCard,
            pendingSpan,
            annotations.map(driftSubtreeText).filter((tree): tree is string => tree !== null),
          )
        : null;
    if (inserted !== null) {
      writeFileSync(cardFullPath, inserted);
    } else {
      const separator = beforeCard.endsWith("\n\n") ? "" : beforeCard.endsWith("\n") ? "\n" : "\n\n";
      writeFileSync(cardFullPath, `${beforeCard}${separator}${annotations.join("\n\n")}\n`);
    }
    written = true;
  }

  const envelope = {
    ok: true,
    schema: "renown-judge/1",
    handle,
    kind,
    provider: providerName,
    accepted,
    annotations,
    rejections,
    written,
  };

  if (json) emitJsonLine(envelope);
  else {
    if (accepted) {
      for (const annotation of annotations) process.stdout.write(`${annotation}\n`);
      if (annotations.length === 0) process.stdout.write("renown judge: no judgment warranted\n");
    } else {
      for (const rejection of rejections) process.stderr.write(`renown judge: ${rejection.code} ${rejection.message}\n`);
    }
  }

  return accepted ? EXIT_OK : EXIT_FINDINGS;
}

// ─── `renown query` — delegated to `./expand.ts` (§2.6), lazily ─────────────

async function runQuery(rest: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number> {
  const specifier = "./expand.js";
  let mod: Record<string, unknown> | undefined;
  try {
    mod = (await import(specifier)) as Record<string, unknown>;
  } catch {
    mod = undefined;
  }
  if (mod === undefined) {
    process.stderr.write(`renown query: not yet installed (provided by ${PKG_SELF})\n`);
    return EXIT_USAGE;
  }
  const delegate = mod["runCli"] as (argv: readonly string[], env: Readonly<Record<string, string | undefined>>) => Promise<number>;
  return delegate(["query", ...rest], env);
}

// ─── The root seam (r1 §2.1.2: `argv = [verb, ...rest]`) ────────────────────

async function runEntities(rest: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number> {
  const [sub, ...subRest] = rest;
  switch (sub) {
    case "list":
      return runEntitiesList(subRest, env);
    case "scaffold":
      return runEntitiesScaffold(subRest, env);
    case "refresh":
      return runEntitiesRefresh(subRest, env);
    case "report":
      return runEntitiesReport(subRest, env);
    case "audit":
      return runEntitiesAudit(subRest, env);
    default:
      process.stderr.write(`renown entities: unknown verb '${String(sub)}' (expected list, scaffold, refresh, report, or audit)\n`);
      return EXIT_USAGE;
  }
}

export async function runCli(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number> {
  const [verb, ...rest] = argv;
  switch (verb) {
    case "entities":
      return runEntities(rest, env);
    case "judge":
      return runJudge(rest, env);
    case "query":
      return runQuery(rest, env);
    default:
      process.stderr.write(`renown: unknown verb '${String(verb)}' (expected entities, judge, or query)\n`);
      return EXIT_USAGE;
  }
}
