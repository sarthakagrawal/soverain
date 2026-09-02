import {
  desk as versionDesk,
  ruleIdOf,
  writing,
  type ContentId,
  type DeskId,
  type RuleId,
  type VersionId,
} from "@soverain/version-core";
import {
  adoptedDesk,
  appendRecord,
  canonicalJson,
  history,
  readRecords,
  resolveNamedDesk,
  type Shelf,
} from "@soverain/writ-core";

export type MemoryKind = "thought" | "decision" | "result";
export type MemoryOutcome = "accepted" | "rejected" | "failed" | "observed";

export interface NarrativeInput {
  readonly lesson: string;
  readonly reflections?: readonly NarrativeInput[];
}

export interface Influence {
  readonly memoryVersionId: VersionId;
  readonly materiality?: readonly [numerator: string, denominator: string];
}

export interface MemoryInput {
  readonly agent: string;
  readonly kind: MemoryKind;
  readonly text: string;
  readonly concernedVersions?: readonly VersionId[];
  readonly narratives?: readonly NarrativeInput[];
  readonly influences?: readonly Influence[];
  readonly outcome?: MemoryOutcome;
  readonly occurredAt?: string;
}

export interface StoredMemory {
  readonly schema: "memore/memory@1";
  readonly agent: string;
  readonly kind: MemoryKind;
  readonly text: string;
  readonly concernedVersions: readonly VersionId[];
  readonly narratives: readonly NarrativeInput[];
  readonly influences: readonly Influence[];
  readonly outcome: MemoryOutcome;
  readonly occurredAt: string;
  readonly recordedAt: string;
}

export interface MemoryRecord {
  readonly versionId: VersionId;
  readonly recordHead: DeskId;
  readonly memory: StoredMemory;
}

export interface MemoirNarrative {
  readonly memoryVersionId: VersionId;
  readonly lesson: string;
  readonly reflections: readonly MemoirNarrative[];
  readonly relevance: string;
  readonly memory: {
    readonly kind: MemoryKind;
    readonly text: string;
    readonly occurredAt: string;
  };
}

export interface Memoir {
  readonly schema: "memore/memoir@1";
  readonly agent: string;
  readonly mode: "now" | "novel";
  readonly desk: string | null;
  readonly head: DeskId | null;
  readonly recordHead: DeskId | null;
  readonly tide: string | null;
  readonly narratives: readonly MemoirNarrative[];
}

interface Rational {
  readonly numerator: bigint;
  readonly denominator: bigint;
}

interface MemoryPointer {
  readonly schema: "memore/record-pointer@1";
  readonly agent: string;
  readonly ruleId: RuleId;
  readonly memoryVersionId: VersionId;
  readonly recordHead: DeskId;
  readonly occurredAt: string;
  readonly recordedAt: string;
}

const VERSION_ID = /^[0-9a-f]{64}$/;
const MEMORY_KINDS: ReadonlySet<MemoryKind> = new Set(["thought", "decision", "result"]);
const MEMORY_OUTCOMES: ReadonlySet<MemoryOutcome> = new Set(["accepted", "rejected", "failed", "observed"]);

function gcd(left: bigint, right: bigint): bigint {
  let a = left < 0n ? -left : left;
  let b = right < 0n ? -right : right;
  while (b !== 0n) {
    const rest = a % b;
    a = b;
    b = rest;
  }
  return a;
}

function rational(numerator: bigint, denominator: bigint): Rational {
  if (denominator === 0n) throw new Error("relevance denominator must not be zero");
  const sign = denominator < 0n ? -1n : 1n;
  const divisor = gcd(numerator, denominator);
  return Object.freeze({ numerator: sign * numerator / divisor, denominator: sign * denominator / divisor });
}

function add(left: Rational, right: Rational): Rational {
  return rational(left.numerator * right.denominator + right.numerator * left.denominator, left.denominator * right.denominator);
}

function divide(value: Rational, divisor: bigint): Rational {
  return rational(value.numerator, value.denominator * divisor);
}

function compare(left: Rational, right: Rational): number {
  const difference = left.numerator * right.denominator - right.numerator * left.denominator;
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}

function render(value: Rational): string {
  return `${String(value.numerator)}/${String(value.denominator)}`;
}

function validNarrative(value: NarrativeInput, ancestors = new Set<NarrativeInput>()): NarrativeInput {
  if (value === null || typeof value !== "object" || ancestors.has(value)) throw new Error("a narrative must be an acyclic record");
  if (typeof value.lesson !== "string" || value.lesson.trim() === "") throw new Error("a narrative must contain exactly one non-empty lesson");
  if (value.reflections !== undefined && !Array.isArray(value.reflections)) throw new Error("narrative reflections must be a list");
  ancestors.add(value);
  try {
    return Object.freeze({
      lesson: value.lesson,
      reflections: Object.freeze((value.reflections ?? []).map((reflection) => validNarrative(reflection, ancestors))),
    });
  } finally {
    ancestors.delete(value);
  }
}

