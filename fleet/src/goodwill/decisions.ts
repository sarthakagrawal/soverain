import { goodwillDigest, isSha256, isUtcTimestamp } from "@soverain/goodwill-core";

export type DecisionProtection = "unprotected" | "receipt-gated" | "governance";
export type FleetDecision = "approve" | "reject" | "insufficient";

interface FleetDecisionPacketCommon {
  readonly packetId: string;
  readonly question: string;
  readonly recommendation: "approve" | "reject" | "hold";
  readonly expectedBenefit: string;
  readonly summary: string;
  readonly evidence: readonly string[];
  readonly counterarguments: readonly string[];
  readonly uncertainty: string;
  readonly sensitivity: string;
  readonly baseCommit: string;
  readonly candidateDigest: string;
  readonly exactPaths: readonly string[];
  readonly proposalDigest: string;
  readonly auditDigest: string;
  readonly gateEvidenceDigest: string;
  readonly nonce: string;
  readonly enforcement: "advisory" | "native" | "not-applicable";
  readonly protection: DecisionProtection;
  readonly protectedChangeId?: string;
  readonly rollback: string;
  readonly createdAt: string;
  readonly expiresAt: string;
}

interface LegacyFleetDecisionPacketBody extends FleetDecisionPacketCommon {
  readonly schema: "fleet-decision-packet@1";
  readonly changedLines: number;
}

export interface FleetDecisionPacketBody extends FleetDecisionPacketCommon {
  readonly schema: "fleet-decision-packet@2";
  readonly displayPaths: readonly string[];
  readonly novelChangedLines: number;
  readonly relocatedLines: number;
  readonly relocationEvidenceDigest: string;
  readonly exactChangeManifestDigest: string;
}

export type FleetDecisionPacketV2 = FleetDecisionPacketBody & {
  readonly packetDigest: string;
};

export type FleetDecisionPacket = (LegacyFleetDecisionPacketBody & { readonly packetDigest: string }) | FleetDecisionPacketV2;

export interface DecisionSignature {
  readonly algorithm: "ssh-ed25519";
  readonly namespace: string;
  readonly signature: string;
}

export interface FleetDecisionReceiptBody {
  readonly schema: "fleet-decision-receipt@1";
  readonly receiptId: string;
  readonly packetDigest: string;
  readonly candidateDigest: string;
  readonly principal: string;
  readonly decision: FleetDecision;
  readonly reason: string;
  readonly decisionDurationMs: number;
  readonly decidedAt: string;
  readonly signature?: DecisionSignature;
}

export interface FleetDecisionReceipt extends FleetDecisionReceiptBody {
  readonly receiptDigest: string;
}

function words(value: string): number {
  return value.trim().split(/\s+/u).filter(Boolean).length;
}

function nonEmpty(value: string, path: string): void {
  if (value.trim().length === 0) throw new Error(`${path} must be non-empty`);
}

function exactKeys(value: object, allowed: readonly string[], path: string): void {
  const permitted = new Set(allowed);
  for (const key of Object.keys(value)) if (!permitted.has(key)) throw new Error(`${path}.${key} is not allowed`);
}

function exactRepositoryPath(value: string): boolean {
  return value.length > 0
    && !value.startsWith("/")
    && !value.includes("\\")
    && !value.split("/").some((segment) => segment === "" || segment === "." || segment === "..")
    && !/[?*[\]{}]/u.test(value);
}

