import {
  occurrenceLexeme,
  parseDocument,
  profileForPath,
  type RagId,
  type RenownGraph,
  type SequenceId,
  type SequenceRecord,
} from "@soverain/renown-core";

import { canonicalJson, exactKeys, HEX_64, isUtf8Boundary, object, SAFE_ID, sha256, strictUtf8 } from "./common.js";
import type { InsertionPolicy, WrittenManifest } from "./written.js";

export const MACHINE_PROVENANCE_ATOM = "machine-provenance";
export const MACHINE_ZONE_ATOM = "machine-zone";
export const MACHINE_PROVENANCE_POINTER = 1;
export const PROVENANCE_SIDECAR_PATH = ".renown/provenance/1.json";
export const RESERVED_PROTOCOL_ATOMS = Object.freeze([MACHINE_PROVENANCE_ATOM, MACHINE_ZONE_ATOM] as const);

export type ProposalModel = "local-math" | "local-writer" | "mixed";

export interface ProposalBindings {
  readonly repositoryDigest: string;
  readonly corpusDigest: string;
  readonly baseCommit: string;
  readonly registryDigest: string;
  readonly identityLockDigest: string;
  readonly writtenManifestDigest: string;
  readonly scopeRevision: string;
  readonly policyRevision: string;
  readonly checkpointDigest: string;
  readonly writReceiptDigest: string | null;
  readonly auditIntentHash: string;
  readonly sessionId: string;
  readonly model: ProposalModel;
  readonly endpoint: string;
}

export interface ProvenanceRecordBody extends ProposalBindings {
  readonly schemaVersion: "renown/machine-provenance-record@1";
  readonly provenancePointer: 1;
  readonly targetPath: string;
  readonly baseSha256: string;
  readonly bytePosition: number;
  readonly insertionPolicy: InsertionPolicy;
  readonly insertionSha256: string;
  readonly finalSha256: string;
  readonly sequenceCount: number;
  readonly createdAt: string;
}

export interface ProvenanceRecord extends ProvenanceRecordBody {
  readonly digest: string;
}

export interface InsertionProposal {
  readonly schemaVersion: "renown/insertion-proposal@1";
  readonly targetPath: string;
  readonly baseSha256: string;
  readonly bytePosition: number;
  readonly insertionPolicy: InsertionPolicy;
  readonly insertionBase64: string;
  readonly insertionSha256: string;
  readonly finalSha256: string;
  readonly sequenceCount: number;
  readonly provenanceReceiptDigest: string;
  readonly bindings: ProposalBindings;
  readonly proposalDigest: string;
}

export type ProposalOutcome =
  | { readonly ok: true; readonly proposal: InsertionProposal; readonly provenance: ProvenanceRecord }
  | { readonly ok: false; readonly code: string; readonly message: string };

function fail(code: string, message: string): ProposalOutcome {
  return { ok: false, code, message };
}

function isTextSequence(graph: RenownGraph, record: SequenceRecord): boolean {
  return record.span !== null && record.virtualKind === null && !graph.ragIds.has(record.id as RagId);
}

function sequences(graph: RenownGraph): readonly SequenceRecord[] {
  return [...graph.sequences.values()].filter((record) => isTextSequence(graph, record));
}

function directRag(graph: RenownGraph, record: SequenceRecord, name: string): boolean {
  return record.sequence[2].some((id) => {
    const occurrence = occurrenceLexeme(graph, id as RagId);
    return occurrence.name as unknown as string === name
      && occurrence.modifier?.kind === "scalar"
      && occurrence.modifier.value as unknown as string === "1";
  });
}

function reservedAtoms(graph: RenownGraph): readonly string[] {
  const found = new Set<string>();
  for (const id of graph.ragIds) {
    const name = occurrenceLexeme(graph, id).name as unknown as string;
    if ((RESERVED_PROTOCOL_ATOMS as readonly string[]).includes(name)) found.add(name);
  }
  return [...found].sort();
}

