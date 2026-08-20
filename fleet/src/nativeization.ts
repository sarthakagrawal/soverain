import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type } from "arktype";
import { markdownProfile, parseDocument, type DocumentId } from "../../packages/renown-core/src/index.ts";
import { RndEngine } from "../../packages/renown-rnd/src/index.ts";

export const CONSUMER_PRIORITY = [
  "darksight",
  "wholenest-studio-browser",
  "shore",
  "shellvibes",
  "breel",
  "athena",
  "salt-anglers",
  "bshown",
  "rough-harbors",
  "rsg",
  "press",
] as const;

export type ConsumerId = (typeof CONSUMER_PRIORITY)[number];
export type NativeOwner = "renown" | "writ" | "harkness" | "sprint" | "memore" | "fleet" | "record-provenance";
export type NativeizationDisposition =
  | "native-soverain-capability"
  | "temporary-consumer-adapter"
  | "consumer-domain"
  | "external-tool-protocol";
export type NativeizationState =
  | "identified"
  | "characterized"
  | "native-ready"
  | "migrated"
  | "removed"
  | "blocked-governance";

export interface ConsumerOutcomeV1 {
  readonly schema: "fleet/consumer-outcome@1";
  readonly outcomeId: string;
  readonly consumerId: ConsumerId;
  readonly priority: number;
  readonly repository: string;
  readonly goal: string;
  readonly acceptanceCommands: readonly string[];
  readonly requiredCandidates: readonly string[];
}

export interface NativeizationCandidateV1 {
  readonly schema: "fleet/nativeization-candidate@1";
  readonly candidateId: string;
  readonly consumerId: ConsumerId;
  readonly behavior: string;
  readonly sourcePaths: readonly string[];
  readonly characterizationTests: readonly string[];
  readonly owner: NativeOwner;
  readonly disposition: NativeizationDisposition;
  readonly nativeBoundary: string;
  readonly retainedBehavior: string;
  readonly migrationCriterion: string;
  readonly deletionCriterion: string;
  readonly dependencies: readonly string[];
  readonly state: NativeizationState;
}

export interface CapabilityDemandV1 {
  readonly schema: "fleet/capability-demand@1";
  readonly demandId: string;
  readonly outcomeId: string;
  readonly candidateId: string;
  readonly consumerId: ConsumerId;
  readonly owner: NativeOwner;
  readonly nativeBoundary: string;
  readonly failingFixture: string;
  readonly prohibition: string;
  readonly acceptanceCommand: string;
  readonly consumerOutcomeDigest: string;
  readonly capabilityDemandDigest: string;
}

export interface MigrationParityReceiptV1 {
  readonly schema: "fleet/migration-parity-receipt@1";
  readonly receiptId: string;
  readonly candidateId: string;
  readonly consumerId: ConsumerId;
  readonly consumerOutcomeDigest: string;
  readonly capabilityDemandDigest: string;
  readonly stackTreeDigest: string;
  readonly consumerTreeDigest: string;
  readonly oldImplementationDigest: string;
  readonly nativeImplementationDigest: string;
  readonly fixtureDigests: readonly string[];
  readonly oldResultDigest: string;
  readonly nativeResultDigest: string;
  readonly removedPaths: readonly string[];
  readonly negativeScanPassed: boolean;
  readonly observedAt: string;
  readonly result: "pass" | "fail";
}

export interface CompatibilityReceiptV2 {
  readonly schema: "fleet/compatibility-receipt@2";
  readonly receiptId: string;
  readonly outcomeId: string;
  readonly consumerId: ConsumerId;
  readonly consumerOutcomeDigest: string;
  readonly capabilityDemandDigests: readonly string[];
  readonly consumerCommitDigest: string;
  readonly consumerTreeDigest: string;
  readonly stackCommitDigest: string;
  readonly stackTreeDigest: string;
  readonly projectionDigests: readonly string[];
  readonly commandDigests: readonly string[];
  readonly artifactDigests: readonly string[];
  readonly migrationParityReceiptDigests: readonly string[];
  readonly observedAt: string;
  readonly result: "pass" | "fail";
}

export interface NativeizationCensus {
  readonly schema: "fleet/nativeization-census@1";
  readonly outcomes: readonly ConsumerOutcomeV1[];
  readonly candidates: readonly NativeizationCandidateV1[];
  readonly digest: string;
}

export interface ConsumerNativeizationStatus {
  readonly consumerId: ConsumerId;
  readonly priority: number;
  readonly outcomeId: string;
  readonly featureReady: boolean;
  readonly blockers: readonly string[];
}

