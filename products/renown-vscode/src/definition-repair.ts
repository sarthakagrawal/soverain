import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";

import { isRagNameForVersion } from "../../../packages/renown-core/src/index.ts";
import { loadRegistryEnvironment, type RegistryEnvironment } from "../../../packages/renown-index/src/registry.ts";
import { readCard } from "../../../packages/renown-identity/src/cards.ts";
import {
  repositoryHumanIdentity,
  runSemanticWrite,
  validateAndAddLock,
  type SemanticFileWrite,
  type SemanticWriteFailureReason,
} from "./semantic-write.js";

export type CanonicalCardPath = string;

export interface RootOccurrenceIdentity {
  readonly documentId: string;
  readonly occurrenceId: string;
  readonly startByte: number;
  readonly endByte: number;
}

export type DefinitionStateKind = "missing-card" | "undefined" | "defined" | "blocked";

export interface DefinitionState {
  readonly kind: DefinitionStateKind;
  readonly cardPath: CanonicalCardPath;
  readonly activeVersion: number | null;
  readonly definition: string | null;
  readonly frozen: boolean;
  readonly reason: string | null;
}

export interface DefinitionObligation {
  readonly handle: string;
  readonly roots: readonly RootOccurrenceIdentity[];
  readonly state: DefinitionState;
}

export interface CanonicalDefinitionRequest {
  readonly handle: string;
  readonly kind?: string | null;
}

export interface DefinitionCardCreation {
  readonly handle: string;
  readonly cardPath: CanonicalCardPath;
}

export type BatchDefinitionRepairFailureReason = SemanticWriteFailureReason | "invalid-name" | "invalid-registry" | "conflict";

export interface BatchDefinitionRepairSuccess {
  readonly ok: true;
  readonly changed: boolean;
  readonly created: readonly DefinitionCardCreation[];
  readonly existing: readonly string[];
  readonly commit: string | null;
  readonly paths: readonly string[];
}

export interface BatchDefinitionRepairFailure {
  readonly ok: false;
  readonly reason: BatchDefinitionRepairFailureReason;
  readonly handles: readonly string[];
  readonly message: string;
}

export type BatchDefinitionRepairOutcome = BatchDefinitionRepairSuccess | BatchDefinitionRepairFailure;

interface RegistryShape {
  schemaVersion?: string;
  dimensions?: Record<string, unknown>;
  tags?: Record<string, unknown>;
  entities?: Record<string, { card: string; kind?: string }>;
  propositions?: Record<string, { card?: string | null }>;
  adapters?: Record<string, unknown>;
  poolPolicies?: Record<string, unknown>;
}

interface DefinitionRepairPlan {
  readonly registry: RegistryShape;
  readonly writes: readonly SemanticFileWrite[];
  readonly created: readonly DefinitionCardCreation[];
  readonly existing: readonly string[];
}

export type PreparedDefinitionWrites =
  | {
      readonly ok: true;
      readonly changed: boolean;
      readonly created: readonly DefinitionCardCreation[];
      readonly existing: readonly string[];
      readonly writes: readonly { readonly path: string; readonly contents: string; readonly beforeSha256: string | null }[];
    }
  | BatchDefinitionRepairFailure;

export interface EnsureCanonicalDefinitionOptions {
  readonly operation?: string;
  readonly subject?: string;
  readonly metadata?: Readonly<Record<string, string | number | boolean | null>>;
  readonly additionalWrites?: readonly SemanticFileWrite[];
  /**
   * Explicit meanings to publish while a missing canonical card is created.
   * Automatic registration deliberately omits this map and therefore keeps
   * producing the literal-undefined placeholder.
   */
  readonly initialDefinitions?: Readonly<Record<string, string>>;
}

function placeholder(handle: string): string {
  return `#!renown/1.1\n# ${handle}\n\nCurrent definition:\n\nundefined\n`;
}

function firstDefinition(handle: string, definitionText: string): string {
  return `#!renown/1.1\n# ${handle}\n\nCurrent definition:\n\n{<${definitionText} ^def-v1(active)>}\n`;
}

function isPlaceholder(source: string, handle: string): boolean {
  return source === placeholder(handle) || source === `# ${handle}\n\nCurrent definition:\n\nundefined\n`;
}

function isSafeCardPath(path: string): boolean {
  return path.length > 0
    && !isAbsolute(path)
    && !path.includes("\\")
    && path.split("/").every((part) => part.length > 0 && part !== "." && part !== "..");
}