function topLevel(graph: RenownGraph, record: SequenceRecord): boolean {
  const parent = record.sequence[0] === null ? null : graph.sequences.get(record.sequence[0]);
  return parent?.virtualKind === "document";
}

function whitespaceOutsideTopLevel(source: Buffer, graph: RenownGraph): boolean {
  const spans = sequences(graph)
    .filter((record) => topLevel(graph, record))
    .map((record) => record.span!)
    .sort((left, right) => left.startByte - right.startByte);
  if (spans.length === 0) return false;
  let cursor = 0;
  for (const span of spans) {
    if (span.startByte < cursor || !/^\s*$/u.test(source.subarray(cursor, span.startByte).toString("utf8"))) return false;
    cursor = span.endByte;
  }
  return /^\s*$/u.test(source.subarray(cursor).toString("utf8"));
}

function anchorSet(graph: RenownGraph, includeInside: boolean): ReadonlySet<number> {
  const result = new Set<number>();
  for (const record of sequences(graph)) {
    const span = record.span!;
    result.add(span.startByte);
    result.add(span.endByte);
    if (includeInside) {
      result.add(span.startByte + 2);
      result.add(span.endByte - 2);
    }
  }
  return result;
}

function validAnchor(before: Buffer, graph: RenownGraph, position: number, policy: InsertionPolicy): boolean {
  if (!isUtf8Boundary(before, position)) return false;
  if (policy === "top-level") {
    if (position === 0 || position === before.length) return true;
    return sequences(graph).some((record) => topLevel(graph, record)
      && (record.span!.startByte === position || record.span!.endByte === position));
  }
  if (policy === "any-valid-point") {
    return position === 0 || position === before.length || anchorSet(graph, true).has(position);
  }

  const zones = sequences(graph).filter((record) => directRag(graph, record, MACHINE_ZONE_ATOM));
  if (zones.some((outer) => zones.some((inner) => outer.id !== inner.id
    && inner.span!.startByte > outer.span!.startByte && inner.span!.endByte < outer.span!.endByte))) return false;
  const containing = zones.filter((zone) => !directRag(graph, zone, MACHINE_PROVENANCE_ATOM)
    && position > zone.span!.startByte + 1 && position < zone.span!.endByte - 1);
  if (containing.length !== 1) return false;
  const zone = containing[0]!;
  const allowed = new Set<number>([zone.span!.startByte + 2, zone.span!.endByte - 2]);
  for (const child of sequences(graph)) {
    if (child.sequence[0] === zone.id) {
      allowed.add(child.span!.startByte);
      allowed.add(child.span!.endByte);
    }
  }
  return allowed.has(position);
}

function injectProvenance(source: Buffer, graph: RenownGraph): Buffer | null {
  const insertions = sequences(graph)
    .map((record) => record.span!.endByte - 2)
    .sort((left, right) => right - left);
  let result = Buffer.from(source);
  const marker = Buffer.from(` ^${MACHINE_PROVENANCE_ATOM}${String(MACHINE_PROVENANCE_POINTER)}`, "utf8");
  for (const position of insertions) {
    if (!result.subarray(position, position + 2).equals(Buffer.from(">}"))) return null;
    result = Buffer.concat([result.subarray(0, position), marker, result.subarray(position)]);
  }
  return result;
}

function validBinding(bindings: ProposalBindings): boolean {
  return HEX_64.test(bindings.repositoryDigest) && HEX_64.test(bindings.corpusDigest)
    && /^[0-9a-f]{40,64}$/u.test(bindings.baseCommit)
    && HEX_64.test(bindings.registryDigest) && HEX_64.test(bindings.identityLockDigest)
    && HEX_64.test(bindings.writtenManifestDigest) && HEX_64.test(bindings.checkpointDigest)
    && (bindings.writReceiptDigest === null || HEX_64.test(bindings.writReceiptDigest))
    && HEX_64.test(bindings.auditIntentHash)
    && SAFE_ID.test(bindings.scopeRevision) && SAFE_ID.test(bindings.policyRevision) && SAFE_ID.test(bindings.sessionId)
    && (bindings.model === "local-math" || bindings.model === "local-writer" || bindings.model === "mixed")
    && bindings.endpoint.length > 0 && bindings.endpoint.length <= 512 && !/[\0\r\n]/u.test(bindings.endpoint);
}