export type NativeizationWorkItem =
  | {
      readonly kind: "nativeization";
      readonly phase: "characterize-consumer" | "implement-soverain" | "governance-approval" | "migrate-consumer" | "delete-local";
      readonly mutates: "consumer" | "soverain" | "none";
      readonly consumerId: ConsumerId;
      readonly outcomeId: string;
      readonly candidateId: string;
      readonly owner: NativeOwner;
    }
  | {
      readonly kind: "consumer-outcome";
      readonly phase: "ship-consumer-outcome";
      readonly mutates: "consumer";
      readonly consumerId: ConsumerId;
      readonly outcomeId: string;
    }
  | {
      readonly kind: "consumer-census";
      readonly phase: "characterize-consumer";
      readonly mutates: "consumer";
      readonly consumerId: ConsumerId;
      readonly outcomeId: string;
    };

const consumerSchema = type("'darksight'|'wholenest-studio-browser'|'shore'|'shellvibes'|'breel'|'athena'|'salt-anglers'|'bshown'|'rough-harbors'|'rsg'|'press'");
const ownerSchema = type("'renown'|'writ'|'harkness'|'sprint'|'memore'|'fleet'|'record-provenance'");
const dispositionSchema = type("'native-soverain-capability'|'temporary-consumer-adapter'|'consumer-domain'|'external-tool-protocol'");
const stateSchema = type("'identified'|'characterized'|'native-ready'|'migrated'|'removed'|'blocked-governance'");

const outcomeSchema = type({
  "+": "reject",
  schema: "'fleet/consumer-outcome@1'",
  outcomeId: "string",
  consumerId: consumerSchema,
  priority: "number.integer >= 1",
  repository: "string",
  goal: "string",
  acceptanceCommands: "string[]",
  requiredCandidates: "string[]",
});

const candidateSchema = type({
  "+": "reject",
  schema: "'fleet/nativeization-candidate@1'",
  candidateId: "string",
  consumerId: consumerSchema,
  behavior: "string",
  sourcePaths: "string[]",
  characterizationTests: "string[]",
  owner: ownerSchema,
  disposition: dispositionSchema,
  nativeBoundary: "string",
  retainedBehavior: "string",
  migrationCriterion: "string",
  deletionCriterion: "string",
  dependencies: "string[]",
  state: stateSchema,
});

const capabilityDemandSchema = type({
  "+": "reject",
  schema: "'fleet/capability-demand@1'",
  demandId: "string",
  outcomeId: "string",
  candidateId: "string",
  consumerId: consumerSchema,
  owner: ownerSchema,
  nativeBoundary: "string",
  failingFixture: "string",
  prohibition: "string",
  acceptanceCommand: "string",
  consumerOutcomeDigest: "string",
  capabilityDemandDigest: "string",
});

const migrationParityReceiptSchema = type({
  "+": "reject",
  schema: "'fleet/migration-parity-receipt@1'",
  receiptId: "string",
  candidateId: "string",
  consumerId: consumerSchema,
  consumerOutcomeDigest: "string",
  capabilityDemandDigest: "string",
  stackTreeDigest: "string",
  consumerTreeDigest: "string",
  oldImplementationDigest: "string",
  nativeImplementationDigest: "string",
  fixtureDigests: "string[]",
  oldResultDigest: "string",
  nativeResultDigest: "string",
  removedPaths: "string[]",
  negativeScanPassed: "boolean",
  observedAt: "string",
  result: "'pass'|'fail'",
});

const compatibilityReceiptSchema = type({
  "+": "reject",
  schema: "'fleet/compatibility-receipt@2'",
  receiptId: "string",
  outcomeId: "string",
  consumerId: consumerSchema,
  consumerOutcomeDigest: "string",
  capabilityDemandDigests: "string[]",
  consumerCommitDigest: "string",
  consumerTreeDigest: "string",
  stackCommitDigest: "string",
  stackTreeDigest: "string",
  projectionDigests: "string[]",
  commandDigests: "string[]",
  artifactDigests: "string[]",
  migrationParityReceiptDigests: "string[]",
  observedAt: "string",
  result: "'pass'|'fail'",
});

const OUTCOME_FIELDS = [
  "record",
  "schema",
  "outcomeId",
  "consumerId",
  "priority",
  "repository",
  "goal",
  "acceptanceCommands",
  "requiredCandidates",
] as const;

const CANDIDATE_FIELDS = [
  "record",
  "schema",
  "candidateId",
  "consumerId",
  "behavior",
  "sourcePaths",
  "characterizationTests",
  "owner",
  "disposition",
  "nativeBoundary",
  "retainedBehavior",
  "migrationCriterion",
  "deletionCriterion",
  "dependencies",
  "state",
] as const;

const DEMAND_FIELDS = [
  "record",
  "schema",
  "demandId",
  "outcomeId",
  "candidateId",
  "consumerId",
  "owner",
  "nativeBoundary",
  "failingFixture",
  "prohibition",
  "acceptanceCommand",
  "consumerOutcomeDigest",
  "capabilityDemandDigest",
] as const;