function validVersionId(value: unknown, label: string): VersionId {
  if (typeof value !== "string" || !VERSION_ID.test(value)) throw new Error(`${label} must be a version id`);
  return value as VersionId;
}

function validInfluences(shelf: Shelf, values: readonly Influence[]): readonly Influence[] {
  const result: Influence[] = [];
  const seen = new Set<VersionId>();
  for (const value of values) {
    if (value === null || typeof value !== "object") throw new Error("memory influences must be records");
    const memoryVersionId = validVersionId(value.memoryVersionId, "influence memoryVersionId");
    if (seen.has(memoryVersionId)) throw new Error(`memory influence repeats ${memoryVersionId}`);
    if (shelf.getVersion(memoryVersionId) === null) throw new Error(`memory influence is unresolved: ${memoryVersionId}`);
    seen.add(memoryVersionId);
    if (value.materiality === undefined) {
      result.push(Object.freeze({ memoryVersionId }));
      continue;
    }
    if (!Array.isArray(value.materiality) || value.materiality.length !== 2 || typeof value.materiality[0] !== "string" || typeof value.materiality[1] !== "string" || !/^-?\d+$/.test(value.materiality[0]) || !/^-?\d+$/.test(value.materiality[1])) {
      throw new Error("memory influence materiality must be an integer rational pair");
    }
    const normalized = rational(BigInt(value.materiality[0]), BigInt(value.materiality[1]));
    const materiality = Object.freeze([String(normalized.numerator), String(normalized.denominator)] as const);
    result.push(Object.freeze({ memoryVersionId, materiality }));
  }
  result.sort((left, right) => left.memoryVersionId.localeCompare(right.memoryVersionId));
  return Object.freeze(result);
}

function recordRule(agent: string): { readonly id: RuleId; readonly bytes: Uint8Array } {
  const bytes = new TextEncoder().encode(canonicalJson({ kind: "memore-record", agent, version: 1 }));
  return Object.freeze({ id: ruleIdOf(bytes), bytes });
}

function decodeMemory(shelf: Shelf, id: VersionId, recordHead: DeskId): MemoryRecord | null {
  const version = shelf.getVersion(id);
  const bytes = version === null ? null : shelf.getBytes(version[1] as ContentId);
  if (bytes === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
  } catch {
    return null;
  }
  const memory = value as Partial<StoredMemory>;
  if (memory.schema !== "memore/memory@1") return null;
  const normalized = Object.freeze({
    ...memory,
    recordedAt: memory.recordedAt ?? memory.occurredAt,
  }) as StoredMemory;
  return Object.freeze({ versionId: id, recordHead, memory: normalized });
}

function pointers(shelf: Shelf, agent?: string): readonly MemoryPointer[] {
  const result = readRecords<unknown>(shelf).flatMap((entry): MemoryPointer[] => {
    const value = entry.value as Partial<MemoryPointer>;
    if (value.schema !== "memore/record-pointer@1" || (agent !== undefined && value.agent !== agent)) return [];
    return [value as MemoryPointer];
  });
  result.sort((left, right) => left.recordedAt.localeCompare(right.recordedAt) || left.memoryVersionId.localeCompare(right.memoryVersionId));
  return Object.freeze(result);
}