function declarationPath(environment: RegistryEnvironment, handle: string): string | null {
  return environment.entities.get(handle as never)?.card
    ?? environment.propositions.get(handle as never)?.card
    ?? null;
}

export function canonicalCardPath(environment: RegistryEnvironment, handle: string): CanonicalCardPath {
  return declarationPath(environment, handle) ?? `entities/${handle}.rn`;
}

export function definitionStateFor(
  corpusRoot: string,
  handle: string,
  environment: RegistryEnvironment,
): DefinitionState {
  const declaredPath = declarationPath(environment, handle);
  const cardPath = declaredPath ?? `entities/${handle}.rn`;
  if (!isSafeCardPath(cardPath)) {
    return { kind: "blocked", cardPath, activeVersion: null, definition: null, frozen: false, reason: "the canonical card path is unsafe" };
  }
  const absolute = join(corpusRoot, cardPath);
  if (!existsSync(absolute)) {
    return { kind: "missing-card", cardPath, activeVersion: null, definition: null, frozen: false, reason: null };
  }
  let source: string;
  try {
    source = readFileSync(absolute, "utf8");
  } catch (error) {
    return { kind: "blocked", cardPath, activeVersion: null, definition: null, frozen: false, reason: `the canonical card is unreadable (${error instanceof Error ? error.message : String(error)})` };
  }
  if (declaredPath === null) {
    return {
      kind: "blocked",
      cardPath,
      activeVersion: null,
      definition: null,
      frozen: false,
      reason: `an undeclared file already exists at "${cardPath}"`,
    };
  }
  if (isPlaceholder(source, handle)) {
    return { kind: "undefined", cardPath, activeVersion: null, definition: null, frozen: false, reason: null };
  }
  const outcome = readCard(source, cardPath, handle as never, environment);
  if (!outcome.ok) {
    return {
      kind: "blocked",
      cardPath,
      activeVersion: null,
      definition: null,
      frozen: false,
      reason: outcome.findings.map((finding) => finding.message).join("; ") || "the canonical card is invalid",
    };
  }
  const active = outcome.card.versions.find((version) => version.active) ?? null;
  if (outcome.card.frozen) {
    return {
      kind: "blocked",
      cardPath,
      activeVersion: active?.n ?? null,
      definition: active?.text ?? null,
      frozen: true,
      reason: "the canonical identity is frozen",
    };
  }
  if (active === null) {
    return {
      kind: "blocked",
      cardPath,
      activeVersion: null,
      definition: null,
      frozen: false,
      reason: "the canonical card has no active definition",
    };
  }
  return {
    kind: "defined",
    cardPath,
    activeVersion: active.n,
    definition: active.text,
    frozen: false,
    reason: null,
  };
}

function failure(
  reason: BatchDefinitionRepairFailureReason,
  handles: readonly string[],
  message: string,
): BatchDefinitionRepairFailure {
  return { ok: false, reason, handles: [...new Set(handles)].sort(), message };
}

function readRegistry(corpusRoot: string): { readonly ok: true; readonly registry: RegistryShape; readonly source: string } | BatchDefinitionRepairFailure {
  const path = join(corpusRoot, "renown-registry.json");
  if (!existsSync(path)) {
    const registry = { schemaVersion: "renown/registry@2", dimensions: {}, tags: {} };
    return { ok: true, registry, source: `${JSON.stringify(registry, null, 2)}\n` };
  }
  try {
    const source = readFileSync(path, "utf8");
    const parsed = JSON.parse(source) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return failure("invalid-registry", [], `Renown: "${path}" must contain a JSON object.`);
    }
    const loaded = loadRegistryEnvironment(corpusRoot, process.env);
    if (!loaded.ok) return failure("invalid-registry", [], `Renown: "${path}" is not a valid registry.`);
    return { ok: true, registry: parsed as RegistryShape, source };
  } catch (error) {
    return failure("invalid-registry", [], `Renown: could not read "${path}" (${error instanceof Error ? error.message : String(error)}).`);
  }
}

function formattedPropertyValue(value: unknown): string {
  return JSON.stringify(value, null, 2).replace(/\n/g, "\n  ");
}

