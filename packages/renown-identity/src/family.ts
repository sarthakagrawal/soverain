/** Renown 1.1 lexeme-family cards and explicitly invoked sense resolution. */
import { createHash, randomBytes } from "node:crypto";
import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";

import {
  BASE_FAMILY_ALGORITHM,
  baseAsciiV1,
  isRagNameForVersion,
  type BaseFamilyKey,
  type RagName,
} from "@soverain/renown-core";
import {
  queryFamily,
  type FamilyOccurrenceHit,
  type FamilyQueryEnvelope,
  type IndexHandle,
} from "@soverain/renown-index";

export type FamilyFormId = `form${number}`;
export type FamilySenseId = `sense${number}`;
export type FamilyBindingId = `binding${number}`;

export interface FamilyForm {
  readonly id: FamilyFormId;
  readonly exactName: RagName;
  readonly language: string | null;
  readonly script: string | null;
}

export interface DefinitionRevision {
  readonly id: `revision${number}`;
  readonly text: string;
  readonly recordedAt: string;
  readonly provenance: string;
}

export interface FamilySense {
  readonly id: FamilySenseId;
  readonly definitions: readonly DefinitionRevision[];
  readonly entityLinks: readonly string[];
  readonly propositionLinks: readonly string[];
}

export interface SenseCandidate {
  readonly senseId: FamilySenseId;
  readonly score: number;
  readonly evidence: readonly string[];
}

export interface BindingRevision {
  readonly state: "unresolved" | "provisional" | "resolved";
  readonly senseId: FamilySenseId | null;
  readonly recordedAt: string;
  readonly provenance: string;
}

export interface SenseBinding {
  readonly id: FamilyBindingId;
  readonly occurrenceId: string;
  readonly state: "unresolved" | "provisional" | "resolved";
  readonly senseId: FamilySenseId | null;
  readonly alternatives: readonly SenseCandidate[];
  readonly resolver: { readonly id: string; readonly version: string } | null;
  readonly evidence: readonly string[];
  readonly recordedAt: string | null;
  readonly provenance: FamilyOccurrenceHit["provenance"];
  readonly history: readonly BindingRevision[];
}

export interface LexemeFamilyCard {
  readonly schema: "renown-lexeme-family/1";
  readonly baseFamily: BaseFamilyKey;
  readonly familyAlgorithm: typeof BASE_FAMILY_ALGORITHM;
  readonly forms: readonly FamilyForm[];
  readonly senses: readonly FamilySense[];
  readonly bindings: readonly SenseBinding[];
}

function numericSuffix(prefix: string, values: readonly { readonly id: string }[]): number {
  let maximum = 0;
  for (const value of values) {
    if (!value.id.startsWith(prefix)) continue;
    const parsed = Number(value.id.slice(prefix.length));
    if (Number.isInteger(parsed) && parsed > maximum) maximum = parsed;
  }
  return maximum;
}

function byText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Builds the always-available virtual family. Existing stable IDs are retained;
 * newly observed forms and occurrences receive the next append-only IDs.
 */
export function virtualFamily(
  family: FamilyQueryEnvelope,
  existing?: LexemeFamilyCard,
): LexemeFamilyCard {
  if (
    existing !== undefined &&
    (existing.baseFamily !== family.baseFamily || existing.familyAlgorithm !== family.familyAlgorithm)
  ) {
    throw new Error("existing family card does not match the queried family projection");
  }

  const forms = [...(existing?.forms ?? [])];
  const knownForms = new Set(forms.map((form) => form.exactName as string));
  let nextForm = numericSuffix("form", forms) + 1;
  const exactNames = [...new Set(family.occurrences.map((hit) => hit.exactName as string))].sort(byText);
  for (const exactName of exactNames) {
    if (knownForms.has(exactName)) continue;
    forms.push({
      id: `form${nextForm}`,
      exactName: exactName as RagName,
      language: null,
      script: null,
    });
    nextForm += 1;
  }

  const bindings = [...(existing?.bindings ?? [])];
  const knownBindings = new Set(bindings.map((binding) => binding.occurrenceId));
  let nextBinding = numericSuffix("binding", bindings) + 1;
  for (const occurrence of family.occurrences) {
    if (knownBindings.has(occurrence.ragId)) continue;
    bindings.push({
      id: `binding${nextBinding}`,
      occurrenceId: occurrence.ragId,
      state: "unresolved",
      senseId: null,
      alternatives: [],
      resolver: null,
      evidence: [],
      recordedAt: null,
      provenance: occurrence.provenance,
      history: [],
    });
    knownBindings.add(occurrence.ragId);
    nextBinding += 1;
  }

  return {
    schema: "renown-lexeme-family/1",
    baseFamily: family.baseFamily,
    familyAlgorithm: BASE_FAMILY_ALGORITHM,
    forms,
    senses: existing?.senses ?? [],
    bindings,
  };
}