function proposalBody(proposal: Omit<InsertionProposal, "proposalDigest">): Omit<InsertionProposal, "proposalDigest"> {
  return proposal;
}

export interface CreateProposalInput {
  readonly targetPath: string;
  readonly before: Buffer;
  readonly modelOutput: Buffer;
  readonly bytePosition: number;
  readonly insertionPolicy: InsertionPolicy;
  readonly registryNames: ReadonlySet<string>;
  readonly writtenManifest: WrittenManifest;
  readonly bindings: ProposalBindings;
  readonly createdAt: string;
}

export function createInsertionProposal(input: CreateProposalInput): ProposalOutcome {
  if (!input.targetPath.endsWith(".rn") || profileForPath(input.targetPath) === null || input.targetPath.length > 4096) {
    return fail("RP001", "proposal target must be a native .rn path");
  }
  if (!validBinding(input.bindings) || input.bindings.writtenManifestDigest !== input.writtenManifest.digest) {
    return fail("RP002", "proposal bindings are invalid or do not match Written");
  }
  if (input.writtenManifest.path !== input.targetPath || input.writtenManifest.baseSha256 !== sha256(input.before)
    || input.writtenManifest.bytePosition !== input.bytePosition || input.writtenManifest.insertionPolicy !== input.insertionPolicy) {
    return fail("RP002", "Written does not bind this exact target");
  }
  for (const reserved of RESERVED_PROTOCOL_ATOMS) {
    if (input.registryNames.has(reserved)) return fail("RP003", `active registry declares reserved protocol atom ${reserved}`);
  }
  const beforeText = strictUtf8(input.before);
  const outputText = strictUtf8(input.modelOutput);
  if (beforeText === null || outputText === null) return fail("RP004", "proposal inputs must be strict UTF-8 without BOM");
  const targetProfile = profileForPath(input.targetPath)!;
  const beforeParsed = parseDocument(beforeText, { documentId: input.targetPath as never, profile: targetProfile });
  if (!beforeParsed.ok) return fail("RP005", "target document does not parse");
  if (!validAnchor(input.before, beforeParsed.graph, input.bytePosition, input.insertionPolicy)) {
    return fail("RP006", "byte position is not an allowed parser-derived insertion anchor");
  }

  const outputParsed = parseDocument(outputText, { documentId: "proposal.rn" as never, profile: targetProfile });
  if (!outputParsed.ok || !whitespaceOutsideTopLevel(input.modelOutput, outputParsed.graph)) {
    return fail("RP007", "model output must contain only complete top-level Renown sequences and whitespace");
  }
  const reserved = reservedAtoms(outputParsed.graph);
  if (reserved.length > 0) return fail("RP008", `model output emitted reserved protocol atom(s): ${reserved.join(", ")}`);
  const wrapped = injectProvenance(input.modelOutput, outputParsed.graph);
  if (wrapped === null) return fail("RP009", "parser sequence boundary did not match the canonical closing delimiter");
  const wrappedText = strictUtf8(wrapped);
  if (wrappedText === null) return fail("RP009", "trusted provenance injection produced invalid UTF-8");
  const wrappedParsed = parseDocument(wrappedText, { documentId: "approved-insertion.rn" as never, profile: targetProfile });
  if (!wrappedParsed.ok) return fail("RP009", "trusted provenance injection did not parse");
  const wrappedSequences = sequences(wrappedParsed.graph);
  if (wrappedSequences.length === 0 || wrappedSequences.some((record) => !directRag(wrappedParsed.graph, record, MACHINE_PROVENANCE_ATOM))) {
    return fail("RP010", "not every inserted sequence has direct canonical machine provenance");
  }
  const finalBytes = Buffer.concat([input.before.subarray(0, input.bytePosition), wrapped, input.before.subarray(input.bytePosition)]);
  const finalText = strictUtf8(finalBytes);
  if (finalText === null || !parseDocument(finalText, { documentId: input.targetPath as never, profile: targetProfile }).ok) {
    return fail("RP011", "the insertion does not produce a valid target document");
  }

  const insertionSha256 = sha256(wrapped);
  const finalSha256 = sha256(finalBytes);
  const provenanceBody: ProvenanceRecordBody = {
    schemaVersion: "renown/machine-provenance-record@1",
    provenancePointer: 1,
    targetPath: input.targetPath,
    baseSha256: sha256(input.before),
    bytePosition: input.bytePosition,
    insertionPolicy: input.insertionPolicy,
    insertionSha256,
    finalSha256,
    sequenceCount: wrappedSequences.length,
    createdAt: input.createdAt,
    ...input.bindings,
  };
  const provenance: ProvenanceRecord = Object.freeze({ ...provenanceBody, digest: sha256(canonicalJson(provenanceBody)) });
  const body: Omit<InsertionProposal, "proposalDigest"> = {
    schemaVersion: "renown/insertion-proposal@1",
    targetPath: input.targetPath,
    baseSha256: sha256(input.before),
    bytePosition: input.bytePosition,
    insertionPolicy: input.insertionPolicy,
    insertionBase64: wrapped.toString("base64"),
    insertionSha256,
    finalSha256,
    sequenceCount: wrappedSequences.length,
    provenanceReceiptDigest: provenance.digest,
    bindings: Object.freeze({ ...input.bindings }),
  };
  return { ok: true, proposal: Object.freeze({ ...body, proposalDigest: sha256(canonicalJson(proposalBody(body))) }), provenance };
}

