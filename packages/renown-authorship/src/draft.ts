/**
 * Demand drafting for the authorship loop — build (b) of ADR-0032, §3.
 *
 * {<The record is assembled with the fleet writer's OWN functions —
 * createCapabilityDemand / capabilityDemandRn — so the ONE queue format is
 * untouched, then a renown trailer is inserted before the closing rag line.
 * Trailer lines start with `^`, so parseCapabilityDemandRn accepts the record
 * and re-verifies its digest over the fields alone: status and provenance
 * ride as rags because renown annotation is exactly the surface the field
 * schema does not own [ADR-0030]. ^decision ^demand-draft>}
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  capabilityDemandRn,
  createCapabilityDemand,
  parseCapabilityDemandRn,
  type CapabilityDemandV1,
  type ConsumerId,
  type NativeOwner,
} from "../../../fleet/src/nativeization.ts";
import type { DemandSignal } from "./classify.ts";

export interface QueueContext {
  readonly consumerId: ConsumerId;
  readonly outcomeId: string;
  readonly consumerOutcomeDigest: string;
  readonly owner: NativeOwner;
}

export interface DraftEffect {
  readonly action: "created" | "updated" | "unchanged";
  readonly capability: string;
  readonly demandId: string;
  readonly path: string;
}

export const DEMANDS_DIR = "fleet/nativeization/demands";
export const DRAFT_PROHIBITION = "draft-from-authorship: not dispatchable until ratified by the orchestrator";
const CLOSER = "^fleet-capability-demand>}";
const SOURCE_PREFIX = "^authorship-source[";
const NARROWED_PREFIX = "^authorship-narrowed[";

export const isDraftProhibition = (prohibition: string): boolean => prohibition.startsWith("draft-from-authorship:");

function demandFor(queue: QueueContext, capability: string): CapabilityDemandV1 {
  return createCapabilityDemand({
    demandId: `authorship.${capability}`,
    outcomeId: queue.outcomeId,
    candidateId: `authorship.${capability}`,
    consumerId: queue.consumerId,
    owner: queue.owner,
    nativeBoundary: capability,
    failingFixture: `stack-gaps/${capability}.red.test.ts`,
    prohibition: DRAFT_PROHIBITION,
    acceptanceCommand: `bun test stack-gaps/${capability}.red.test.ts`,
    consumerOutcomeDigest: queue.consumerOutcomeDigest,
  });
}

function renderDraft(demand: CapabilityDemandV1, sourceLine: string, narrowedLines: readonly string[]): string {
  const trailer = ["^draft-from-authorship", sourceLine, ...narrowedLines].join("\n");
  return capabilityDemandRn(demand).replace(CLOSER, `${trailer}\n${CLOSER}`);
}

function existingTrailer(bytes: string): { source: string | null; narrowed: readonly string[] } {
  let source: string | null = null;
  const narrowed: string[] = [];
  for (const line of bytes.split("\n")) {
    if (line.startsWith(SOURCE_PREFIX)) source = line;
    else if (line.startsWith(NARROWED_PREFIX)) narrowed.push(line);
  }
  return { source, narrowed };
}

function readIfPresent(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

/**
 * {<A pre-existing record that is not a parser-valid draft — a ratified
 * demand above all — is never rewritten: the loop drafts, and only the
 * orchestrator ratifies (§3's prohibition). ^constraint ^activation-law>}
 */
function isRewritableDraft(bytes: string): boolean {
  try {
    return isDraftProhibition(parseCapabilityDemandRn(bytes).prohibition);
  } catch {
    return false;
  }
}

/**
 * Drafts or updates the ONE queue record a signal names. Idempotence is a
 * byte comparison BEFORE any write; the draft file is the only path this
 * module ever writes.
 */
export function applySignal(
  repoRoot: string,
  queue: QueueContext,
  signal: DemandSignal,
  generatingPath: string,
): DraftEffect | null {
  const capability = signal.capability;
  const demandId = `authorship.${capability}`;
  const recordPath = `${DEMANDS_DIR}/authorship.${capability}.rn`;
  const absolute = join(repoRoot, recordPath);
  const existing = readIfPresent(absolute);
  if (existing !== null && !isRewritableDraft(existing)) {
    return { action: "unchanged", capability, demandId, path: recordPath };
  }

  const provenance = `[${signal.span.startByte},${signal.span.endByte}] ${generatingPath}`;
  let sourceLine: string;
  let narrowed: readonly string[];
  if (signal.kind === "demand") {
    const prior = existing === null ? { source: null, narrowed: [] as const } : existingTrailer(existing);
    sourceLine = `^authorship-source${provenance}`;
    narrowed = prior.narrowed;
  } else {
    if (existing === null) return null;
    const prior = existingTrailer(existing);
    if (prior.source === null) return null;
    sourceLine = prior.source;
    const line = `^authorship-narrowed${provenance}`;
    narrowed = prior.narrowed.includes(line) ? prior.narrowed : [...prior.narrowed, line];
  }

  const bytes = renderDraft(demandFor(queue, capability), sourceLine, narrowed);
  if (existing === bytes) return { action: "unchanged", capability, demandId, path: recordPath };
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, bytes, "utf8");
  return { action: existing === null ? "created" : "updated", capability, demandId, path: recordPath };
}
