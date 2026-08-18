import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import type { KeyLike } from "node:crypto";

import type { AuditIntentInput, AuditResultInput, AuditRecord } from "@soverain/renown-audit";
import {
  gitText,
  repositoryPrivatePaths,
  runSourcePublication,
  sha256,
} from "@soverain/renown-git-transaction";
import { loadRegistryEnvironment } from "@soverain/renown-index";
import {
  ApprovalAuthority,
  PROVENANCE_SIDECAR_PATH,
  RESERVED_PROTOCOL_ATOMS,
  appendProvenanceSidecar,
  inspectInsertionTarget,
  validateProposalPair,
  verifyWrittenManifest,
  type InsertionProposal,
  type ProvenanceRecord,
  type WrittenManifest,
} from "@soverain/renown-provenance";

const APPLY_AUTHOR = "Renown Machine";
const APPLY_EMAIL = "renown-machine@localhost";
const EDITOR_ATTESTATION_MAX_AGE_MS = 30_000;

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))
      .map(([key, child]) => `${JSON.stringify(key)}:${canonicalJson(child)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function rootCommitment(kind: "repository" | "corpus", absolutePath: string): string {
  return createHash("sha256").update(`renown/${kind}-root@1\0`).update(realpathSync(absolutePath)).digest("hex");
}

export interface ApplyAuditSink {
  assertWitnessedIntent(recordHash: string, action: "proposal"): void;
  appendIntent(input: AuditIntentInput): AuditRecord;
  appendResult(input: AuditResultInput): AuditRecord;
}

export interface RegisterProposalRequest {
  readonly repositoryRoot: string;
  readonly corpusRoot: string;
  readonly proposal: InsertionProposal;
  readonly provenance: ProvenanceRecord;
  readonly writtenManifest: WrittenManifest;
}

export interface EditorCleanAttestation {
  readonly schemaVersion: "renown/editor-clean@1";
  readonly targetPath: string;
  readonly baseSha256: string;
  readonly repositoryHead: string;
  readonly saveQueueBarrierDigest: string;
  readonly documentVersion: number;
  readonly clean: true;
  readonly observedAt: string;
}

export interface ApplyProposalRequest {
  readonly proposalDigest: string;
  readonly approvalToken: string;
  readonly editor: EditorCleanAttestation;
}

export type ApplyOutcome =
  | { readonly ok: true; readonly commit: string; readonly targetPath: string; readonly proposalDigest: string }
  | { readonly ok: false; readonly code: string; readonly message: string; readonly quarantined: boolean };

interface RegisteredProposal extends RegisterProposalRequest {
  readonly registeredAt: number;
}

function repoRelative(repositoryRoot: string, absolute: string): string | null {
  const path = relative(repositoryRoot, absolute).split(sep).join("/");
  return path !== "" && !isAbsolute(path) && path !== ".." && !path.startsWith("../") ? path : null;
}

function queueHasTarget(repositoryRoot: string, targetPath: string): boolean {
  const privateRoot = gitText(repositoryRoot, ["rev-parse", "--path-format=absolute", "--git-path", "renown/save-queue"]);
  if (privateRoot === null || !existsSync(privateRoot)) return false;
  try {
    for (const batch of readdirSync(privateRoot).sort()) {
      const batchRoot = join(privateRoot, batch);
      const info = lstatSync(batchRoot);
      if (!info.isDirectory() || info.isSymbolicLink()) return true;
      for (const file of readdirSync(batchRoot).filter((name) => name.endsWith(".json")).sort()) {
        const raw = JSON.parse(readFileSync(join(batchRoot, file), "utf8")) as Record<string, unknown>;
        if (raw["schema"] !== "renown-save-queue/1" || raw["repositoryRoot"] !== repositoryRoot || typeof raw["path"] !== "string") return true;
        if (raw["path"] === targetPath) return true;
        if (!Array.isArray(raw["attachments"] ?? [])) return true;
        if ((raw["attachments"] as unknown[]).some((entry) => entry !== null && typeof entry === "object"
          && (entry as Record<string, unknown>)["path"] === targetPath)) return true;
      }
    }
    return false;
  } catch {
    return true;
  }
}

export class ApplyService {
  readonly #registered = new Map<string, RegisteredProposal>();
  #quarantined = false;

  constructor(
    private readonly approvals: ApprovalAuthority,
    private readonly writtenPublicKey: KeyLike,
    private readonly audit: ApplyAuditSink,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  get quarantined(): boolean { return this.#quarantined; }

  private fail(code: string, message: string): ApplyOutcome {
    return { ok: false, code, message, quarantined: this.#quarantined };
  }

  register(request: RegisterProposalRequest): { readonly proposalDigest: string; readonly approvalToken: string } {
    if (this.#quarantined) throw new Error("APPLY_QUARANTINE: publication service requires operator recovery");
    let repositoryRoot: string;
    let corpusRoot: string;
    try { repositoryRoot = realpathSync(request.repositoryRoot); corpusRoot = realpathSync(request.corpusRoot); }
    catch { throw new Error("APPLY_ROOT: repository/corpus roots do not resolve"); }
    const paths = repositoryPrivatePaths(corpusRoot);
    if (paths === null || paths.repositoryRoot !== repositoryRoot) throw new Error("APPLY_ROOT: repository/corpus relationship is invalid");
    if (rootCommitment("repository", paths.repositoryRoot) !== request.proposal.bindings.repositoryDigest
      || rootCommitment("corpus", corpusRoot) !== request.proposal.bindings.corpusDigest) {
      throw new Error("APPLY_ROOT: proposal root commitments do not match");
    }
    const target = inspectInsertionTarget(paths.repositoryRoot, corpusRoot, join(corpusRoot, request.proposal.targetPath));
    if (!target.ok) throw new Error(`APPLY_TARGET: ${target.message}`);
    if (target.relativePath !== request.proposal.targetPath) throw new Error("APPLY_TARGET: path mismatch");
    validateProposalPair(target.bytes, request.proposal, request.provenance);
    verifyWrittenManifest(this.writtenPublicKey, request.writtenManifest, {
      operation: "propose", path: request.proposal.targetPath, baseSha256: request.proposal.baseSha256,
      bytePosition: request.proposal.bytePosition, insertionPolicy: request.proposal.insertionPolicy,
    }, this.clock());
    if (request.writtenManifest.digest !== request.proposal.bindings.writtenManifestDigest) throw new Error("APPLY_WRITTEN: proposal does not bind Written");
    const environment = loadRegistryEnvironment(corpusRoot, {});
    if (!environment.ok || environment.environment.digest !== request.proposal.bindings.registryDigest) throw new Error("APPLY_REGISTRY: active registry does not match proposal");
    const names = new Set<string>([
      ...environment.environment.tags.keys(), ...environment.environment.entities.keys(), ...environment.environment.propositions.keys(),
    ] as unknown as string[]);
    for (const atom of RESERVED_PROTOCOL_ATOMS) if (names.has(atom)) throw new Error(`APPLY_REGISTRY: reserved protocol collision ${atom}`);
    const head = gitText(paths.repositoryRoot, ["rev-parse", "HEAD"]);
    if (head !== request.proposal.bindings.baseCommit) throw new Error("APPLY_STALE: repository HEAD changed");
    const lockAbsolute = join(corpusRoot, ".renown", "lock.json");
    if (!existsSync(lockAbsolute) || sha256(readFileSync(lockAbsolute)) !== request.proposal.bindings.identityLockDigest) throw new Error("APPLY_LOCK: identity lock does not match proposal");
    this.audit.assertWitnessedIntent(request.proposal.bindings.auditIntentHash, "proposal");
    if (this.#registered.has(request.proposal.proposalDigest)) throw new Error("APPLY_DUPLICATE: proposal is already registered");
    const approvalToken = this.approvals.issue(request.proposal.proposalDigest);
    this.#registered.set(request.proposal.proposalDigest, { ...request, repositoryRoot, corpusRoot, registeredAt: this.clock().getTime() });
    return { proposalDigest: request.proposal.proposalDigest, approvalToken };
  }

  apply(request: ApplyProposalRequest): ApplyOutcome {
    if (this.#quarantined) return this.fail("APPLY_QUARANTINE", "publication service requires operator recovery");
    const registered = this.#registered.get(request.proposalDigest);
    if (registered === undefined) return this.fail("APPLY_UNKNOWN", "proposal is not registered in this service lifetime");
    const proposal = registered.proposal;
    let intent: AuditRecord | null = null;
    try {
      if (request.editor.schemaVersion !== "renown/editor-clean@1" || request.editor.clean !== true
        || request.editor.targetPath !== proposal.targetPath || request.editor.baseSha256 !== proposal.baseSha256
        || request.editor.repositoryHead !== proposal.bindings.baseCommit || !/^[0-9a-f]{64}$/u.test(request.editor.saveQueueBarrierDigest)
        || !Number.isSafeInteger(request.editor.documentVersion) || request.editor.documentVersion < 0
        || !Number.isFinite(Date.parse(request.editor.observedAt))
        || Math.abs(this.clock().getTime() - Date.parse(request.editor.observedAt)) > EDITOR_ATTESTATION_MAX_AGE_MS) {
        return this.fail("APPLY_EDITOR", "fresh clean-editor attestation does not bind the proposal");
      }
      const paths = repositoryPrivatePaths(registered.corpusRoot);
      if (paths === null || paths.repositoryRoot !== registered.repositoryRoot) return this.fail("APPLY_ROOT", "repository moved");
      const targetAbsolute = join(registered.corpusRoot, proposal.targetPath);
      const inspected = inspectInsertionTarget(paths.repositoryRoot, registered.corpusRoot, targetAbsolute);
      if (!inspected.ok || inspected.sha256 !== proposal.baseSha256) return this.fail("APPLY_STALE", inspected.ok ? "target bytes changed" : inspected.message);
      verifyWrittenManifest(this.writtenPublicKey, registered.writtenManifest, {
        operation: "apply", path: proposal.targetPath, baseSha256: proposal.baseSha256,
        bytePosition: proposal.bytePosition, insertionPolicy: proposal.insertionPolicy,
      }, this.clock());
      const validated = validateProposalPair(inspected.bytes, proposal, registered.provenance);
      const targetRepositoryPath = repoRelative(paths.repositoryRoot, inspected.absolutePath);
      const sidecarAbsolute = join(registered.corpusRoot, PROVENANCE_SIDECAR_PATH);
      const sidecarRepositoryPath = repoRelative(paths.repositoryRoot, sidecarAbsolute);
      const lockRepositoryPath = repoRelative(paths.repositoryRoot, join(registered.corpusRoot, ".renown", "lock.json"));
      if (targetRepositoryPath === null || sidecarRepositoryPath === null || lockRepositoryPath === null) return this.fail("APPLY_ROOT", "publication paths leave repository");
      if (queueHasTarget(paths.repositoryRoot, targetRepositoryPath)) return this.fail("APPLY_QUEUE", "target has pending persisted save work");
      let priorSidecar: Buffer | null = null;
      if (existsSync(sidecarAbsolute)) {
        const info = lstatSync(sidecarAbsolute);
        if (!info.isFile() || info.isSymbolicLink()) return this.fail("APPLY_SIDECAR", "provenance sidecar is not a regular file");
        priorSidecar = readFileSync(sidecarAbsolute);
      }
      const sidecar = appendProvenanceSidecar(priorSidecar, registered.provenance);
      intent = this.audit.appendIntent({
        action: "apply",
        timestamp: this.clock().toISOString(),
        sessionId: proposal.bindings.sessionId,
        policyDigest: sha256(`renown/policy-revision@1\0${proposal.bindings.policyRevision}`),
        scopeRevision: proposal.bindings.scopeRevision,
        inputCommitment: sha256(canonicalJson(request.editor)),
        writReceiptDigest: proposal.bindings.writReceiptDigest,
        checkpointDigest: proposal.bindings.checkpointDigest,
        resourceDigest: proposal.proposalDigest,
      });
      this.approvals.consume(request.approvalToken, proposal.proposalDigest);
      this.#registered.delete(proposal.proposalDigest);
      const publication = runSourcePublication({
        corpusRoot: registered.corpusRoot,
        baselineHead: proposal.bindings.baseCommit,
        lockPath: lockRepositoryPath,
        lockSha256: proposal.bindings.identityLockDigest,
        writes: [
          { path: targetRepositoryPath, bytes: validated.final },
          { path: sidecarRepositoryPath, bytes: sidecar },
        ],
        message: `docs(renown-ai): publish approved insertion\n\nRenown-Meta: ${canonicalJson({
          schema: "renown/machine-apply@1", proposalDigest: proposal.proposalDigest,
          provenanceReceiptDigest: proposal.provenanceReceiptDigest, targetPath: proposal.targetPath,
          baseSha256: proposal.baseSha256, finalSha256: proposal.finalSha256,
        })}\n`,
        authorName: APPLY_AUTHOR,
        authorEmail: APPLY_EMAIL,
        timestamp: this.clock().toISOString(),
        validateLocked: () => {
          const current = readFileSync(targetAbsolute);
          if (!current.equals(inspected.bytes)) throw new Error("target changed after approval");
          if (queueHasTarget(paths.repositoryRoot, targetRepositoryPath)) throw new Error("target save queue changed after approval");
        },
      });
      this.audit.appendResult({
        intentHash: intent.recordHash,
        timestamp: this.clock().toISOString(),
        outcome: publication.ok ? "success" : "failure",
        detailsDigest: sha256(canonicalJson(publication.ok
          ? { commit: publication.commit, proposalDigest: proposal.proposalDigest }
          : { code: publication.code, proposalDigest: proposal.proposalDigest })),
      });
      return publication.ok
        ? { ok: true, commit: publication.commit, targetPath: proposal.targetPath, proposalDigest: proposal.proposalDigest }
        : this.fail(publication.code, publication.message);
    } catch (error) {
      this.#registered.delete(request.proposalDigest);
      if (intent !== null) {
        try {
          this.audit.appendResult({
            intentHash: intent.recordHash,
            timestamp: this.clock().toISOString(),
            outcome: "failure",
            detailsDigest: sha256(canonicalJson({ proposalDigest: request.proposalDigest, failure: "apply-exception" })),
          });
        } catch {
          this.#quarantined = true;
        }
      }
      return this.fail("APPLY_FAILED", error instanceof Error ? error.message : "publication failed");
    }
  }
}