export function createDecisionPacket(body: FleetDecisionPacketBody): FleetDecisionPacketV2 {
  exactKeys(body, ["schema", "packetId", "question", "recommendation", "expectedBenefit", "summary", "evidence", "counterarguments", "uncertainty", "sensitivity", "baseCommit", "candidateDigest", "exactPaths", "displayPaths", "novelChangedLines", "relocatedLines", "relocationEvidenceDigest", "exactChangeManifestDigest", "proposalDigest", "auditDigest", "gateEvidenceDigest", "nonce", "enforcement", "protection", "protectedChangeId", "rollback", "createdAt", "expiresAt"], "packet");
  if (body.schema !== "fleet-decision-packet@2") throw new Error("decision packet schema is invalid");
  for (const [path, value] of [["packetId", body.packetId], ["question", body.question], ["expectedBenefit", body.expectedBenefit], ["summary", body.summary], ["uncertainty", body.uncertainty], ["sensitivity", body.sensitivity], ["rollback", body.rollback], ["nonce", body.nonce]] as const) nonEmpty(value, path);
  if (!(body.recommendation === "approve" || body.recommendation === "reject" || body.recommendation === "hold")) throw new Error("decision packet recommendation is invalid");
  if (!(body.enforcement === "advisory" || body.enforcement === "native" || body.enforcement === "not-applicable")) throw new Error("decision packet enforcement is invalid");
  if (!(body.protection === "unprotected" || body.protection === "receipt-gated" || body.protection === "governance")) throw new Error("decision packet protection is invalid");
  if (words(body.summary) > 120) throw new Error("decision packet summary exceeds 120 words");
  if (body.exactPaths.length === 0) throw new Error("decision packet must cover at least one exact path");
  if (new Set(body.exactPaths).size !== body.exactPaths.length || body.exactPaths.some((path) => !exactRepositoryPath(path))) throw new Error("decision packet paths must be unique, exact, repository-relative paths");
  if (body.displayPaths.length === 0 || body.displayPaths.length > 3 || new Set(body.displayPaths).size !== body.displayPaths.length || body.displayPaths.some((path) => !exactRepositoryPath(path))) throw new Error("decision card must display one to three exact affected roots");
  if (body.displayPaths.some((display) => !body.exactPaths.some((path) => path === display || path.startsWith(`${display}/`)))) throw new Error("every displayed root must contain an exact candidate path");
  if (body.novelChangedLines < 0 || body.novelChangedLines > 120 || !Number.isInteger(body.novelChangedLines)) throw new Error("decision packet novel changed lines exceed the 120-line budget");
  if (body.relocatedLines < 0 || !Number.isInteger(body.relocatedLines)) throw new Error("decision packet relocated lines must be a non-negative integer");
  if (body.evidence.length === 0 || body.evidence.length > 3 || body.counterarguments.length === 0 || body.counterarguments.length > 3) throw new Error("decision packet must show one to three evidence items and counterarguments");
  if (body.evidence.some((item) => typeof item !== "string" || item.trim().length === 0) || body.counterarguments.some((item) => typeof item !== "string" || item.trim().length === 0)) throw new Error("decision packet evidence and counterarguments must be non-empty text");
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(body.baseCommit)) throw new Error("baseCommit must be a full Git object id");
  for (const [path, value] of [["candidateDigest", body.candidateDigest], ["relocationEvidenceDigest", body.relocationEvidenceDigest], ["exactChangeManifestDigest", body.exactChangeManifestDigest], ["proposalDigest", body.proposalDigest], ["auditDigest", body.auditDigest], ["gateEvidenceDigest", body.gateEvidenceDigest]] as const) if (!isSha256(value)) throw new Error(`${path} must be sha256`);
  if (!isUtcTimestamp(body.createdAt) || !isUtcTimestamp(body.expiresAt) || Date.parse(body.expiresAt) <= Date.parse(body.createdAt)) throw new Error("decision packet timestamps are invalid");
  if (body.protection === "receipt-gated" && !body.protectedChangeId) throw new Error("receipt-gated decision packet requires protectedChangeId");
  if (body.protection !== "receipt-gated" && body.protectedChangeId !== undefined) throw new Error("protectedChangeId is reserved for receipt-gated packets");
  return Object.freeze({ ...body, packetDigest: goodwillDigest(body) });
}