export function remember(shelf: Shelf, input: MemoryInput, clock = new Date()): MemoryRecord {
  if (input === null || typeof input !== "object") throw new Error("memory input must be a record");
  if (typeof input.agent !== "string" || input.agent.trim() === "") throw new Error("memory agent must not be empty");
  if (typeof input.text !== "string" || input.text.trim() === "") throw new Error("memory text must not be empty");
  if (!MEMORY_KINDS.has(input.kind)) throw new Error(`invalid memory kind ${JSON.stringify(input.kind)}`);
  if (input.outcome !== undefined && !MEMORY_OUTCOMES.has(input.outcome)) throw new Error(`invalid memory outcome ${JSON.stringify(input.outcome)}`);
  if (input.occurredAt !== undefined && typeof input.occurredAt !== "string") throw new Error("memory time must be text");
  if (input.concernedVersions !== undefined && !Array.isArray(input.concernedVersions)) throw new Error("concerned versions must be a list");
  if (input.narratives !== undefined && !Array.isArray(input.narratives)) throw new Error("memory narratives must be a list");
  if (input.influences !== undefined && !Array.isArray(input.influences)) throw new Error("memory influences must be a list");
  if (!Number.isFinite(clock.getTime())) throw new Error("memory clock must be valid");
  const occurredAt = input.occurredAt ?? clock.toISOString();
  if (!Number.isFinite(Date.parse(occurredAt))) throw new Error(`invalid memory time ${JSON.stringify(occurredAt)}`);
  const concernedVersions = [...new Set((input.concernedVersions ?? []).map((value) => validVersionId(value, "concerned version")))].sort();
  for (const versionId of concernedVersions) if (shelf.getVersion(versionId) === null) throw new Error(`concerned version is unresolved: ${versionId}`);
  const memory: StoredMemory = Object.freeze({
    schema: "memore/memory@1",
    agent: input.agent,
    kind: input.kind,
    text: input.text,
    concernedVersions: Object.freeze(concernedVersions),
    narratives: Object.freeze((input.narratives ?? []).map((entry) => validNarrative(entry))),
    influences: validInfluences(shelf, input.influences ?? []),
    outcome: input.outcome ?? "observed",
    occurredAt: new Date(occurredAt).toISOString(),
    recordedAt: clock.toISOString(),
  });
  const rule = recordRule(input.agent);
  const storedRule = shelf.putBytes(rule.bytes);
  if ((storedRule as unknown as RuleId) !== rule.id) throw new Error("memory record rule identity mismatch");
  const priorHead = shelf.head(rule.id);
  const prior = priorHead === null ? null : shelf.getVersion(priorHead);
  if (priorHead !== null && (prior === null || prior[1] !== rule.id)) throw new Error(`memory record head ${priorHead} is invalid`);
  const members = prior?.[2] ?? [];
  const previousMemory = priorHead === null
    ? null
    : pointers(shelf, input.agent).find((entry) => entry.recordHead === priorHead)?.memoryVersionId ?? null;
  const bytes = new TextEncoder().encode(canonicalJson(memory));
  const made = writing(previousMemory, bytes);
  shelf.putBytes(bytes);
  shelf.putVersion(made.version);
  const next = versionDesk(priorHead, rule.id, [...members, made.id]);
  shelf.putVersion(next.version);
  if (!shelf.advance(rule.id, priorHead, next.id)) throw new Error(`memory record for ${input.agent} changed while appending`);
  appendRecord<MemoryPointer>(shelf, Object.freeze({
    schema: "memore/record-pointer@1",
    agent: input.agent,
    ruleId: rule.id,
    memoryVersionId: made.id,
    recordHead: next.id,
    occurredAt: memory.occurredAt,
    recordedAt: memory.recordedAt,
  }));
  return Object.freeze({ versionId: made.id, recordHead: next.id, memory });
}

export function memories(shelf: Shelf, agent?: string, tide?: Date): readonly MemoryRecord[] {
  const cutoff = tide?.getTime() ?? Number.POSITIVE_INFINITY;
  const selectedPointers = pointers(shelf, agent).filter((entry) => Date.parse(entry.recordedAt) <= cutoff);
  const selectedHead = agent === undefined
    ? null
    : tide === undefined ? shelf.head(recordRule(agent).id) : selectedPointers.at(-1)?.recordHead ?? null;
  const indexedHeads = new Map(selectedPointers.map((entry) => [entry.memoryVersionId, entry.recordHead]));
  const ids = selectedHead === null
    ? [...indexedHeads.keys()]
    : shelf.getVersion(selectedHead)?.[2] ?? [];
  const result = ids.flatMap((id): MemoryRecord[] => {
    const head = indexedHeads.get(id) ?? selectedHead;
    if (head === null) return [];
    const record = decodeMemory(shelf, id, head);
    if (record === null || (agent !== undefined && record.memory.agent !== agent)) return [];
    if (Date.parse(record.memory.recordedAt) > cutoff) return [];
    return [record];
  });
  result.sort((left, right) => left.memory.occurredAt.localeCompare(right.memory.occurredAt) || left.versionId.localeCompare(right.versionId));
  return Object.freeze(result);
}

export function recallMemory(shelf: Shelf, id: VersionId): MemoryRecord | null {
  const pointer = pointers(shelf).find((entry) => entry.memoryVersionId === id);
  return pointer === undefined ? null : decodeMemory(shelf, id, pointer.recordHead);
}

function materiality(influence: Influence, count: number): Rational {
  if (influence.materiality === undefined) return rational(1n, BigInt(Math.max(1, count)));
  return rational(BigInt(influence.materiality[0]), BigInt(influence.materiality[1]));
}