const SHA256 = /^[0-9a-f]{64}$/u;
const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/u;
const SAFE_ID = /^[a-z0-9][a-z0-9._-]*$/u;

function nonEmpty(value: string, label: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) throw new Error(`${label} must not be empty.`);
  return trimmed;
}

function nonEmptyList(values: readonly string[], label: string): void {
  if (values.length === 0) throw new Error(`${label} must not be empty.`);
  for (const [index, value] of values.entries()) nonEmpty(value, `${label}[${index}]`);
}

function assertSafeId(value: string, label: string): void {
  if (!SAFE_ID.test(value)) throw new Error(`${label} must be a lowercase stable identifier: ${value}`);
}

function assertDigest(value: string, label: string): void {
  if (!SHA256.test(value)) throw new Error(`${label} must be a lowercase sha256 digest.`);
}

function assertUtc(value: string, label: string): void {
  if (!UTC.test(value) || Number.isNaN(Date.parse(value))) throw new Error(`${label} must be an ISO UTC timestamp.`);
}

function assertRelativeEvidencePath(value: string, label: string): void {
  nonEmpty(value, label);
  if (value.startsWith("/") || value.includes("\\") || value.split("/").includes("..")) {
    throw new Error(`${label} must be a repository-relative evidence path: ${value}`);
  }
}

function validated<T>(schema: { (input: unknown): unknown }, input: unknown, label: string): T {
  const result = schema(input);
  if (result instanceof type.errors) throw new Error(`${label} is invalid: ${result.summary}`);
  return result as T;
}

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, stableValue(item)]),
    );
  }
  return value;
}

export function canonicalJson(value: unknown): string {
  return `${JSON.stringify(stableValue(value))}\n`;
}