/** A physical file is justified only by a second form, a sense, or a definition. */
export function familyNeedsMaterialization(card: LexemeFamilyCard): boolean {
  return card.forms.length >= 2 || card.senses.some((sense) => sense.definitions.length > 0) || card.senses.length > 0;
}

/** Adds a simultaneous sense; it never versions or replaces another sense. */
export function appendFamilySense(
  card: LexemeFamilyCard,
  options: {
    readonly definition?: string;
    readonly provenance: string;
    readonly recordedAt?: string;
    readonly entityLinks?: readonly string[];
    readonly propositionLinks?: readonly string[];
  },
): LexemeFamilyCard {
  const senseId = `sense${numericSuffix("sense", card.senses) + 1}` as FamilySenseId;
  const definitions: DefinitionRevision[] =
    options.definition === undefined
      ? []
      : [{
          id: "revision1",
          text: options.definition,
          recordedAt: options.recordedAt ?? new Date().toISOString(),
          provenance: options.provenance,
        }];
  return {
    ...card,
    senses: [
      ...card.senses,
      {
        id: senseId,
        definitions,
        entityLinks: [...(options.entityLinks ?? [])],
        propositionLinks: [...(options.propositionLinks ?? [])],
      },
    ],
  };
}

/** Appends an independent definition history entry to one stable sense. */
export function appendSenseDefinition(
  card: LexemeFamilyCard,
  senseId: FamilySenseId,
  text: string,
  provenance: string,
  recordedAt = new Date().toISOString(),
): LexemeFamilyCard {
  let found = false;
  const senses = card.senses.map((sense): FamilySense => {
    if (sense.id !== senseId) return sense;
    found = true;
    return {
      ...sense,
      definitions: [
        ...sense.definitions,
        {
          id: `revision${numericSuffix("revision", sense.definitions) + 1}`,
          text,
          recordedAt,
          provenance,
        },
      ],
    };
  });
  if (!found) throw new Error(`unknown family sense ${senseId}`);
  return { ...card, senses };
}

export function encodeFamilyCard(card: LexemeFamilyCard): string {
  return `#!renown/1.1\n${JSON.stringify(card, null, 2)}\n`;
}