/** Replaces one top-level JSON value without reserializing unrelated fields. */
function setTopLevelProperty(source: string, key: string, value: unknown): string {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = 0; index < source.length; index++) {
    const char = source[index]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      if (depth !== 1) { inString = true; continue; }
      let end = index + 1;
      let stringEscaped = false;
      for (; end < source.length; end++) {
        const held = source[end]!;
        if (stringEscaped) stringEscaped = false;
        else if (held === "\\") stringEscaped = true;
        else if (held === '"') break;
      }
      let decoded: string;
      try { decoded = JSON.parse(source.slice(index, end + 1)) as string; } catch { decoded = ""; }
      let colon = end + 1;
      while (/\s/.test(source[colon] ?? "")) colon++;
      if (decoded !== key || source[colon] !== ":") { index = end; continue; }
      let start = colon + 1;
      while (/\s/.test(source[start] ?? "")) start++;
      let cursor = start;
      let valueDepth = 0;
      let valueString = false;
      let valueEscaped = false;
      for (; cursor < source.length; cursor++) {
        const held = source[cursor]!;
        if (valueString) {
          if (valueEscaped) valueEscaped = false;
          else if (held === "\\") valueEscaped = true;
          else if (held === '"') valueString = false;
          continue;
        }
        if (held === '"') valueString = true;
        else if (held === "{" || held === "[") valueDepth++;
        else if (held === "}" || held === "]") {
          if (valueDepth === 0) break;
          valueDepth--;
        } else if (held === "," && valueDepth === 0) break;
      }
      return `${source.slice(0, start)}${formattedPropertyValue(value)}${source.slice(cursor)}`;
    }
    if (char === "{") depth++;
    else if (char === "}") depth--;
  }
  const closing = source.lastIndexOf("}");
  if (closing === -1) return source;
  const before = source.slice(0, closing).trimEnd();
  const comma = before.endsWith("{") ? "" : ",";
  return `${before}${comma}\n  ${JSON.stringify(key)}: ${formattedPropertyValue(value)}\n${source.slice(closing)}`;
}

function git(corpusRoot: string, args: readonly string[]): ReturnType<typeof spawnSync> {
  return spawnSync("git", ["-C", corpusRoot, ...args], { encoding: "utf8" });
}

function preflightWriteTargets(corpusRoot: string, writes: readonly SemanticFileWrite[]): BatchDefinitionRepairFailure | null {
  if (git(corpusRoot, ["rev-parse", "--show-toplevel"]).status !== 0) {
    return failure("not-repository", [], `Renown: "${corpusRoot}" is not inside a Git repository.`);
  }
  if (repositoryHumanIdentity(corpusRoot) === null) {
    return failure("missing-identity", [], "Renown: configure repository-local Git user.name and user.email before creating definition cards.");
  }
  const paths = [...new Set([...writes.map((write) => write.path), ".renown/lock.json"])];
  for (const path of paths) {
    const absolute = join(corpusRoot, path);
    if (existsSync(absolute) && git(corpusRoot, ["ls-files", "--error-unmatch", "--", path]).status !== 0) {
      return failure("dirty-target", [], `Renown: semantic target "${path}" is untracked; it will not be overwritten.`);
    }
    if (git(corpusRoot, ["diff", "--cached", "--quiet", "--", path]).status !== 0
      || (existsSync(absolute) && git(corpusRoot, ["diff", "--quiet", "--", path]).status !== 0)) {
      return failure("dirty-target", [], `Renown: semantic target "${path}" has staged or working-tree edits; commit or restore it first.`);
    }
  }
  return null;
}