export function sha256(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

export function consumerOutcomeDigest(outcome: ConsumerOutcomeV1): string {
  return sha256(canonicalJson(outcome));
}

function splitList(value: string, label: string): readonly string[] {
  if (value === "none") return [];
  const values = value.split(" | ").map((item) => item.trim());
  if (values.some((item) => item.length === 0)) throw new Error(`${label} contains an empty list item.`);
  return values;
}

function exactFields(record: ReadonlyMap<string, string>, expected: readonly string[], label: string): void {
  const expectedSet = new Set(expected);
  for (const field of record.keys()) {
    if (!expectedSet.has(field)) throw new Error(`${label} has unknown field ${field}.`);
  }
  for (const field of expected) {
    if (!record.has(field)) throw new Error(`${label} is missing field ${field}.`);
  }
}

function sequenceRecords(source: string): readonly ReadonlyMap<string, string>[] {
  const parsed = parseDocument(source, {
    documentId: "fleet/nativeization/nativeization-census.rn" as DocumentId,
    profile: markdownProfile,
  });
  if (!parsed.ok) {
    throw new Error(`nativeization census is not valid Renown: ${parsed.diagnostics.map((item) => `${item.code} ${item.message}`).join("; ")}`);
  }

  const matches = [...source.matchAll(/\{<([\s\S]*?)>\}\s*/gu)];
  const starts = source.match(/\{</gu)?.length ?? 0;
  if (matches.length === 0 || matches.length !== starts) throw new Error("nativeization census contains an unclosed or nested Renown sequence.");

  return matches.map((match, index) => {
    const body = match[1];
    if (body === undefined) throw new Error(`nativeization census record ${index + 1} is empty.`);
    const fields = new Map<string, string>();
    for (const rawLine of body.split(/\r?\n/u)) {
      const line = rawLine.trim();
      if (line.length === 0 || line.startsWith("^")) continue;
      const separator = line.indexOf(":");
      if (separator <= 0) throw new Error(`nativeization census record ${index + 1} has a malformed line: ${line}`);
      const key = line.slice(0, separator).trim();
      const value = line.slice(separator + 1).trim();
      if (fields.has(key)) throw new Error(`nativeization census record ${index + 1} repeats field ${key}.`);
      fields.set(key, nonEmpty(value, `nativeization census record ${index + 1}.${key}`));
    }
    return fields;
  });
}

function parseOutcome(record: ReadonlyMap<string, string>, index: number): ConsumerOutcomeV1 {
  const label = `consumer outcome record ${index + 1}`;
  exactFields(record, OUTCOME_FIELDS, label);
  const acceptanceCommands = splitList(record.get("acceptanceCommands") as string, `${label}.acceptanceCommands`);
  const requiredCandidates = splitList(record.get("requiredCandidates") as string, `${label}.requiredCandidates`);
  if ((acceptanceCommands.length === 0) !== (requiredCandidates.length === 0)) {
    throw new Error(`${label} must pair acceptanceCommands: none with requiredCandidates: none.`);
  }
  const outcome = validated<ConsumerOutcomeV1>(outcomeSchema, {
    schema: record.get("schema"),
    outcomeId: record.get("outcomeId"),
    consumerId: record.get("consumerId"),
    priority: Number(record.get("priority")),
    repository: record.get("repository"),
    goal: record.get("goal"),
    acceptanceCommands,
    requiredCandidates,
  }, label);
  assertSafeId(outcome.outcomeId, `${label}.outcomeId`);
  nonEmpty(outcome.repository, `${label}.repository`);
  nonEmpty(outcome.goal, `${label}.goal`);
  if (outcome.acceptanceCommands.length > 0) nonEmptyList(outcome.acceptanceCommands, `${label}.acceptanceCommands`);
  if (outcome.requiredCandidates.length > 0) nonEmptyList(outcome.requiredCandidates, `${label}.requiredCandidates`);
  return outcome;
}

function parseCandidate(record: ReadonlyMap<string, string>, index: number): NativeizationCandidateV1 {
  const label = `nativeization candidate record ${index + 1}`;
  exactFields(record, CANDIDATE_FIELDS, label);
  const candidate = validated<NativeizationCandidateV1>(candidateSchema, {
    schema: record.get("schema"),
    candidateId: record.get("candidateId"),
    consumerId: record.get("consumerId"),
    behavior: record.get("behavior"),
    sourcePaths: splitList(record.get("sourcePaths") as string, `${label}.sourcePaths`),
    characterizationTests: splitList(record.get("characterizationTests") as string, `${label}.characterizationTests`),
    owner: record.get("owner"),
    disposition: record.get("disposition"),
    nativeBoundary: record.get("nativeBoundary"),
    retainedBehavior: record.get("retainedBehavior"),
    migrationCriterion: record.get("migrationCriterion"),
    deletionCriterion: record.get("deletionCriterion"),
    dependencies: splitList(record.get("dependencies") as string, `${label}.dependencies`),
    state: record.get("state"),
  }, label);
  assertSafeId(candidate.candidateId, `${label}.candidateId`);
  nonEmpty(candidate.behavior, `${label}.behavior`);
  nonEmpty(candidate.nativeBoundary, `${label}.nativeBoundary`);
  nonEmpty(candidate.retainedBehavior, `${label}.retainedBehavior`);
  nonEmpty(candidate.migrationCriterion, `${label}.migrationCriterion`);
  nonEmpty(candidate.deletionCriterion, `${label}.deletionCriterion`);
  nonEmptyList(candidate.sourcePaths, `${label}.sourcePaths`);
  nonEmptyList(candidate.characterizationTests, `${label}.characterizationTests`);
  for (const [pathIndex, path] of candidate.sourcePaths.entries()) assertRelativeEvidencePath(path, `${label}.sourcePaths[${pathIndex}]`);
  for (const [pathIndex, path] of candidate.characterizationTests.entries()) assertRelativeEvidencePath(path, `${label}.characterizationTests[${pathIndex}]`);
  return candidate;
}

function candidateSatisfied(candidate: NativeizationCandidateV1): boolean {
  if (candidate.disposition === "consumer-domain" || candidate.disposition === "external-tool-protocol") {
    return candidate.state === "characterized" || candidate.state === "removed";
  }
  return candidate.state === "removed";
}

export function parseNativeizationCensus(source: string): NativeizationCensus {
  const outcomes: ConsumerOutcomeV1[] = [];
  const candidates: NativeizationCandidateV1[] = [];
  for (const [index, record] of sequenceRecords(source).entries()) {
    const kind = record.get("record");
    if (kind === "consumer-outcome") outcomes.push(parseOutcome(record, index));
    else if (kind === "nativeization-candidate") candidates.push(parseCandidate(record, index));
    else throw new Error(`nativeization census record ${index + 1} has unsupported record ${kind ?? "<missing>"}.`);
  }

  if (outcomes.length !== CONSUMER_PRIORITY.length) {
    throw new Error(`nativeization census must contain exactly ${CONSUMER_PRIORITY.length} consumer outcomes.`);
  }

  const outcomeIds = new Set<string>();
  const candidateIds = new Set<string>();
  for (const [priorityIndex, consumerId] of CONSUMER_PRIORITY.entries()) {
    const matching = outcomes.filter((outcome) => outcome.consumerId === consumerId);
    if (matching.length !== 1) throw new Error(`nativeization census must contain exactly one ${consumerId} outcome.`);
    const outcome = matching[0] as ConsumerOutcomeV1;
    if (outcome.priority !== priorityIndex + 1) throw new Error(`${consumerId} priority must be ${priorityIndex + 1}.`);
    if (outcomeIds.has(outcome.outcomeId)) throw new Error(`duplicate consumer outcome id ${outcome.outcomeId}.`);
    outcomeIds.add(outcome.outcomeId);
  }
  for (const candidate of candidates) {
    if (candidateIds.has(candidate.candidateId)) throw new Error(`duplicate nativeization candidate id ${candidate.candidateId}.`);
    candidateIds.add(candidate.candidateId);
  }

  for (const outcome of outcomes) {
    const owned = candidates.filter((candidate) => candidate.consumerId === outcome.consumerId);
    if (owned.length === 0 && outcome.requiredCandidates.length > 0) throw new Error(`${outcome.consumerId} must have at least one nativeization candidate.`);
    const required = new Set(outcome.requiredCandidates);
    for (const candidate of owned) {
      if (!required.has(candidate.candidateId)) throw new Error(`${outcome.outcomeId} does not require owned candidate ${candidate.candidateId}.`);
    }
    for (const candidateId of required) {
      const candidate = candidates.find((item) => item.candidateId === candidateId);
      if (candidate === undefined) throw new Error(`${outcome.outcomeId} requires missing candidate ${candidateId}.`);
      if (candidate.consumerId !== outcome.consumerId) throw new Error(`${outcome.outcomeId} cannot require ${candidateId} owned by ${candidate.consumerId}.`);
    }
  }
  for (const candidate of candidates) {
    for (const dependency of candidate.dependencies) {
      if (!candidateIds.has(dependency)) throw new Error(`${candidate.candidateId} depends on missing candidate ${dependency}.`);
      if (dependency === candidate.candidateId) throw new Error(`${candidate.candidateId} cannot depend on itself.`);
    }
  }
  const byCandidateId = new Map(candidates.map((candidate) => [candidate.candidateId, candidate]));
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (candidateId: string, chain: readonly string[]): void => {
    if (visiting.has(candidateId)) throw new Error(`nativeization dependency cycle: ${[...chain, candidateId].join(" -> ")}.`);
    if (visited.has(candidateId)) return;
    visiting.add(candidateId);
    const candidate = byCandidateId.get(candidateId) as NativeizationCandidateV1;
    for (const dependency of candidate.dependencies) visit(dependency, [...chain, candidateId]);
    visiting.delete(candidateId);
    visited.add(candidateId);
  };
  for (const candidate of candidates) visit(candidate.candidateId, []);

  const sortedOutcomes = [...outcomes].sort((left, right) => left.priority - right.priority);
  const order = new Map(CONSUMER_PRIORITY.map((consumerId, index) => [consumerId, index]));
  const sortedCandidates = [...candidates].sort((left, right) => {
    const priority = (order.get(left.consumerId) as number) - (order.get(right.consumerId) as number);
    return priority === 0 ? left.candidateId.localeCompare(right.candidateId) : priority;
  });
  const digest = sha256(canonicalJson({
    schema: "fleet/nativeization-census@1",
    outcomes: sortedOutcomes,
    candidates: sortedCandidates,
  }));
  return { schema: "fleet/nativeization-census@1", outcomes: sortedOutcomes, candidates: sortedCandidates, digest };
}

export function loadNativeizationCensusSource(root: string, input?: string): string {
  const path = resolve(input ?? resolve(root, "fleet/nativeization/nativeization-census.rnd"));
  if (!path.endsWith(".rnd")) return readFileSync(path, "utf8");
  const engine = new RndEngine();
  const opened = engine.openRnd(path);
  if (!opened.ok) throw new Error(`nativeization census RND could not be opened: ${opened.message}`);
  return engine.project(opened.value).text;
}

export function loadNativeizationCensus(root: string, input?: string): NativeizationCensus {
  return parseNativeizationCensus(loadNativeizationCensusSource(root, input));
}

export function nativeizationStatus(census: NativeizationCensus): readonly ConsumerNativeizationStatus[] {
  return census.outcomes.map((outcome) => {
    if (outcome.requiredCandidates.length === 0) {
      return {
        consumerId: outcome.consumerId,
        priority: outcome.priority,
        outcomeId: outcome.outcomeId,
        featureReady: false,
        blockers: ["census:uncharacterized"],
      };
    }
    const blockers = outcome.requiredCandidates
      .map((candidateId) => census.candidates.find((candidate) => candidate.candidateId === candidateId) as NativeizationCandidateV1)
      .filter((candidate) => !candidateSatisfied(candidate))
      .map((candidate) => `${candidate.candidateId}:${candidate.state}`);
    return {
      consumerId: outcome.consumerId,
      priority: outcome.priority,
      outcomeId: outcome.outcomeId,
      featureReady: blockers.length === 0,
      blockers,
    };
  });
}

export function assertConsumerFeatureMayDevelop(census: NativeizationCensus, consumerId: ConsumerId): void {
  const status = nativeizationStatus(census).find((item) => item.consumerId === consumerId);
  if (status === undefined) throw new Error(`Unknown consumer ${consumerId}.`);
  if (!status.featureReady) throw new Error(`${consumerId} feature development is blocked by ${status.blockers.join(", ")}.`);
}

export function nextNativeizationWork(
  census: NativeizationCensus,
  options: { readonly activeConsumers?: readonly ConsumerId[]; readonly nativeWriterActive?: boolean } = {},
): NativeizationWorkItem | null {
  const active = new Set(options.activeConsumers ?? []);
  for (const outcome of census.outcomes) {
    if (active.has(outcome.consumerId)) continue;
    if (outcome.requiredCandidates.length === 0) {
      return { kind: "consumer-census", phase: "characterize-consumer", mutates: "consumer", consumerId: outcome.consumerId, outcomeId: outcome.outcomeId };
    }
    const candidates = outcome.requiredCandidates.map(
      (candidateId) => census.candidates.find((candidate) => candidate.candidateId === candidateId) as NativeizationCandidateV1,
    );
    const blocker = candidates.find((candidate) => !candidateSatisfied(candidate));
    if (blocker !== undefined) {
      const phase = blocker.state === "identified"
        ? "characterize-consumer" as const
        : blocker.state === "blocked-governance"
          ? "governance-approval" as const
          : blocker.state === "native-ready"
            ? "migrate-consumer" as const
            : blocker.state === "migrated"
              ? "delete-local" as const
              : "implement-soverain" as const;
      const mutates = phase === "implement-soverain" ? "soverain" as const
        : phase === "governance-approval" ? "none" as const
          : "consumer" as const;
      if (options.nativeWriterActive && mutates === "soverain") continue;
      return {
        kind: "nativeization",
        phase,
        mutates,
        consumerId: outcome.consumerId,
        outcomeId: outcome.outcomeId,
        candidateId: blocker.candidateId,
        owner: blocker.owner,
      };
    }
    return { kind: "consumer-outcome", phase: "ship-consumer-outcome", mutates: "consumer", consumerId: outcome.consumerId, outcomeId: outcome.outcomeId };
  }
  return null;
}

export function scheduleNativeizationWork(
  census: NativeizationCensus,
  options: {
    readonly activeConsumers?: readonly ConsumerId[];
    readonly nativeWriterActive?: boolean;
    readonly consumerMutationLimit?: number;
  } = {},
): readonly NativeizationWorkItem[] {
  const limit = options.consumerMutationLimit ?? 2;
  if (!Number.isInteger(limit) || limit < 0 || limit > 2) throw new Error("consumerMutationLimit must be an integer from 0 through 2.");
  const active = new Set(options.activeConsumers ?? []);
  const scheduled: NativeizationWorkItem[] = [];
  let nativeWriterActive = options.nativeWriterActive ?? false;
  let consumerMutations = active.size;
  while (consumerMutations < limit || (!nativeWriterActive && scheduled.length < CONSUMER_PRIORITY.length)) {
    const work = nextNativeizationWork(census, { activeConsumers: [...active], nativeWriterActive });
    if (work === null) break;
    if (work.mutates === "consumer" && consumerMutations >= limit) {
      active.add(work.consumerId);
      continue;
    }
    if (work.mutates === "soverain" && nativeWriterActive) {
      active.add(work.consumerId);
      continue;
    }
    scheduled.push(work);
    active.add(work.consumerId);
    if (work.mutates === "consumer") consumerMutations += 1;
    if (work.mutates === "soverain") nativeWriterActive = true;
    if (scheduled.length >= 3) break;
  }
  return scheduled;
}

export function createCapabilityDemand(input: Omit<CapabilityDemandV1, "schema" | "capabilityDemandDigest">): CapabilityDemandV1 {
  assertDigest(input.consumerOutcomeDigest, "CapabilityDemandV1.consumerOutcomeDigest");
  const unsigned = { schema: "fleet/capability-demand@1" as const, ...input };
  const demand: CapabilityDemandV1 = { ...unsigned, capabilityDemandDigest: sha256(canonicalJson(unsigned)) };
  return validateCapabilityDemand(demand);
}

export function validateCapabilityDemand(input: unknown): CapabilityDemandV1 {
  const demand = validated<CapabilityDemandV1>(capabilityDemandSchema, input, "CapabilityDemandV1");
  assertSafeId(demand.demandId, "CapabilityDemandV1.demandId");
  assertSafeId(demand.outcomeId, "CapabilityDemandV1.outcomeId");
  assertSafeId(demand.candidateId, "CapabilityDemandV1.candidateId");
  assertRelativeEvidencePath(demand.failingFixture, "CapabilityDemandV1.failingFixture");
  assertDigest(demand.consumerOutcomeDigest, "CapabilityDemandV1.consumerOutcomeDigest");
  assertDigest(demand.capabilityDemandDigest, "CapabilityDemandV1.capabilityDemandDigest");
  const { capabilityDemandDigest, ...unsigned } = demand;
  const expected = sha256(canonicalJson(unsigned));
  if (capabilityDemandDigest !== expected) throw new Error("CapabilityDemandV1.capabilityDemandDigest does not match its content.");
  return demand;
}

export function parseCapabilityDemandRn(source: string): CapabilityDemandV1 {
  const records = sequenceRecords(source);
  if (records.length !== 1) throw new Error("CapabilityDemandV1 RN must contain exactly one Renown sequence.");
  const record = records[0] as ReadonlyMap<string, string>;
  exactFields(record, DEMAND_FIELDS, "CapabilityDemandV1 RN");
  if (record.get("record") !== "capability-demand") throw new Error("CapabilityDemandV1 RN record must be capability-demand.");
  return validateCapabilityDemand({
    schema: record.get("schema"),
    demandId: record.get("demandId"),
    outcomeId: record.get("outcomeId"),
    candidateId: record.get("candidateId"),
    consumerId: record.get("consumerId"),
    owner: record.get("owner"),
    nativeBoundary: record.get("nativeBoundary"),
    failingFixture: record.get("failingFixture"),
    prohibition: record.get("prohibition"),
    acceptanceCommand: record.get("acceptanceCommand"),
    consumerOutcomeDigest: record.get("consumerOutcomeDigest"),
    capabilityDemandDigest: record.get("capabilityDemandDigest"),
  });
}

export function capabilityDemandRn(demand: CapabilityDemandV1): string {
  validateCapabilityDemand(demand);
  return `{<record: capability-demand\nschema: ${demand.schema}\ndemandId: ${demand.demandId}\noutcomeId: ${demand.outcomeId}\ncandidateId: ${demand.candidateId}\nconsumerId: ${demand.consumerId}\nowner: ${demand.owner}\nnativeBoundary: ${demand.nativeBoundary}\nfailingFixture: ${demand.failingFixture}\nprohibition: ${demand.prohibition}\nacceptanceCommand: ${demand.acceptanceCommand}\nconsumerOutcomeDigest: ${demand.consumerOutcomeDigest}\ncapabilityDemandDigest: ${demand.capabilityDemandDigest}\n^fleet-capability-demand>}\n`;
}

export function validateMigrationParityReceipt(input: unknown): MigrationParityReceiptV1 {
  const receipt = validated<MigrationParityReceiptV1>(migrationParityReceiptSchema, input, "MigrationParityReceiptV1");
  assertSafeId(receipt.receiptId, "MigrationParityReceiptV1.receiptId");
  assertSafeId(receipt.candidateId, "MigrationParityReceiptV1.candidateId");
  assertDigest(receipt.consumerOutcomeDigest, "MigrationParityReceiptV1.consumerOutcomeDigest");
  assertDigest(receipt.capabilityDemandDigest, "MigrationParityReceiptV1.capabilityDemandDigest");
  for (const [label, digest] of Object.entries({
    stackTreeDigest: receipt.stackTreeDigest,
    consumerTreeDigest: receipt.consumerTreeDigest,
    oldImplementationDigest: receipt.oldImplementationDigest,
    nativeImplementationDigest: receipt.nativeImplementationDigest,
    oldResultDigest: receipt.oldResultDigest,
    nativeResultDigest: receipt.nativeResultDigest,
  })) assertDigest(digest, `MigrationParityReceiptV1.${label}`);
  nonEmptyList(receipt.fixtureDigests, "MigrationParityReceiptV1.fixtureDigests");
  for (const digest of receipt.fixtureDigests) assertDigest(digest, "MigrationParityReceiptV1.fixtureDigests[]");
  nonEmptyList(receipt.removedPaths, "MigrationParityReceiptV1.removedPaths");
  for (const path of receipt.removedPaths) assertRelativeEvidencePath(path, "MigrationParityReceiptV1.removedPaths[]");
  assertUtc(receipt.observedAt, "MigrationParityReceiptV1.observedAt");
  if (receipt.result === "pass") {
    if (receipt.oldResultDigest !== receipt.nativeResultDigest) throw new Error("Passing MigrationParityReceiptV1 results must be byte-identical.");
    if (!receipt.negativeScanPassed) throw new Error("Passing MigrationParityReceiptV1 requires a successful negative scan.");
    if (receipt.oldImplementationDigest === receipt.nativeImplementationDigest) throw new Error("MigrationParityReceiptV1 must distinguish old and native implementations.");
  }
  return receipt;
}

export function validateCompatibilityReceiptV2(input: unknown): CompatibilityReceiptV2 {
  const receipt = validated<CompatibilityReceiptV2>(compatibilityReceiptSchema, input, "CompatibilityReceiptV2");
  assertSafeId(receipt.receiptId, "CompatibilityReceiptV2.receiptId");
  assertSafeId(receipt.outcomeId, "CompatibilityReceiptV2.outcomeId");
  assertDigest(receipt.consumerOutcomeDigest, "CompatibilityReceiptV2.consumerOutcomeDigest");
  nonEmptyList(receipt.capabilityDemandDigests, "CompatibilityReceiptV2.capabilityDemandDigests");
  for (const digest of receipt.capabilityDemandDigests) assertDigest(digest, "CompatibilityReceiptV2.capabilityDemandDigests[]");
  for (const [label, digest] of Object.entries({
    consumerCommitDigest: receipt.consumerCommitDigest,
    consumerTreeDigest: receipt.consumerTreeDigest,
    stackCommitDigest: receipt.stackCommitDigest,
    stackTreeDigest: receipt.stackTreeDigest,
  })) assertDigest(digest, `CompatibilityReceiptV2.${label}`);
  for (const [label, digests] of Object.entries({
    projectionDigests: receipt.projectionDigests,
    commandDigests: receipt.commandDigests,
    artifactDigests: receipt.artifactDigests,
    migrationParityReceiptDigests: receipt.migrationParityReceiptDigests,
  })) {
    nonEmptyList(digests, `CompatibilityReceiptV2.${label}`);
    for (const digest of digests) assertDigest(digest, `CompatibilityReceiptV2.${label}[]`);
  }
  assertUtc(receipt.observedAt, "CompatibilityReceiptV2.observedAt");
  return receipt;
}

export function assertCommitDemandTrailers(message: string, demand: CapabilityDemandV1): void {
  const values = new Map<string, string[]>();
  for (const line of message.split(/\r?\n/u)) {
    const match = /^(Consumer-Outcome-Digest|Capability-Demand-Digest): ([0-9a-f]{64})$/u.exec(line);
    if (match === null) continue;
    const key = match[1] as string;
    const value = match[2] as string;
    values.set(key, [...(values.get(key) ?? []), value]);
  }
  const outcome = values.get("Consumer-Outcome-Digest") ?? [];
  const capability = values.get("Capability-Demand-Digest") ?? [];
  if (outcome.length !== 1 || outcome[0] !== demand.consumerOutcomeDigest) {
    throw new Error("Commit must contain exactly one matching Consumer-Outcome-Digest trailer.");
  }
  if (capability.length !== 1 || capability[0] !== demand.capabilityDemandDigest) {
    throw new Error("Commit must contain exactly one matching Capability-Demand-Digest trailer.");
  }
}

export function runNativeizationCommand(options: {
  readonly action: string;
  readonly root: string;
  readonly input?: string;
  readonly json: boolean;
  readonly consumerId?: string;
}): number {
  if (options.action === "help") {
    process.stdout.write("fleet nativeization commands: census, status, next, schedule, check; freeze and scan are provided by the Fleet CLI\n");
    return 0;
  }
  const census = loadNativeizationCensus(options.root, options.input);
  if (options.action === "census") {
    process.stdout.write(options.json ? canonicalJson(census) : `${census.outcomes.length} consumers; ${census.candidates.length} candidates; sha256:${census.digest}\n`);
    return 0;
  }
  const status = nativeizationStatus(census);
  if (options.action === "check" && options.consumerId !== undefined) {
    const item = status.find((entry) => entry.consumerId === options.consumerId);
    if (item === undefined) throw new Error(`Unknown consumer ${options.consumerId}.`);
    if (options.json) process.stdout.write(canonicalJson({ censusDigest: census.digest, status: item }));
    else process.stdout.write(`${item.priority}. ${item.consumerId}: ${item.featureReady ? "READY" : `BLOCKED ${item.blockers.join(", ")}`}\n`);
    return item.featureReady ? 0 : 2;
  }
  if (options.action === "status" || options.action === "check") {
    if (options.json) process.stdout.write(canonicalJson({ censusDigest: census.digest, status }));
    else for (const item of status) process.stdout.write(`${item.priority}. ${item.consumerId}: ${item.featureReady ? "READY" : `BLOCKED ${item.blockers.join(", ")}`}\n`);
    return options.action === "check" && status.some((item) => !item.featureReady) ? 2 : 0;
  }
  if (options.action === "next") {
    const work = nextNativeizationWork(census);
    process.stdout.write(options.json ? canonicalJson(work) : work === null ? "No nativeization work is ready.\n" : `${work.phase} ${work.consumerId} ${work.kind === "nativeization" ? work.candidateId : work.outcomeId}\n`);
    return 0;
  }
  if (options.action === "schedule") {
    const work = scheduleNativeizationWork(census);
    if (options.json) process.stdout.write(canonicalJson(work));
    else for (const item of work) process.stdout.write(`${item.phase} ${item.consumerId} ${item.kind === "nativeization" ? item.candidateId : item.outcomeId}\n`);
    return 0;
  }
  throw new Error(`Unknown nativeization operation: ${options.action}`);
}