function relevance(records: readonly MemoryRecord[]): ReadonlyMap<VersionId, Rational> {
  const result = new Map<VersionId, Rational>();
  for (let outcomeIndex = 0; outcomeIndex < records.length; outcomeIndex += 1) {
    const record = records[outcomeIndex];
    if (record === undefined || record.memory.outcome !== "accepted" || record.memory.influences.length === 0) continue;
    const age = BigInt(records.length - outcomeIndex - 1);
    const decay = 2n ** age;
    for (const influence of record.memory.influences) {
      const contribution = divide(materiality(influence, record.memory.influences.length), decay);
      result.set(influence.memoryVersionId, add(result.get(influence.memoryVersionId) ?? rational(0n, 1n), contribution));
    }
  }
  return result;
}

function deskHeadAt(shelf: Shelf, name: string, tide?: Date): { readonly id: DeskId | null; readonly members: ReadonlySet<VersionId> } {
  const native = resolveNamedDesk(shelf, name);
  if (native !== null) {
    const receipt = tide === undefined ? history(shelf, native)[0] : history(shelf, native, tide)[0];
    return Object.freeze({ id: receipt?.deskId ?? null, members: new Set(receipt?.files.map((file) => file.versionId) ?? []) });
  }
  const adopted = adoptedDesk(shelf, name);
  if (adopted === null) throw new Error(`unknown desk ${name}`);
  const commit = tide === undefined
    ? adopted.commits.find((entry) => entry.oid === adopted.headCommit)
    : adopted.commits.filter((entry) => Date.parse(entry.committedAt) <= tide.getTime()).at(-1);
  return Object.freeze({ id: commit?.deskId ?? null, members: new Set(commit?.files.map((file) => file.versionId) ?? []) });
}

function narrativeTree(
  input: NarrativeInput,
  record: MemoryRecord,
  score: Rational,
): MemoirNarrative {
  return Object.freeze({
    memoryVersionId: record.versionId,
    lesson: input.lesson,
    reflections: Object.freeze((input.reflections ?? []).map((reflection) => narrativeTree(reflection, record, score))),
    relevance: render(score),
    memory: Object.freeze({
      kind: record.memory.kind,
      text: record.memory.text,
      occurredAt: record.memory.occurredAt,
    }),
  });
}

export function memoir(
  shelf: Shelf,
  input: { readonly agent: string; readonly now?: string; readonly novel?: boolean; readonly tide?: Date },
): Memoir {
  if (input.now !== undefined && input.novel === true) throw new Error("memoir now and novel modes are mutually exclusive");
  const all = memories(shelf, input.agent, input.tide);
  const scores = relevance(all);
  const cut = input.now === undefined ? null : deskHeadAt(shelf, input.now, input.tide);
  const recordCut = input.tide === undefined
    ? shelf.head(recordRule(input.agent).id)
    : pointers(shelf, input.agent).filter((entry) => Date.parse(entry.recordedAt) <= input.tide!.getTime()).at(-1)?.recordHead ?? null;
  const selected = cut === null ? all : all.filter((entry) => entry.memory.concernedVersions.some((id) => cut.members.has(id) || id === cut.id));
  const narratives = selected.flatMap((record) => record.memory.narratives.map((entry) => narrativeTree(entry, record, scores.get(record.versionId) ?? rational(0n, 1n))));
  narratives.sort((left, right) => {
    const score = compare(
      rational(BigInt(left.relevance.split("/")[0] ?? "0"), BigInt(left.relevance.split("/")[1] ?? "1")),
      rational(BigInt(right.relevance.split("/")[0] ?? "0"), BigInt(right.relevance.split("/")[1] ?? "1")),
    );
    return score === 0 ? left.memoryVersionId.localeCompare(right.memoryVersionId) : -score;
  });
  return Object.freeze({
    schema: "memore/memoir@1",
    agent: input.agent,
    mode: input.now === undefined ? "novel" : "now",
    desk: input.now ?? null,
    head: cut?.id ?? null,
    recordHead: recordCut,
    tide: input.tide?.toISOString() ?? null,
    narratives: Object.freeze(narratives),
  });
}

export function renderMemoir(value: Memoir): string {
  const heading = `# ${value.agent} — ${value.mode}${value.desk === null ? "" : ` ${value.desk}`}${value.tide === null ? "" : ` at ${value.tide}`}`;
  const lines = [heading];
  const write = (entry: MemoirNarrative, depth: number): void => {
    lines.push(`${"  ".repeat(depth)}- ${entry.lesson} [${entry.relevance}]`);
    for (const reflection of entry.reflections) write(reflection, depth + 1);
  };
  for (const narrative of value.narratives) write(narrative, 0);
  return `${lines.join("\n")}\n`;
}