export function applyInsertionBytes(before: Buffer, proposal: InsertionProposal): Buffer {
  if (sha256(before) !== proposal.baseSha256 || !isUtf8Boundary(before, proposal.bytePosition)) {
    throw new Error("RP_STALE: target bytes or insertion position changed");
  }
  const insertion = Buffer.from(proposal.insertionBase64, "base64");
  if (insertion.toString("base64") !== proposal.insertionBase64 || sha256(insertion) !== proposal.insertionSha256) {
    throw new Error("RP_BINDING: proposal insertion bytes do not match their digest");
  }
  const final = Buffer.concat([before.subarray(0, proposal.bytePosition), insertion, before.subarray(proposal.bytePosition)]);
  if (sha256(final) !== proposal.finalSha256
    || !final.subarray(0, proposal.bytePosition).equals(before.subarray(0, proposal.bytePosition))
    || !final.subarray(proposal.bytePosition + insertion.length).equals(before.subarray(proposal.bytePosition))) {
    throw new Error("RP_INVARIANT: insertion-only prefix/suffix invariant failed");
  }
  return final;
}

export function validateFinalProvenance(final: Buffer, proposal: InsertionProposal): void {
  const source = strictUtf8(final);
  const profile = profileForPath(proposal.targetPath);
  if (source === null || profile === null) throw new Error("RP_FINAL: final source is not strict native Renown");
  const parsed = parseDocument(source, { documentId: proposal.targetPath as never, profile });
  if (!parsed.ok) throw new Error("RP_FINAL: final source does not parse");
  const insertion = Buffer.from(proposal.insertionBase64, "base64");
  const insertionSource = strictUtf8(insertion);
  if (insertionSource === null) throw new Error("RP_FINAL: insertion is not strict UTF-8");
  const insertionParsed = parseDocument(insertionSource, { documentId: "approved-insertion.rn" as never, profile });
  if (!insertionParsed.ok || !whitespaceOutsideTopLevel(insertion, insertionParsed.graph)) {
    throw new Error("RP_FINAL: insertion contains bytes outside complete sequences");
  }
  const insertionSequences = sequences(insertionParsed.graph);
  if (reservedAtoms(insertionParsed.graph).some((name) => name === MACHINE_ZONE_ATOM)
    || insertionSequences.length !== proposal.sequenceCount
    || insertionSequences.some((record) => !directRag(insertionParsed.graph, record, MACHINE_PROVENANCE_ATOM))) {
    throw new Error("RP_FINAL: insertion provenance payload is invalid");
  }
  const start = proposal.bytePosition;
  const end = start + insertion.length;
  const covered = sequences(parsed.graph).filter((record) => record.span!.startByte >= start && record.span!.endByte <= end);
  if (covered.length !== proposal.sequenceCount || covered.some((record) => !directRag(parsed.graph, record, MACHINE_PROVENANCE_ATOM))) {
    throw new Error("RP_FINAL: inserted sequence provenance coverage failed");
  }
}