function closedRecord(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const actual = Object.keys(value).sort(byText);
  const expected = [...keys].sort(byText);
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

function validDefinition(value: unknown): boolean {
  return closedRecord(value, ["id", "text", "recordedAt", "provenance"])
    && typeof value["id"] === "string"
    && /^revision[1-9][0-9]*$/.test(value["id"])
    && typeof value["text"] === "string"
    && typeof value["recordedAt"] === "string"
    && typeof value["provenance"] === "string";
}

function validCandidate(value: unknown, senseIds: ReadonlySet<string>): boolean {
  return closedRecord(value, ["senseId", "score", "evidence"])
    && typeof value["senseId"] === "string"
    && senseIds.has(value["senseId"])
    && typeof value["score"] === "number"
    && Number.isFinite(value["score"])
    && strings(value["evidence"]);
}

function validBindingRevision(value: unknown, senseIds: ReadonlySet<string>): boolean {
  if (!closedRecord(value, ["state", "senseId", "recordedAt", "provenance"])) return false;
  const state = value["state"];
  const senseId = value["senseId"];
  return (state === "unresolved" || state === "provisional" || state === "resolved")
    && (senseId === null || (typeof senseId === "string" && senseIds.has(senseId)))
    && typeof value["recordedAt"] === "string"
    && typeof value["provenance"] === "string";
}

export function parseFamilyCard(source: string): LexemeFamilyCard | null {
  const directiveLength = source.startsWith("#!renown/1.1\r\n")
    ? "#!renown/1.1\r\n".length
    : source.startsWith("#!renown/1.1\n")
      ? "#!renown/1.1\n".length
      : source === "#!renown/1.1"
        ? source.length
        : null;
  if (directiveLength === null) return null;
  const body = source.slice(directiveLength);
  try {
    const value: unknown = JSON.parse(body);
    if (!closedRecord(value, ["schema", "baseFamily", "familyAlgorithm", "forms", "senses", "bindings"])) return null;
    if (value["schema"] !== "renown-lexeme-family/1" || value["familyAlgorithm"] !== BASE_FAMILY_ALGORITHM) return null;
    const baseFamily = value["baseFamily"];
    if (typeof baseFamily !== "string" || !isRagNameForVersion(baseFamily, "renown/1.0")) return null;
    if (!Array.isArray(value["forms"]) || !Array.isArray(value["senses"]) || !Array.isArray(value["bindings"])) return null;

    const formIds = new Set<string>();
    const exactForms = new Set<string>();
    for (const form of value["forms"]) {
      if (!closedRecord(form, ["id", "exactName", "language", "script"])) return null;
      const id = form["id"];
      const exactName = form["exactName"];
      if (typeof id !== "string" || !/^form[1-9][0-9]*$/.test(id) || formIds.has(id)) return null;
      if (typeof exactName !== "string" || !isRagNameForVersion(exactName, "renown/1.1") || exactForms.has(exactName)) return null;
      if ((baseAsciiV1(exactName) as string) !== baseFamily) return null;
      if (!(form["language"] === null || typeof form["language"] === "string")) return null;
      if (!(form["script"] === null || typeof form["script"] === "string")) return null;
      formIds.add(id);
      exactForms.add(exactName);
    }

    const senseIds = new Set<string>();
    for (const sense of value["senses"]) {
      if (!closedRecord(sense, ["id", "definitions", "entityLinks", "propositionLinks"])) return null;
      const id = sense["id"];
      if (typeof id !== "string" || !/^sense[1-9][0-9]*$/.test(id) || senseIds.has(id)) return null;
      if (!Array.isArray(sense["definitions"]) || !sense["definitions"].every(validDefinition)) return null;
      const definitionIds = sense["definitions"].map((definition) => (definition as { readonly id: string }).id);
      if (new Set(definitionIds).size !== definitionIds.length) return null;
      if (!strings(sense["entityLinks"]) || !strings(sense["propositionLinks"])) return null;
      senseIds.add(id);
    }

    const bindingIds = new Set<string>();
    const occurrenceIds = new Set<string>();
    for (const binding of value["bindings"]) {
      if (!closedRecord(binding, ["id", "occurrenceId", "state", "senseId", "alternatives", "resolver", "evidence", "recordedAt", "provenance", "history"])) return null;
      const id = binding["id"];
      const occurrenceId = binding["occurrenceId"];
      const state = binding["state"];
      const senseId = binding["senseId"];
      if (typeof id !== "string" || !/^binding[1-9][0-9]*$/.test(id) || bindingIds.has(id)) return null;
      if (typeof occurrenceId !== "string" || occurrenceIds.has(occurrenceId)) return null;
      if (!(state === "unresolved" || state === "provisional" || state === "resolved")) return null;
      if (!(senseId === null || (typeof senseId === "string" && senseIds.has(senseId)))) return null;
      if (!Array.isArray(binding["alternatives"]) || !binding["alternatives"].every((candidate) => validCandidate(candidate, senseIds))) return null;
      const resolver = binding["resolver"];
      if (!(resolver === null || (closedRecord(resolver, ["id", "version"]) && typeof resolver["id"] === "string" && typeof resolver["version"] === "string"))) return null;
      if (!strings(binding["evidence"])) return null;
      if (!(binding["recordedAt"] === null || typeof binding["recordedAt"] === "string")) return null;
      const provenance = binding["provenance"];
      if (!closedRecord(provenance, ["corpusRoot", "documentPath", "occurrenceId"])) return null;
      if (typeof provenance["corpusRoot"] !== "string" || typeof provenance["documentPath"] !== "string" || provenance["occurrenceId"] !== occurrenceId) return null;
      if (!Array.isArray(binding["history"]) || !binding["history"].every((revision) => validBindingRevision(revision, senseIds))) return null;
      bindingIds.add(id);
      occurrenceIds.add(occurrenceId);
    }
    return value as unknown as LexemeFamilyCard;
  } catch {
    return null;
  }
}

function digest(bytes: string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function inside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/** Creates ordinary directories one component at a time and rejects every symlink. */
function containedDirectory(root: string, components: readonly string[]): string | null {
  let cursor = root;
  try {
    for (const component of components) {
      const next = join(cursor, component);
      if (!existsSync(next)) mkdirSync(next, { mode: 0o700 });
      const stat = lstatSync(next);
      if (stat.isSymbolicLink() || !stat.isDirectory()) return null;
      const resolved = realpathSync(next);
      if (!inside(root, resolved)) return null;
      cursor = resolved;
    }
    return cursor;
  } catch {
    return null;
  }
}

export interface FamilyMaterializationOptions {
  readonly corpusRoot: string;
  /** null means the target must not yet exist. */
  readonly expectedDigest: string | null;
  /** Optional semantic update already derived from the current physical/virtual card. */
  readonly card?: LexemeFamilyCard;
}

export type FamilyMaterializationOutcome =
  | {
      readonly ok: true;
      readonly materialized: boolean;
      readonly path: string | null;
      readonly digest: string | null;
      readonly card: LexemeFamilyCard;
    }
  | {
      readonly ok: false;
      readonly materialized: false;
      readonly path: string;
      readonly retryRecord: string | null;
      readonly message: string;
      readonly card: LexemeFamilyCard;
    };

export interface IndexedFamilyMaterializationReport {
  readonly examined: number;
  readonly materialized: readonly string[];
  readonly failures: readonly { readonly family: string; readonly message: string; readonly retryRecord: string | null }[];
}

function writeRetry(root: string, card: LexemeFamilyCard, target: string, message: string): string | null {
  try {
    const directory = containedDirectory(root, [".renown", "family-retries"]);
    if (directory === null) return null;
    const path = join(directory, `${card.baseFamily}-${Date.now()}-${randomBytes(4).toString("hex")}.json`);
    writeFileSync(
      path,
      `${JSON.stringify({ schema: "renown-family-retry/1", target, message, card }, null, 2)}\n`,
      { encoding: "utf8", mode: 0o600, flag: "wx" },
    );
    return path;
  } catch {
    return null;
  }
}

/**
 * Compare-and-swap materialization under an exclusive sibling lock, followed
 * by same-directory temporary-file rename. Failures are values, so indexing
 * and both query modes remain independent of the optional physical card.
 */
export function materializeFamilyCard(
  family: FamilyQueryEnvelope,
  options: FamilyMaterializationOptions,
): FamilyMaterializationOutcome {
  const root = realpathSync(options.corpusRoot);
  const directory = join(root, "lexemes");
  let resolvedDirectory = directory;
  if (existsSync(directory)) {
    const stat = lstatSync(directory);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error("family card directory must be an ordinary directory");
    resolvedDirectory = realpathSync(directory);
  }
  let target = join(resolvedDirectory, `${family.baseFamily}.rn`);
  if (!inside(root, target)) throw new Error("family card path escapes the corpus root");
  if (existsSync(target) && lstatSync(target).isSymbolicLink()) {
    throw new Error("family card target must not be a symbolic link");
  }

  let existing: LexemeFamilyCard | undefined;
  if (existsSync(target)) {
    const parsed = parseFamilyCard(readFileSync(target, "utf8"));
    if (parsed === null) {
      const empty = virtualFamily(family);
      return {
        ok: false,
        materialized: false,
        path: target,
        retryRecord: writeRetry(root, empty, target, "existing family card is malformed"),
        message: "existing family card is malformed",
        card: empty,
      };
    }
    existing = parsed;
  }
  const card = virtualFamily(family, options.card ?? existing);
  if (!familyNeedsMaterialization(card)) {
    return { ok: true, materialized: false, path: null, digest: null, card };
  }

  const writableDirectory = containedDirectory(root, ["lexemes"]);
  if (writableDirectory === null) {
    const message = "family card directory is unavailable or traverses a symbolic link";
    return {
      ok: false,
      materialized: false,
      path: target,
      retryRecord: writeRetry(root, card, target, message),
      message,
      card,
    };
  }
  resolvedDirectory = writableDirectory;
  target = join(resolvedDirectory, `${family.baseFamily}.rn`);
  const lock = join(resolvedDirectory, `.${family.baseFamily}.lock`);
  let lockFd: number | null = null;
  let temporary: string | null = null;
  try {
    lockFd = openSync(lock, "wx", 0o600);
    const before = existsSync(target) ? readFileSync(target, "utf8") : null;
    const actualDigest = before === null ? null : digest(before);
    const bytes = encodeFamilyCard(card);
    if (actualDigest !== options.expectedDigest) {
      if (before === bytes) {
        return { ok: true, materialized: true, path: target, digest: actualDigest, card };
      }
      throw new Error(`compare-and-swap failed: expected ${String(options.expectedDigest)}, found ${String(actualDigest)}`);
    }

    temporary = join(resolvedDirectory, `.${family.baseFamily}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`);
    const fd = openSync(temporary, "wx", 0o600);
    try {
      writeFileSync(fd, bytes);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temporary, target);
    temporary = null;
    return { ok: true, materialized: true, path: target, digest: digest(bytes), card };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    return {
      ok: false,
      materialized: false,
      path: target,
      retryRecord: writeRetry(root, card, target, message),
      message,
      card,
    };
  } finally {
    if (temporary !== null && existsSync(temporary)) unlinkSync(temporary);
    if (lockFd !== null) {
      closeSync(lockFd);
      if (existsSync(lock)) unlinkSync(lock);
    }
  }
}

/**
 * Best-effort post-index service used by the unified CLI. It is intentionally
 * outside `indexCorpus`: the index transaction and query surface succeed even
 * when optional source-card publication cannot.
 */
export function materializeIndexedFamilies(
  handle: IndexHandle,
  corpusRoot: string,
): IndexedFamilyMaterializationReport {
  const root = realpathSync(corpusRoot);
  const rows = handle.db
    .prepare(
      "SELECT DISTINCT o.base_family FROM occurrences o " +
        "JOIN corpora c ON c.corpus_id = o.corpus_id " +
        "WHERE c.root = ? AND o.family_algorithm = ? ORDER BY o.base_family",
    )
    .all(root, BASE_FAMILY_ALGORITHM);
  const materialized: string[] = [];
  const failures: { family: string; message: string; retryRecord: string | null }[] = [];

  for (const row of rows) {
    const family = String(row["base_family"]);
    const queried = queryFamily(handle, root, family);
    if (!queried.ok) {
      failures.push({ family, message: queried.errors.map((error) => `${error.code}: ${error.message}`).join("; "), retryRecord: null });
      continue;
    }
    const target = join(root, "lexemes", `${family}.rn`);
    let expectedDigest: string | null = null;
    try {
      if (existsSync(target)) expectedDigest = digest(readFileSync(target, "utf8"));
      const outcome = materializeFamilyCard(queried.family, { corpusRoot: root, expectedDigest });
      if (outcome.ok) {
        if (outcome.materialized && outcome.path !== null) materialized.push(outcome.path);
      } else {
        failures.push({ family, message: outcome.message, retryRecord: outcome.retryRecord });
      }
    } catch (cause) {
      failures.push({
        family,
        message: cause instanceof Error ? cause.message : String(cause),
        retryRecord: null,
      });
    }
  }

  return { examined: rows.length, materialized, failures };
}

export interface FamilySenseResolver {
  readonly id: string;
  readonly version: string;
  resolve(
    request: { readonly card: LexemeFamilyCard; readonly binding: SenseBinding },
    signal: AbortSignal,
  ): Promise<readonly SenseCandidate[]>;
}

export interface ResolveFamilyOptions {
  readonly policy?: "unresolved" | "best-guess";
  readonly timeoutMs?: number;
  readonly bindingIds?: readonly FamilyBindingId[];
  readonly now?: () => string;
}

function rankedCandidates(card: LexemeFamilyCard, candidates: readonly SenseCandidate[]): SenseCandidate[] | null {
  const valid = new Set(card.senses.map((sense) => sense.id));
  const ranked: SenseCandidate[] = [];
  for (const candidate of candidates) {
    if (!valid.has(candidate.senseId) || !Number.isFinite(candidate.score) || !strings(candidate.evidence)) return null;
    ranked.push({ ...candidate, evidence: [...candidate.evidence] });
  }
  return ranked.sort((a, b) => b.score - a.score || byText(a.senseId, b.senseId));
}

/**
 * The resolver runs only through this explicit/background API. Default policy
 * is unresolved; outage, timeout, empty candidates, and failure all return an
 * unresolved binding and never throw into parse/save/compile/index/query.
 */
export async function resolveFamilySenses(
  card: LexemeFamilyCard,
  resolver: FamilySenseResolver,
  options: ResolveFamilyOptions = {},
): Promise<LexemeFamilyCard> {
  if ((options.policy ?? "unresolved") !== "best-guess") return card;
  const selected = options.bindingIds === undefined ? null : new Set(options.bindingIds);
  const timeoutMs = options.timeoutMs ?? 5_000;
  const now = options.now ?? (() => new Date().toISOString());
  const bindings: SenseBinding[] = [];

  for (const binding of card.bindings) {
    if (binding.state === "resolved" || (selected !== null && !selected.has(binding.id))) {
      bindings.push(binding);
      continue;
    }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error("resolver timeout"));
        }, timeoutMs);
      });
      const ranked = rankedCandidates(
        card,
        await Promise.race([resolver.resolve({ card, binding }, controller.signal), timeout]),
      );
      const alternatives = ranked ?? [];
      const best = alternatives[0];
      bindings.push({
        ...binding,
        state: best === undefined ? "unresolved" : "provisional",
        senseId: best?.senseId ?? null,
        alternatives,
        resolver: { id: resolver.id, version: resolver.version },
        evidence: best?.evidence ?? [],
        recordedAt: now(),
      });
    } catch {
      bindings.push({
        ...binding,
        state: "unresolved",
        senseId: null,
        alternatives: [],
        resolver: { id: resolver.id, version: resolver.version },
        evidence: [],
        recordedAt: now(),
      });
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
  return { ...card, bindings };
}

/** Records a human resolution or later correction without touching source atoms. */
export function recordResolvedBinding(
  card: LexemeFamilyCard,
  bindingId: FamilyBindingId,
  senseId: FamilySenseId,
  provenance: string,
  recordedAt = new Date().toISOString(),
): LexemeFamilyCard {
  if (!card.senses.some((sense) => sense.id === senseId)) throw new Error(`unknown family sense ${senseId}`);
  let found = false;
  const bindings = card.bindings.map((binding): SenseBinding => {
    if (binding.id !== bindingId) return binding;
    found = true;
    const history: BindingRevision[] = [
      ...binding.history,
      {
        state: binding.state,
        senseId: binding.senseId,
        recordedAt: binding.recordedAt ?? recordedAt,
        provenance,
      },
    ];
    return {
      ...binding,
      state: "resolved",
      senseId,
      alternatives: binding.alternatives,
      resolver: null,
      evidence: binding.evidence,
      recordedAt,
      history,
    };
  });
  if (!found) throw new Error(`unknown family binding ${bindingId}`);
  return { ...card, bindings };
}