export function validateDecisionPacket(value: FleetDecisionPacket): FleetDecisionPacket {
  const { packetDigest, ...body } = value;
  if (body.schema === "fleet-decision-packet@2") {
    const recreated = createDecisionPacket(body);
    if (packetDigest !== recreated.packetDigest) throw new Error("decision packet digest mismatch");
    return Object.freeze(value);
  }
  exactKeys(body, ["schema", "packetId", "question", "recommendation", "expectedBenefit", "summary", "evidence", "counterarguments", "uncertainty", "sensitivity", "baseCommit", "candidateDigest", "exactPaths", "changedLines", "proposalDigest", "auditDigest", "gateEvidenceDigest", "nonce", "enforcement", "protection", "protectedChangeId", "rollback", "createdAt", "expiresAt"], "packet");
  if (body.schema !== "fleet-decision-packet@1" || body.exactPaths.length === 0 || body.exactPaths.length > 3 || body.changedLines < 0 || body.changedLines > 120) throw new Error("legacy decision packet is invalid");
  for (const [path, item] of [["packetId", body.packetId], ["question", body.question], ["expectedBenefit", body.expectedBenefit], ["summary", body.summary], ["uncertainty", body.uncertainty], ["sensitivity", body.sensitivity], ["rollback", body.rollback], ["nonce", body.nonce]] as const) nonEmpty(item, path);
  if (words(body.summary) > 120 || !Number.isInteger(body.changedLines)) throw new Error("legacy decision packet exceeds its review budget");
  if (!(body.recommendation === "approve" || body.recommendation === "reject" || body.recommendation === "hold") || !(body.enforcement === "advisory" || body.enforcement === "native" || body.enforcement === "not-applicable") || !(body.protection === "unprotected" || body.protection === "receipt-gated" || body.protection === "governance")) throw new Error("legacy decision packet disposition is invalid");
  if (new Set(body.exactPaths).size !== body.exactPaths.length || body.exactPaths.some((path) => !exactRepositoryPath(path))) throw new Error("legacy decision packet paths are invalid");
  if (body.evidence.length === 0 || body.evidence.length > 3 || body.counterarguments.length === 0 || body.counterarguments.length > 3) throw new Error("legacy decision packet evidence is invalid");
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(body.baseCommit)) throw new Error("legacy baseCommit is invalid");
  for (const digest of [body.candidateDigest, body.proposalDigest, body.auditDigest, body.gateEvidenceDigest]) if (!isSha256(digest)) throw new Error("legacy decision packet digest is invalid");
  if (!isUtcTimestamp(body.createdAt) || !isUtcTimestamp(body.expiresAt) || Date.parse(body.expiresAt) <= Date.parse(body.createdAt)) throw new Error("legacy decision packet timestamps are invalid");
  if ((body.protection === "receipt-gated") !== (body.protectedChangeId !== undefined)) throw new Error("legacy protected change binding is invalid");
  if (packetDigest !== goodwillDigest(body)) throw new Error("decision packet digest mismatch");
  return Object.freeze(value);
}

export function createDecisionReceipt(input: {
  readonly packet: FleetDecisionPacket;
  readonly requestedDecision: FleetDecision;
  readonly principal: string;
  readonly reason: string;
  readonly decisionDurationMs: number;
  readonly decidedAt: string;
  readonly signature?: DecisionSignature;
}): FleetDecisionReceipt {
  const packet = validateDecisionPacket(input.packet);
  if (!isUtcTimestamp(input.decidedAt)) throw new Error("decision receipt time must be RFC3339 UTC");
  if (!Number.isInteger(input.decisionDurationMs) || input.decisionDurationMs < 0) throw new Error("decision duration must be a non-negative integer");
  nonEmpty(input.principal, "principal");
  nonEmpty(input.reason, "reason");
  if (input.signature) {
    if (input.signature.algorithm !== "ssh-ed25519") throw new Error("decision signature algorithm must be ssh-ed25519");
    nonEmpty(input.signature.namespace, "signature.namespace");
    if (!input.signature.signature.startsWith("-----BEGIN SSH SIGNATURE-----") || !input.signature.signature.trimEnd().endsWith("-----END SSH SIGNATURE-----")) throw new Error("decision signature must be an armored SSH signature");
  }
  let decision = input.requestedDecision;
  let reason = input.reason;
  if (packet.schema === "fleet-decision-packet@1") {
    decision = "insufficient";
    reason = "Legacy decision packets are read-only and must be regenerated as fleet-decision-packet@2.";
  } else if (input.decisionDurationMs >= 60_000) {
    decision = "insufficient";
    reason = "The packet exceeded the 60-second decision contract and must be refined.";
  } else if (Date.parse(input.decidedAt) > Date.parse(packet.expiresAt)) {
    decision = "insufficient";
    reason = "The packet expired before decision and must be regenerated.";
  } else if (packet.protection === "governance" && decision === "approve") {
    decision = "insufficient";
    reason = "Governance controls require the repository's direct-human workflow outside this inbox.";
  } else if (packet.protection === "receipt-gated" && decision === "approve" && input.signature === undefined) {
    decision = "insufficient";
    reason = "Receipt-gated approval requires a detached allowlisted human signature.";
  }
  const receiptId = `decision:${goodwillDigest({ packetDigest: packet.packetDigest, principal: input.principal, decidedAt: input.decidedAt })}`;
  const body: FleetDecisionReceiptBody = {
    schema: "fleet-decision-receipt@1",
    receiptId,
    packetDigest: packet.packetDigest,
    candidateDigest: packet.candidateDigest,
    principal: input.principal,
    decision,
    reason,
    decisionDurationMs: input.decisionDurationMs,
    decidedAt: input.decidedAt,
    ...(decision === "approve" && packet.protection === "receipt-gated" && input.signature ? { signature: input.signature } : {}),
  };
  return Object.freeze({ ...body, receiptDigest: goodwillDigest(body) });
}