const BINDING_KEYS = [
  "repositoryDigest", "corpusDigest", "baseCommit", "registryDigest", "identityLockDigest",
  "writtenManifestDigest", "scopeRevision", "policyRevision", "checkpointDigest", "writReceiptDigest",
  "auditIntentHash", "sessionId", "model", "endpoint",
] as const;
const PROPOSAL_KEYS = [
  "schemaVersion", "targetPath", "baseSha256", "bytePosition", "insertionPolicy", "insertionBase64",
  "insertionSha256", "finalSha256", "sequenceCount", "provenanceReceiptDigest", "bindings", "proposalDigest",
] as const;
const PROVENANCE_KEYS = [
  "schemaVersion", "provenancePointer", "targetPath", "baseSha256", "bytePosition", "insertionPolicy",
  "insertionSha256", "finalSha256", "sequenceCount", "createdAt", ...BINDING_KEYS, "digest",
] as const;

/** Strict hostile-input validation used again by the publication authority. */
export function validateProposalPair(before: Buffer, proposalValue: unknown, provenanceValue: unknown): {
  readonly proposal: InsertionProposal;
  readonly provenance: ProvenanceRecord;
  readonly final: Buffer;
} {
  const proposalObject = object(proposalValue);
  const provenanceObject = object(provenanceValue);
  if (proposalObject === null || !exactKeys(proposalObject, PROPOSAL_KEYS)
    || provenanceObject === null || !exactKeys(provenanceObject, PROVENANCE_KEYS)) {
    throw new Error("RP_SCHEMA: proposal or provenance envelope has unexpected fields");
  }
  const proposal = proposalValue as InsertionProposal;
  const provenance = provenanceValue as ProvenanceRecord;
  const bindingsObject = object(proposal.bindings);
  if (proposal.schemaVersion !== "renown/insertion-proposal@1" || bindingsObject === null
    || !exactKeys(bindingsObject, BINDING_KEYS) || !validBinding(proposal.bindings)
    || typeof proposal.targetPath !== "string" || !proposal.targetPath.endsWith(".rn") || profileForPath(proposal.targetPath) === null
    || !HEX_64.test(proposal.baseSha256) || !Number.isSafeInteger(proposal.bytePosition) || proposal.bytePosition < 0
    || (proposal.insertionPolicy !== "machine-zones" && proposal.insertionPolicy !== "top-level" && proposal.insertionPolicy !== "any-valid-point")
    || typeof proposal.insertionBase64 !== "string" || !HEX_64.test(proposal.insertionSha256)
    || !HEX_64.test(proposal.finalSha256) || !Number.isSafeInteger(proposal.sequenceCount) || proposal.sequenceCount < 1
    || proposal.sequenceCount > 100_000 || !HEX_64.test(proposal.provenanceReceiptDigest) || !HEX_64.test(proposal.proposalDigest)) {
    throw new Error("RP_SCHEMA: invalid proposal fields");
  }
  const insertion = Buffer.from(proposal.insertionBase64, "base64");
  if (insertion.length > 16 * 1024 * 1024 || insertion.toString("base64") !== proposal.insertionBase64
    || sha256(insertion) !== proposal.insertionSha256) throw new Error("RP_BINDING: insertion bytes do not match proposal");
  const { proposalDigest, ...proposalWithoutDigest } = proposal;
  if (sha256(canonicalJson(proposalWithoutDigest)) !== proposalDigest) throw new Error("RP_BINDING: proposal digest does not verify");

  const { digest, ...provenanceBody } = provenance;
  if (provenance.schemaVersion !== "renown/machine-provenance-record@1" || provenance.provenancePointer !== 1
    || !HEX_64.test(digest) || sha256(canonicalJson(provenanceBody)) !== digest || digest !== proposal.provenanceReceiptDigest
    || !Number.isFinite(Date.parse(provenance.createdAt)) || provenance.targetPath !== proposal.targetPath
    || provenance.baseSha256 !== proposal.baseSha256 || provenance.bytePosition !== proposal.bytePosition
    || provenance.insertionPolicy !== proposal.insertionPolicy || provenance.insertionSha256 !== proposal.insertionSha256
    || provenance.finalSha256 !== proposal.finalSha256 || provenance.sequenceCount !== proposal.sequenceCount
    || canonicalJson(Object.fromEntries(BINDING_KEYS.map((key) => [key, provenance[key]]))) !== canonicalJson(proposal.bindings)) {
    throw new Error("RP_BINDING: provenance receipt does not bind the proposal");
  }
  const final = applyInsertionBytes(before, proposal);
  validateFinalProvenance(final, proposal);
  return { proposal, provenance, final };
}