function buildPlan(
  corpusRoot: string,
  requests: readonly CanonicalDefinitionRequest[],
  additionalWrites: readonly SemanticFileWrite[],
  initialDefinitions: Readonly<Record<string, string>>,
): DefinitionRepairPlan | BatchDefinitionRepairFailure {
  const unique = new Map<string, CanonicalDefinitionRequest>();
  for (const request of requests) unique.set(request.handle, request);
  const invalid = [...unique.keys()]
    .filter((handle) => !isRagNameForVersion(handle, "renown/1.1"))
    .sort();
  if (invalid.length > 0) return failure("invalid-name", invalid, `Renown: invalid rag name(s): ${invalid.join(", ")}.`);

  const read = readRegistry(corpusRoot);
  if (!read.ok) return read;
  const registry = read.registry;
  const originalRegistrySource = read.source;
  const currentEnvironment = existsSync(join(corpusRoot, "renown-registry.json"))
    ? loadRegistryEnvironment(corpusRoot, process.env)
    : null;
  if (currentEnvironment !== null && !currentEnvironment.ok) {
    return failure("invalid-registry", [...unique.keys()], "Renown: the current registry cannot be used to validate canonical cards.");
  }
  const entities = { ...(registry.entities ?? {}) };
  const propositions = { ...(registry.propositions ?? {}) };
  const writes: SemanticFileWrite[] = [];
  const created: DefinitionCardCreation[] = [];
  const existing: string[] = [];
  let registryChanged = false;
  let entitiesChanged = false;
  let propositionsChanged = false;
  const ownerByPath = new Map<string, string>();
  for (const [owner, declaration] of Object.entries(entities)) {
    const prior = ownerByPath.get(declaration.card);
    if (prior !== undefined && prior !== owner) {
      return failure("conflict", [prior, owner], `Renown: ^${prior} and ^${owner} resolve to the same card path "${declaration.card}".`);
    }
    ownerByPath.set(declaration.card, owner);
  }
  for (const [owner, declaration] of Object.entries(propositions)) {
    if (typeof declaration.card !== "string") continue;
    const prior = ownerByPath.get(declaration.card);
    if (prior !== undefined && prior !== owner) {
      return failure("conflict", [prior, owner], `Renown: ^${prior} and ^${owner} resolve to the same card path "${declaration.card}".`);
    }
    ownerByPath.set(declaration.card, owner);
  }

  for (const request of [...unique.values()].sort((a, b) => a.handle.localeCompare(b.handle))) {
    const handle = request.handle;
    if (handle in entities && handle in propositions) {
      return failure("conflict", [handle], `Renown: ^${handle} is declared as both an entity and a proposition.`);
    }
    const entity = entities[handle];
    const proposition = propositions[handle];
    const alreadyDeclared = entity !== undefined || proposition !== undefined;
    const cardPath = entity?.card ?? proposition?.card ?? `entities/${handle}.rn`;
    if (!isSafeCardPath(cardPath)) return failure("conflict", [handle], `Renown: ^${handle} has unsafe canonical card path "${cardPath}".`);
    const priorOwner = ownerByPath.get(cardPath);
    if (priorOwner !== undefined && priorOwner !== handle) {
      return failure("conflict", [priorOwner, handle], `Renown: ^${priorOwner} and ^${handle} resolve to the same card path "${cardPath}".`);
    }
    ownerByPath.set(cardPath, handle);

    if (entity === undefined && proposition === undefined) {
      if (handle.startsWith("prop_")) propositions[handle] = { card: cardPath };
      else entities[handle] = request.kind === undefined || request.kind === null ? { card: cardPath } : { card: cardPath, kind: request.kind };
      registryChanged = true;
      if (handle.startsWith("prop_")) propositionsChanged = true;
      else entitiesChanged = true;
    } else if (proposition !== undefined && (proposition.card === undefined || proposition.card === null)) {
      propositions[handle] = { ...proposition, card: cardPath };
      registryChanged = true;
      propositionsChanged = true;
    }

    const absolute = join(corpusRoot, cardPath);
    if (existsSync(absolute)) {
      if (!alreadyDeclared || (proposition !== undefined && (proposition.card === undefined || proposition.card === null))) {
        return failure("conflict", [handle], `Renown: ^${handle} was not registered because "${cardPath}" already exists and cannot be silently adopted.`);
      }
      const source = readFileSync(absolute, "utf8");
      if (!isPlaceholder(source, handle)) {
        const environment = currentEnvironment !== null && currentEnvironment.ok ? currentEnvironment.environment : null;
        const card = environment === null ? null : readCard(source, cardPath, handle as never, environment);
        if (card === null || !card.ok) {
          return failure("conflict", [handle], `Renown: ^${handle} has an invalid canonical card at "${cardPath}".`);
        }
      }
      existing.push(handle);
      continue;
    }
    const definitionText = initialDefinitions[handle];
    writes.push({
      path: cardPath,
      contents: definitionText === undefined ? placeholder(handle) : firstDefinition(handle, definitionText),
      role: "card",
    });
    created.push({ handle, cardPath });
  }

  const nextRegistry: RegistryShape = {
    ...registry,
    schemaVersion: registry.schemaVersion ?? "renown/registry@2",
    dimensions: registry.dimensions ?? {},
    tags: registry.tags ?? {},
    ...(Object.keys(entities).length > 0 ? { entities } : {}),
    ...(Object.keys(propositions).length > 0 ? { propositions } : {}),
  };
  if (registryChanged) {
    let registrySource = originalRegistrySource;
    if (entitiesChanged) registrySource = setTopLevelProperty(registrySource, "entities", entities);
    if (propositionsChanged) registrySource = setTopLevelProperty(registrySource, "propositions", propositions);
    writes.push({ path: "renown-registry.json", contents: registrySource.endsWith("\n") ? registrySource : `${registrySource}\n`, role: "registry" });
  }
  for (const extra of additionalWrites) {
    if (writes.some((write) => write.path === extra.path)) {
      const owners = created.filter((entry) => entry.cardPath === extra.path).map((entry) => entry.handle);
      return failure("conflict", owners, `Renown: semantic target "${extra.path}" was requested twice.`);
    }
    writes.push(extra);
  }
  return { registry: nextRegistry, writes, created, existing };
}

