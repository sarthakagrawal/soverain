/**
 * `@soverain/renown-identity` — `renown entities` + `renown judge` (+ the
 * `query` identity-expansion delegation).
 *
 * Contract: specs/contracts/r2-interfaces.md §2.5 (verbs, shared flags, the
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
import { parseArgs } from "node:util";
import { type } from "arktype";
import type { DocumentId, RagName } from "@soverain/renown-core";
import {
  RenownIndexError,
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
import { readCard, scaffoldCardSource, type CardOutcome, type EntityCard } from "./cards.ts";
import { createBindingResolver, systemGitHistory, type HandleOccurrence } from "./binding.ts";
import { lintIdentity, type LockFile as EditsLockFile } from "./edits.ts";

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

/** Sorted keys, no whitespace — the §2.1 canonical form, LF appended by the caller. */
function canonicalJsonLock(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJsonLock).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, held]) => `${JSON.stringify(key)}:${canonicalJsonLock(held)}`).join(",")}}`;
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

function encodeLockLocal(lock: LockFile): string {
  return `${canonicalJsonLock(lock)}\n`;
}

function writeLockFileLocal(root: string, lock: LockFile): void {
  const dir = join(root, ".renown");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "lock.json"), encodeLockLocal(lock));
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
    indexHandle = openIndex({ db: parsed.values.db, env });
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
    indexHandle = openIndex({ db: parsed.values.db, env });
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

    const gitHistory = systemGitHistory(env);
    const repoRoot = safeRepoRoot(gitHistory, root);
    const bindingBasis = repoRoot === null ? "pins-only" : "git";
    const git = repoRoot === null ? null : gitHistory;

    const handleEntries = handles.map((handle) => {
      const cardPath = declaredCardPath(environment, handle);
      const outcome = readCardIfPresent(root, cardPath, handle, environment);
      const summary = summarize(cardPath, outcome);
      const card: EntityCard | null = outcome !== null && outcome.ok ? outcome.card : null;
      const resolver = createBindingResolver({ corpusRoot: root, git, card, lock: null });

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
const RECEIPT_SCHEMA = type({
  "+": "reject",
  schema: "'renown-receipt/1'",
  servedAt: "string",
  channel: "'lsp'|'mcp'",
  writer: "string",
  handle: "string",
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
): { readonly informed: boolean; readonly grain: "span" | "document" } {
  const matching = receipts.filter((receipt) => receipt.handle === handle && receipt.document === document);
  const withSpan = matching.filter((receipt): receipt is Receipt & { span: { startByte: number; endByte: number } } => receipt.span !== null);
  if (withSpan.length > 0) {
    return { informed: withSpan.some((receipt) => spanContains(receipt.span, span)), grain: "span" };
  }
  return { informed: matching.length > 0, grain: "document" };
}

async function runEntitiesAudit(rest: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number> {
  const parsed = parseCommon(rest);
  if (!parsed.ok) return usageFail("entities audit", parsed.message);
  if (parsed.positionals.length > 0) return usageFail("entities audit", `unexpected operand '${parsed.positionals[0]}'`);
  const json = parsed.values.json ?? false;

  let indexHandle: IndexHandle;
  try {
    indexHandle = openIndex({ db: parsed.values.db, env });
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

    const gitHistory = systemGitHistory(env);
    const repoRoot = safeRepoRoot(gitHistory, root);
    const git = repoRoot === null ? null : gitHistory;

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
      git,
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

    for (const handle of allHandles) {
      const card = cardByHandle.get(handle);
      const bindsRagIds = new Set((card?.binds ?? []).map((binds) => binds.ragId).filter((id): id is string => id !== null));
      for (const hit of occurrencesByHandle.get(handle) ?? []) {
        if (card !== undefined && hit.span.path === card.path) continue;
        totalCount += 1;
        const informedResult =
          receiptsRead === null ? { informed: false } : isInformed(receiptsRead.receipts, handle, hit.span.path, hit.span);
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

// ─── `renown judge` (§2.4.5, §2.5) — lands in subtask 2 ──────────────────────

async function runJudge(_rest: readonly string[], _env: Readonly<Record<string, string | undefined>>): Promise<number> {
  process.stderr.write("renown judge: not yet implemented\n");
  return EXIT_USAGE;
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