export function appendProvenanceSidecar(existing: Buffer | null, record: ProvenanceRecord): Buffer {
  const recordObject = object(record);
  if (recordObject === null || !exactKeys(recordObject, PROVENANCE_KEYS)) throw new Error("RP_SIDECAR: new provenance record is invalid");
  const { digest: recordDigest, ...recordBody } = record;
  if (!HEX_64.test(recordDigest) || sha256(canonicalJson(recordBody)) !== recordDigest) throw new Error("RP_SIDECAR: new provenance record does not verify");
  let records: ProvenanceRecord[] = [];
  if (existing !== null) {
    const source = strictUtf8(existing);
    if (source === null) throw new Error("RP_SIDECAR: provenance sidecar is not strict UTF-8");
    let parsed: unknown;
    try { parsed = JSON.parse(source) as unknown; } catch { throw new Error("RP_SIDECAR: provenance sidecar is invalid JSON"); }
    const root = parsed as { schemaVersion?: unknown; records?: unknown };
    if (root.schemaVersion !== "renown/machine-provenance@1" || !Array.isArray(root.records)) {
      throw new Error("RP_SIDECAR: provenance sidecar has the wrong schema");
    }
    records = root.records as ProvenanceRecord[];
    for (const prior of records) {
      const priorObject = object(prior);
      if (priorObject === null || !exactKeys(priorObject, PROVENANCE_KEYS)) throw new Error("RP_SIDECAR: prior provenance record is invalid");
      const { digest, ...body } = prior;
      if (!HEX_64.test(digest) || sha256(canonicalJson(body)) !== digest) throw new Error("RP_SIDECAR: prior provenance record is invalid");
    }
  }
  if (records.some((prior) => prior.digest === record.digest)) throw new Error("RP_SIDECAR: duplicate provenance receipt");
  return Buffer.from(`${JSON.stringify({ schemaVersion: "renown/machine-provenance@1", records: [...records, record] }, null, 2)}\n`, "utf8");
}