export function preflightCanonicalDefinitionCards(
  corpusRoot: string,
  requests: readonly CanonicalDefinitionRequest[],
): BatchDefinitionRepairOutcome {
  const plan = buildPlan(corpusRoot, requests, [], {});
  if (!("writes" in plan)) return plan;
  if (plan.writes.length === 0) {
    return { ok: true, changed: false, created: plan.created, existing: plan.existing, commit: null, paths: [] };
  }
  const blocked = preflightWriteTargets(corpusRoot, plan.writes);
  if (blocked !== null) {
    const handles = blocked.handles.length > 0 ? blocked.handles : plan.created.map((entry) => entry.handle);
    return { ...blocked, handles };
  }
  return { ok: true, changed: true, created: plan.created, existing: plan.existing, commit: null, paths: plan.writes.map((write) => write.path) };
}

/**
 * Prepares validated registry/card/lock bytes for a containing `.rnd`
 * publication. It performs no write; each target hash becomes a CAS condition
 * consumed by the host-neutral revision transaction.
 */
export function prepareCanonicalDefinitionCards(
  corpusRoot: string,
  requests: readonly CanonicalDefinitionRequest[],
): PreparedDefinitionWrites {
  const plan = buildPlan(corpusRoot, requests, [], {});
  if (!("writes" in plan)) return plan;
  if (plan.writes.length === 0) return { ok: true, changed: false, created: plan.created, existing: plan.existing, writes: [] };
  const blocked = preflightWriteTargets(corpusRoot, plan.writes);
  if (blocked !== null) {
    const handles = blocked.handles.length > 0 ? blocked.handles : plan.created.map((entry) => entry.handle);
    return { ...blocked, handles };
  }
  const validated = validateAndAddLock(corpusRoot, plan.writes);
  if (!validated.ok) return failure(validated.reason, requests.map((request) => request.handle), validated.message);
  return {
    ok: true,
    changed: true,
    created: plan.created,
    existing: plan.existing,
    writes: validated.writes.map((write) => {
      const absolute = join(corpusRoot, write.path);
      const before = existsSync(absolute) ? readFileSync(absolute) : null;
      return { path: write.path, contents: write.contents, beforeSha256: before === null ? null : createHash("sha256").update(before).digest("hex") };
    }),
  };
}

/** Creates every owed canonical card, registry mapping, and lock in one semantic commit. */
export function ensureCanonicalDefinitionCards(
  corpusRoot: string,
  requests: readonly CanonicalDefinitionRequest[],
  options: EnsureCanonicalDefinitionOptions = {},
): BatchDefinitionRepairOutcome {
  const additionalWrites = options.additionalWrites ?? [];
  const plan = buildPlan(corpusRoot, requests, additionalWrites, options.initialDefinitions ?? {});
  if (!("writes" in plan)) return plan;
  if (plan.writes.length === 0) {
    return { ok: true, changed: false, created: plan.created, existing: plan.existing, commit: null, paths: [] };
  }
  const preflight = preflightWriteTargets(corpusRoot, plan.writes);
  if (preflight !== null) {
    const handles = preflight.handles.length > 0 ? preflight.handles : plan.created.map((entry) => entry.handle);
    return { ...preflight, handles };
  }
  const handles = [...new Set(requests.map((request) => request.handle))].sort();
  const outcome = runSemanticWrite(corpusRoot, {
    operation: options.operation ?? "ensure-canonical-definition-cards",
    subject: options.subject ?? `chore(renown): create ${plan.created.length === 1 ? plan.created[0]!.handle : `${String(plan.created.length)} definition cards`}`,
    writes: plan.writes,
    metadata: { handles: handles.join(","), ...(options.metadata ?? {}) },
  });
  if (!outcome.ok) return failure(outcome.reason, handles, outcome.message);
  return {
    ok: true,
    changed: true,
    created: plan.created,
    existing: plan.existing,
    commit: outcome.commit,
    paths: outcome.paths,
  };
}
