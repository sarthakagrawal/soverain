import type { AuditIntentInput, AuditRecord, AuditResultInput } from "@soverain/renown-audit";

import type { AgentAuditAuthority, ApplyAuthority, EditorCleanAttestation } from "./certified.js";
import { LmStudioError } from "./lm-studio.js";
import { rpcObject, syncRpc } from "./rpc.js";

const HEX_64 = /^[0-9a-f]{64}$/u;

export class AgentAuditRpcAuthority implements AgentAuditAuthority {
  constructor(readonly socketPath: string, private readonly expectedUid?: number) {
    if (socketPath === "") throw new Error("audit socket path is required");
  }

  status(): Record<string, unknown> {
    const status = rpcObject(syncRpc(this.socketPath, "status", {}, 10_000, this.expectedUid), "audit status");
    if (status["schemaVersion"] !== "renown/audit-status@2" || status["healthy"] !== true
      || !Number.isSafeInteger(status["latestWitnessedSequence"]) || !Array.isArray(status["pendingIntentHashes"])) {
      throw new LmStudioError("AI_AUDIT", "Audit authority did not provide healthy witnessed v2 status.");
    }
    return status;
  }

  witnessHealth(): Record<string, unknown> {
    const hello = rpcObject(syncRpc(this.socketPath, "hello", {}, 10_000, this.expectedUid), "audit hello");
    if (hello["protocol"] !== "renown-audit/2" || hello["witnessedAudit"] !== true
      || typeof hello["witnessEvidenceDigest"] !== "string" || !HEX_64.test(hello["witnessEvidenceDigest"])) {
      throw new LmStudioError("AI_AUDIT", "Audit authority could not prove live authenticated witness access.");
    }
    return hello;
  }

  assertWitnessedIntent(recordHash: string, action: "proposal"): void {
    const result = rpcObject(syncRpc(this.socketPath, "intent.assert", { recordHash, action }, 10_000, this.expectedUid), "audit assertion");
    if (result["witnessed"] !== true) throw new LmStudioError("AI_AUDIT", "Audit authority did not attest the proposal intent.");
  }

  appendIntent(input: AuditIntentInput): AuditRecord {
    const record = rpcObject(syncRpc(this.socketPath, "intent.append", input, 10_000, this.expectedUid), "audit intent");
    if (record["phase"] !== "intent" || typeof record["recordHash"] !== "string" || !HEX_64.test(record["recordHash"])) {
      throw new LmStudioError("AI_AUDIT", "Audit authority returned an invalid intent.");
    }
    return record as unknown as AuditRecord;
  }

  appendResult(input: AuditResultInput): AuditRecord {
    const record = rpcObject(syncRpc(this.socketPath, "result.append", input, 10_000, this.expectedUid), "audit result");
    if (record["phase"] !== "result" || record["intentHash"] !== input.intentHash
      || typeof record["recordHash"] !== "string" || !HEX_64.test(record["recordHash"])) {
      throw new LmStudioError("AI_AUDIT", "Audit authority returned an invalid result.");
    }
    return record as unknown as AuditRecord;
  }

  storeReceipt(receipt: Parameters<AgentAuditAuthority["storeReceipt"]>[0]): void {
    const result = rpcObject(syncRpc(this.socketPath, "receipt.put", receipt, 10_000, this.expectedUid), "access receipt storage");
    if (result["digest"] !== receipt.digest) throw new LmStudioError("AI_AUDIT", "Audit authority did not durably bind the access receipt.");
  }

  receiptInventory(): unknown {
    const result = rpcObject(syncRpc(this.socketPath, "receipt.list", {}, 10_000, this.expectedUid), "access receipt inventory");
    if (result["schemaVersion"] !== "renown/access-receipt-inventory@1" || !Array.isArray(result["receipts"])) {
      throw new LmStudioError("AI_AUDIT", "Audit authority returned an invalid access receipt inventory.");
    }
    return result;
  }
}

export class ApplyRpcAuthority implements ApplyAuthority {
  constructor(readonly socketPath: string, private readonly expectedWrittenPublicKeyDigest: string, private readonly expectedUid?: number) {
    if (socketPath === "") throw new Error("apply socket path is required");
  }

  status(): Record<string, unknown> {
    const hello = rpcObject(syncRpc(this.socketPath, "hello", {}, 10_000, this.expectedUid), "apply hello");
    if (hello["protocol"] !== "renown-apply/1" || hello["insertionOnly"] !== true
      || hello["modelAccess"] !== false || hello["writtenPublicKeyDigest"] !== this.expectedWrittenPublicKeyDigest
      || typeof hello["quarantined"] !== "boolean") {
      throw new LmStudioError("AI_APPLY", "Apply authority did not provide the insertion-only protocol contract.");
    }
    return hello;
  }

  async register(request: Parameters<ApplyAuthority["register"]>[0]): Promise<{ readonly proposalDigest: string; readonly approvalToken: string }> {
    const value = rpcObject(syncRpc(this.socketPath, "proposal.register", request, 30_000, this.expectedUid), "proposal registration");
    if (value["proposalDigest"] !== request.proposal.proposalDigest || typeof value["approvalToken"] !== "string" || value["approvalToken"] === "") {
      throw new LmStudioError("AI_APPLY", "Apply authority returned an invalid single-use approval.");
    }
    return value as unknown as { readonly proposalDigest: string; readonly approvalToken: string };
  }

  async apply(request: { readonly proposalDigest: string; readonly approvalToken: string; readonly editor: EditorCleanAttestation }): Promise<unknown> {
    return syncRpc(this.socketPath, "proposal.apply", request, 60_000, this.expectedUid);
  }
}