/** Exact bytes signed before the detached signature is attached to the final receipt. */
export function decisionReceiptSigningBody(input: {
  readonly packet: FleetDecisionPacket;
  readonly principal: string;
  readonly reason: string;
  readonly decisionDurationMs: number;
  readonly decidedAt: string;
}): FleetDecisionReceiptBody {
  const packet = validateDecisionPacket(input.packet);
  if (packet.schema === "fleet-decision-packet@1") throw new Error("legacy decision packets are read-only and cannot be signed");
  nonEmpty(input.principal, "principal");
  nonEmpty(input.reason, "reason");
  if (!Number.isInteger(input.decisionDurationMs) || input.decisionDurationMs < 0 || input.decisionDurationMs >= 60_000) throw new Error("only a decision made within 60 seconds can be signed");
  if (!isUtcTimestamp(input.decidedAt) || Date.parse(input.decidedAt) > Date.parse(packet.expiresAt)) throw new Error("only an unexpired decision can be signed");
  const receiptId = `decision:${goodwillDigest({ packetDigest: packet.packetDigest, principal: input.principal, decidedAt: input.decidedAt })}`;
  return Object.freeze({
    schema: "fleet-decision-receipt@1",
    receiptId,
    packetDigest: packet.packetDigest,
    candidateDigest: packet.candidateDigest,
    principal: input.principal,
    decision: "approve",
    reason: input.reason,
    decisionDurationMs: input.decisionDurationMs,
    decidedAt: input.decidedAt,
  });
}

export function validateDecisionReceipt(receipt: FleetDecisionReceipt): FleetDecisionReceipt {
  const { receiptDigest, ...body } = receipt;
  exactKeys(receipt, ["schema", "receiptId", "packetDigest", "candidateDigest", "principal", "decision", "reason", "decisionDurationMs", "decidedAt", "signature", "receiptDigest"], "receipt");
  if (body.schema !== "fleet-decision-receipt@1" || !(body.decision === "approve" || body.decision === "reject" || body.decision === "insufficient")) throw new Error("decision receipt schema or decision is invalid");
  for (const [path, value] of [["packetDigest", body.packetDigest], ["candidateDigest", body.candidateDigest]] as const) if (!isSha256(value)) throw new Error(`${path} must be sha256`);
  nonEmpty(body.receiptId, "receiptId"); nonEmpty(body.principal, "principal"); nonEmpty(body.reason, "reason");
  if (!isUtcTimestamp(body.decidedAt) || !Number.isInteger(body.decisionDurationMs) || body.decisionDurationMs < 0) throw new Error("decision receipt timing is invalid");
  if (body.decision === "approve" && body.signature) {
    if (body.signature.algorithm !== "ssh-ed25519" || body.signature.namespace.trim().length === 0 || !body.signature.signature.startsWith("-----BEGIN SSH SIGNATURE-----") || !body.signature.signature.trimEnd().endsWith("-----END SSH SIGNATURE-----")) throw new Error("decision receipt signature is invalid");
  }
  if (receiptDigest !== goodwillDigest(body)) throw new Error("decision receipt digest mismatch");
  return Object.freeze(receipt);
}

export function protectedControllerHandoff(packetInput: FleetDecisionPacket, receipt: FleetDecisionReceipt): readonly string[] | null {
  const packet = validateDecisionPacket(packetInput);
  receipt = validateDecisionReceipt(receipt);
  if (receipt.packetDigest !== packet.packetDigest || receipt.candidateDigest !== packet.candidateDigest || receipt.decision !== "approve") return null;
  if (packet.protection !== "receipt-gated" || !packet.protectedChangeId || !receipt.signature) return null;
  return Object.freeze(["bun", "run", "fleet:protected-change", "--", "verify", "--change", packet.protectedChangeId]);
}
