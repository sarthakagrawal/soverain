import { randomBytes, type KeyLike } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";

import { ground, scope, type GroundedScope } from "@soverain/harkness-core";
import { LocalBroker } from "@soverain/harkness-run";
import { commitInput, type AuditIntentInput, type AuditRecord, type AuditResultInput } from "@soverain/renown-audit";
import { CheckpointStore, type CheckpointSummary, type RestoreReport } from "@soverain/renown-checkpoint";
import { gitBytes, gitText, repositoryPrivatePaths, sha256 } from "@soverain/renown-git-transaction";
import { loadRegistryEnvironment } from "@soverain/renown-index";
import {
  createInsertionProposal,
  inspectInsertionTarget,
  issueWrittenManifest,
  rootCommitment,
  type InsertionPolicy,
  type InsertionProposal,
  type ProvenanceRecord,
  type WrittenManifest,
} from "@soverain/renown-provenance";
import { openLibrary, systemGitRunner } from "@soverain/writ-core";
import { humanVocabulary, selectRenownRead, type RagQuery, type RenownReadOutcome } from "@soverain/writ-renown";

import { LmStudioError, type GenerateRequest, type GenerateResult, type TaskKind } from "./lm-studio.js";

const HEX_64 = /^[0-9a-f]{64}$/u;
const SAFE_ID = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u;
const EDITOR_ATTESTATION_MAX_AGE_MS = 30_000;

export interface CertifiedPrerequisites {
  readonly nativeHarkness: boolean;
  readonly sessionRevocation: boolean;
  readonly writRenown: boolean;
  readonly writtenEnforcement: boolean;
  readonly auditV2: boolean;
  readonly identityCheckpoints: boolean;
  readonly witnessedAudit: boolean;
}

export interface CertifiedStatus {
  readonly certified: boolean;
  readonly prerequisites: CertifiedPrerequisites;
  readonly evidence: Readonly<Record<string, string>>;
  readonly quarantined: boolean;
}

export interface AgentAuditAuthority {
  assertWitnessedIntent(recordHash: string, action: "proposal"): void;
  appendIntent(input: AuditIntentInput): AuditRecord;
  appendResult(input: AuditResultInput): AuditRecord;
  storeReceipt(receipt: GovernedReceipt): void;
  receiptInventory(): unknown;
}

export interface NativeRevocationEvidence {
  readonly schemaVersion: "renown/native-revocation@1";
  readonly sessionId: string;
  readonly enforcement: "native";
  readonly cgroupEmpty: true;
  readonly auditIntentHash: string;
}

export interface NativeRuntime {
  status(): Promise<{ readonly prerequisites: Pick<CertifiedPrerequisites, "nativeHarkness" | "sessionRevocation">; readonly evidence: Readonly<Record<string, string>> }>;
  relay(sessionId: string, bytes: Buffer): Promise<Buffer>;
  revoke(sessionId: string, auditIntentHash: string): Promise<NativeRevocationEvidence>;
}

export interface ApplyAuthority {
  register(request: {
    readonly repositoryRoot: string;
    readonly corpusRoot: string;
    readonly proposal: InsertionProposal;
    readonly provenance: ProvenanceRecord;
    readonly writtenManifest: WrittenManifest;
  }): Promise<{ readonly proposalDigest: string; readonly approvalToken: string }>;
  apply(request: { readonly proposalDigest: string; readonly approvalToken: string; readonly editor: EditorCleanAttestation }): Promise<unknown>;
}

export interface EditorDocumentState {
  readonly path: string;
  readonly dirty: boolean;
  readonly bytesSha256: string;
}

export interface EditorSnapshot {
  readonly schemaVersion: "renown/editor-snapshot@1";
  readonly complete: true;
  readonly documents: readonly EditorDocumentState[];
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

export interface SessionOpenRequest {
  readonly repositoryRoot: string;
  readonly corpusRoot: string;
  readonly scopeRevision: string;
  readonly policyRevision: string;
  readonly paths: readonly string[];
  readonly query: RagQuery | null;
  /** Omitted by production clients; deployment bounds supply identity state. */
  readonly identityRoot?: string;
  /** Omitted by production clients; deployment bounds supply the complete inventory. */
  readonly identityPaths?: readonly string[];
  readonly insertionPolicy: InsertionPolicy;
}

export interface DisclosureDescriptor {
  readonly schemaVersion: "renown/disclosure-descriptor@1";
  readonly sessionId: string;
  readonly challenge: string;
  readonly checkpointDigest: string;
  readonly receiptDigest: string;
  readonly head: string;
  readonly fragments: readonly {
    readonly path: string;
    readonly startByte: number;
    readonly endByte: number;
    readonly contentSha256: string;
  }[];
}

export interface ProposalRequest {
  readonly sessionId: string;
  readonly challenge: string;
  readonly oneWayConsent: true;
  readonly targetPath: string;
  readonly bytePosition: number;
  readonly editor: EditorCleanAttestation;
  readonly task: TaskKind;
  readonly prompt: string;
  readonly corpusVocabularyOnly: boolean;
  readonly vocabularyRetries: number;
}

interface GovernedReceipt {
  readonly schemaVersion: "renown/certified-read@1";
  readonly repositoryDigest: string;
  readonly corpusDigest: string;
  readonly registryDigest: string;
  readonly scopeRevision: string;
  readonly policyRevision: string;
  readonly policyDigest: string;
  readonly groundingRevision: string;
  readonly writReceiptDigest: string;
  readonly head: string;
  readonly fragments: readonly { readonly path: string; readonly startByte: number; readonly endByte: number; readonly contentSha256: string }[];
  readonly digest: string;
}

interface PendingDisclosure {
  readonly challenge: string;
  readonly checkpoint: CheckpointSummary;
  readonly read: RenownReadOutcome & { readonly ok: true };
  readonly receipt: GovernedReceipt;
}

interface Session {
  readonly id: string;
  readonly repositoryRoot: string;
  readonly corpusRoot: string;
  readonly corpusPrefix: string;
  readonly head: string;
  readonly scopeRevision: string;
  readonly policyRevision: string;
  readonly paths: readonly string[];
  readonly repositoryPaths: readonly string[];
  readonly query: RagQuery | null;
  readonly identityRoot: string;
  readonly identityPaths: readonly string[];
  readonly insertionPolicy: InsertionPolicy;
  readonly broker: LocalBroker;
  readonly grounded: GroundedScope;
  readonly dependencies: Set<string>;
  readonly receipts: Map<string, GovernedReceipt>;
  latestCheckpointId: string | null;
  pending: PendingDisclosure | null;
  revoked: boolean;
}

export interface CertifiedCoordinatorOptions {
  readonly lm: { generate(request: GenerateRequest): Promise<GenerateResult> };
  readonly audit: AgentAuditAuthority;
  readonly checkpointStore: CheckpointStore;
  readonly native: NativeRuntime;
  readonly apply: ApplyAuthority;
  readonly writtenPrivateKey: KeyLike;
  readonly commitmentKey: Buffer;
  readonly deploymentBounds?: {
    readonly repositoryRoot: string;
    readonly corpusRoot: string;
    readonly identityRoot: string;
    readonly identityPaths: readonly string[];
  };
  readonly clock?: () => Date;
  readonly prerequisiteEvidence?: () => Promise<{ readonly prerequisites: Omit<CertifiedPrerequisites, "nativeHarkness" | "sessionRevocation">; readonly evidence: Readonly<Record<string, string>> }>;
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") return `{${Object.entries(value as Record<string, unknown>)
    .sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => `${JSON.stringify(key)}:${canonicalJson(child)}`).join(",")}}`;
  return JSON.stringify(value);
}

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function exactKeys(value: Readonly<Record<string, unknown>>, expected: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  return actual.length === wanted.length && actual.every((key, index) => key === wanted[index]);
}

function validRagQuery(value: unknown, state = { nodes: 0 }, depth = 0): value is RagQuery {
  if (depth > 32 || state.nodes >= 1024) return false;
  const query = object(value);
  if (query === null) return false;
  state.nodes += 1;
  if (query["op"] === "rag") return exactKeys(query, ["op", "name"])
    && typeof query["name"] === "string" && /^[a-z]+(?:[-_](?:[a-z]+|[0-9]+))*$/u.test(query["name"]);
  if (query["op"] === "not") return exactKeys(query, ["op", "term"])
    && validRagQuery(query["term"], state, depth + 1);
  if (query["op"] === "all" || query["op"] === "any") {
    const terms = query["terms"];
    return exactKeys(query, ["op", "terms"]) && Array.isArray(terms) && terms.length > 0 && terms.length <= 64
      && terms.every((term) => validRagQuery(term, state, depth + 1));
  }
  return false;
}

function validEditorAttestation(value: unknown, now: Date): value is EditorCleanAttestation {
  const editor = object(value);
  if (editor === null || !exactKeys(editor, [
    "schemaVersion", "targetPath", "baseSha256", "repositoryHead", "saveQueueBarrierDigest",
    "documentVersion", "clean", "observedAt",
  ])) return false;
  const observedAt = typeof editor["observedAt"] === "string" ? Date.parse(editor["observedAt"]) : Number.NaN;
  return editor["schemaVersion"] === "renown/editor-clean@1"
    && typeof editor["targetPath"] === "string" && safeRelative(editor["targetPath"])
    && typeof editor["baseSha256"] === "string" && HEX_64.test(editor["baseSha256"])
    && typeof editor["repositoryHead"] === "string" && /^[0-9a-f]{40,64}$/u.test(editor["repositoryHead"])
    && typeof editor["saveQueueBarrierDigest"] === "string" && HEX_64.test(editor["saveQueueBarrierDigest"])
    && Number.isSafeInteger(editor["documentVersion"]) && (editor["documentVersion"] as number) >= 0
    && editor["clean"] === true
    && Number.isFinite(observedAt) && Math.abs(now.getTime() - observedAt) <= EDITOR_ATTESTATION_MAX_AGE_MS;
}

function safeRelative(path: string): boolean {
  return path.length > 0 && path.length <= 4096 && !isAbsolute(path) && !/[\\\0\r\n]/u.test(path)
    && path.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

function repositoryRelative(root: string, absolute: string): string | null {
  const path = relative(root, absolute).split(sep).join("/");
  return path === "" ? "" : (!isAbsolute(path) && path !== ".." && !path.startsWith("../") ? path : null);
}

function pathsOverlap(left: string, right: string): boolean {
  return left === right || repositoryRelative(left, right) !== null || repositoryRelative(right, left) !== null;
}

function nowSeconds(date: Date): string { return date.toISOString().replace(/\.\d{3}Z$/u, "Z"); }

function allTrue(value: CertifiedPrerequisites): boolean { return Object.values(value).every(Boolean); }

function cleanCommittedPath(repositoryRoot: string, path: string): boolean {
  return gitText(repositoryRoot, ["ls-files", "--error-unmatch", "--", path]) !== null
    && gitText(repositoryRoot, ["diff", "--cached", "--quiet", "--", path]) !== null
    && gitText(repositoryRoot, ["diff", "--quiet", "--", path]) !== null;
}

function checkpointDigest(summary: CheckpointSummary): string { return summary.checkpointId; }

function verifyWritRead(repositoryRoot: string, read: RenownReadOutcome & { readonly ok: true }): void {
  const receipt = object(read.receipt);
  if (receipt === null || !exactKeys(receipt, [
    "schemaVersion", "head", "treeRef", "snapshotDigest", "selectionDigest", "fragments", "digest",
  ]) || receipt["schemaVersion"] !== "writ/renown-read@1" || typeof receipt["head"] !== "string"
    || typeof receipt["treeRef"] !== "string" || typeof receipt["snapshotDigest"] !== "string"
    || typeof receipt["selectionDigest"] !== "string" || !Array.isArray(receipt["fragments"])
    || typeof receipt["digest"] !== "string" || !HEX_64.test(receipt["digest"])) {
    throw new LmStudioError("AI_WRIT", "Writ returned an invalid receipt envelope.");
  }
  const { digest: _digest, ...receiptBody } = receipt;
  if (sha256(canonicalJson(receiptBody)) !== receipt["digest"] || read.fragments.length !== receipt["fragments"].length) {
    throw new LmStudioError("AI_WRIT", "Writ receipt commitment does not match its selected fragments.");
  }
  for (const [index, fragment] of read.fragments.entries()) {
    const fragmentNode = object(fragment);
    const receiptFragment = object(receipt["fragments"][index]);
    const keys = ["objectId", "path", "blobSha", "startByte", "endByte", "content", "contentSha256"] as const;
    const receiptKeys = ["objectId", "path", "blobSha", "startByte", "endByte", "contentSha256"] as const;
    if (fragmentNode === null || receiptFragment === null || !exactKeys(fragmentNode, keys) || !exactKeys(receiptFragment, receiptKeys)
      || typeof fragment.path !== "string" || !safeRelative(fragment.path) || !fragment.path.endsWith(".rn")
      || typeof fragment.blobSha !== "string" || !/^[0-9a-f]{40,64}$/u.test(fragment.blobSha)
      || !Number.isSafeInteger(fragment.startByte) || !Number.isSafeInteger(fragment.endByte)
      || fragment.startByte < 0 || fragment.endByte <= fragment.startByte
      || typeof fragment.content !== "string" || typeof fragment.contentSha256 !== "string" || !HEX_64.test(fragment.contentSha256)) {
      throw new LmStudioError("AI_WRIT", "Writ returned an invalid fragment shape.");
    }
    const blob = gitBytes(repositoryRoot, ["cat-file", "blob", `${receipt["head"] as string}:${fragment.path}`]);
    const blobSha = gitText(repositoryRoot, ["rev-parse", `${receipt["head"] as string}:${fragment.path}`]);
    const content = Buffer.from(fragment.content, "utf8");
    const expectedObjectId = `writ:${fragment.blobSha}:${String(fragment.startByte)}:${String(fragment.endByte)}:${fragment.contentSha256}`;
    if (blob === null || blobSha !== fragment.blobSha || fragment.endByte > blob.length
      || !blob.subarray(fragment.startByte, fragment.endByte).equals(content) || sha256(content) !== fragment.contentSha256
      || fragment.objectId !== expectedObjectId
      || receiptKeys.some((key) => receiptFragment[key] !== fragmentNode[key])) {
      throw new LmStudioError("AI_WRIT", "Writ fragment bytes do not match their exact committed Git range.");
    }
  }
}

export class CertifiedCoordinator {
  readonly #sessions = new Map<string, Session>();
  readonly #proposals = new Map<string, string>();
  readonly #clock: () => Date;
  #quarantined = false;

  constructor(private readonly options: CertifiedCoordinatorOptions) {
    if (options.commitmentKey.length < 32) throw new Error("certified commitment key must contain at least 32 bytes");
    this.#clock = options.clock ?? (() => new Date());
  }

  async status(): Promise<CertifiedStatus> {
    const native = await this.options.native.status();
    const service = await (this.options.prerequisiteEvidence?.() ?? Promise.resolve({
      prerequisites: {
        writRenown: true, writtenEnforcement: true, auditV2: true,
        identityCheckpoints: true, witnessedAudit: true,
      },
      evidence: {},
    }));
    const prerequisites: CertifiedPrerequisites = { ...native.prerequisites, ...service.prerequisites };
    return { certified: allTrue(prerequisites) && !this.#quarantined, prerequisites, evidence: Object.freeze({ ...native.evidence, ...service.evidence }), quarantined: this.#quarantined };
  }

  private async requireCertified(): Promise<void> {
    const status = await this.status();
    if (!status.certified) throw new LmStudioError("AI_CERTIFIED_UNAVAILABLE", "Certified Linux prerequisites are incomplete or quarantined.");
  }

  private session(id: string): Session {
    const session = this.#sessions.get(id);
    if (session === undefined || session.revoked) throw new LmStudioError("AI_SESSION", "Certified session is absent or revoked.");
    if (gitText(session.repositoryRoot, ["rev-parse", "HEAD"]) !== session.head) throw new LmStudioError("AI_STALE", "Repository HEAD changed; begin a new certified session.");
    return session;
  }

  private intent(input: AuditIntentInput): AuditRecord {
    try { return this.options.audit.appendIntent(input); }
    catch (error) { this.#quarantined = true; throw error; }
  }

  private result(input: AuditResultInput): AuditRecord {
    try { return this.options.audit.appendResult(input); }
    catch (error) { this.#quarantined = true; throw error; }
  }

  private storeReceipt(receipt: GovernedReceipt): void {
    try { this.options.audit.storeReceipt(receipt); }
    catch (error) { this.#quarantined = true; throw error; }
  }

  async auditTrail(): Promise<unknown> {
    await this.requireCertified();
    return { certification: await this.status(), access: this.options.audit.receiptInventory() };
  }

  async openSession(request: SessionOpenRequest): Promise<unknown> {
    await this.requireCertified();
    const requestNode = object(request);
    const commonKeys = ["repositoryRoot", "corpusRoot", "scopeRevision", "policyRevision", "paths", "query", "insertionPolicy"] as const;
    const requestKeysValid = requestNode !== null && (exactKeys(requestNode, commonKeys)
      || exactKeys(requestNode, [...commonKeys, "identityRoot", "identityPaths"]));
    const boundedIdentityPaths = this.options.deploymentBounds?.identityPaths
      ?? requestNode?.["identityPaths"] as readonly string[] | undefined;
    if (!requestKeysValid || typeof request.repositoryRoot !== "string" || typeof request.corpusRoot !== "string"
      || typeof request.scopeRevision !== "string" || !SAFE_ID.test(request.scopeRevision)
      || typeof request.policyRevision !== "string" || !SAFE_ID.test(request.policyRevision)
      || !Array.isArray(request.paths) || request.paths.length === 0 || request.paths.length > 256
      || request.paths.some((path) => !safeRelative(path) || !path.endsWith(".rn"))
      || new Set(request.paths).size !== request.paths.length
      || (request.query !== null && !validRagQuery(request.query))
      || !Array.isArray(boundedIdentityPaths) || boundedIdentityPaths.length === 0 || boundedIdentityPaths.length > 4096
      || boundedIdentityPaths.some((path) => !safeRelative(path)) || new Set(boundedIdentityPaths).size !== boundedIdentityPaths.length
      || (this.options.deploymentBounds === undefined && typeof request.identityRoot !== "string")
      || (this.options.deploymentBounds !== undefined && (request.identityRoot !== undefined || request.identityPaths !== undefined))
      || (request.insertionPolicy !== "machine-zones" && request.insertionPolicy !== "top-level" && request.insertionPolicy !== "any-valid-point")) {
      throw new LmStudioError("AI_PROTOCOL", "Certified session parameters are invalid.");
    }
    let repositoryRoot: string; let corpusRoot: string; let identityRoot: string;
    try {
      repositoryRoot = realpathSync(request.repositoryRoot); corpusRoot = realpathSync(request.corpusRoot);
      identityRoot = realpathSync(this.options.deploymentBounds?.identityRoot ?? request.identityRoot!);
    }
    catch { throw new LmStudioError("AI_SCOPE", "Repository, corpus, or identity root does not resolve."); }
    if (this.options.deploymentBounds !== undefined) {
      const boundedRepository = realpathSync(this.options.deploymentBounds.repositoryRoot);
      const boundedCorpus = realpathSync(this.options.deploymentBounds.corpusRoot);
      if (repositoryRoot !== boundedRepository || corpusRoot !== boundedCorpus) throw new LmStudioError("AI_SCOPE", "Requested roots do not match the certified deployment bounds.");
    }
    if (pathsOverlap(identityRoot, repositoryRoot) || pathsOverlap(identityRoot, corpusRoot)) {
      throw new LmStudioError("AI_SCOPE", "Identity state must be in a disjoint root outside the repository and corpus.");
    }
    const paths = repositoryPrivatePaths(corpusRoot);
    if (paths === null || paths.repositoryRoot !== repositoryRoot || repositoryRelative(repositoryRoot, corpusRoot) === null) throw new LmStudioError("AI_SCOPE", "Corpus is not beneath the selected repository.");
    const corpusPrefix = repositoryRelative(repositoryRoot, corpusRoot)!;
    const repositoryPaths = request.paths.map((path) => corpusPrefix === "" ? path : `${corpusPrefix}/${path}`);
    if (repositoryPaths.some((path) => !cleanCommittedPath(repositoryRoot, path))) throw new LmStudioError("AI_SCOPE", "Every scoped path must be committed and clean.");
    const head = gitText(repositoryRoot, ["rev-parse", "HEAD"]);
    if (head === null) throw new LmStudioError("AI_SCOPE", "Repository HEAD is unavailable.");
    const harknessRecords: unknown[] = [];
    const broker = new LocalBroker({
      clock: { now: () => nowSeconds(this.#clock()) },
      sink: { append: (record) => { harknessRecords.push(record); } },
    });
    const template = scope({
      noun: "renown-read", guidance: "Read only the exact user-selected committed Renown paths.",
      operations: ["fs.read"], resources: { op: "in", field: "resource", values: new Set(repositoryPaths) } as never,
    });
    const grounded = ground(template, { root: repositoryRoot }, broker, {
      clock: { now: () => nowSeconds(this.#clock()) },
      sink: { append: (record) => { harknessRecords.push(record); } },
      principal: { principal: "renown-agentd", tool: "certified-read" },
    });
    if (!grounded.ok) throw new LmStudioError("AI_SCOPE", `Harkness refused the scope: ${grounded.errors.map((error) => error.code).join(", ")}.`);
    const id = `session-${randomBytes(16).toString("hex")}`;
    const session: Session = {
      id, repositoryRoot, corpusRoot, corpusPrefix, head,
      scopeRevision: request.scopeRevision, policyRevision: request.policyRevision,
      paths: Object.freeze([...request.paths].sort()), repositoryPaths: Object.freeze([...repositoryPaths].sort()), query: request.query,
      identityRoot, identityPaths: Object.freeze([...boundedIdentityPaths].sort()), insertionPolicy: request.insertionPolicy,
      broker, grounded: grounded.scope, dependencies: new Set(), receipts: new Map(), latestCheckpointId: null, pending: null, revoked: false,
    };
    this.#sessions.set(id, session);
    return {
      sessionId: id, head, scopeRevision: session.scopeRevision, policyRevision: session.policyRevision,
      policyDigest: session.grounded.manifest.policyDigest, groundingRevision: session.grounded.manifest.groundingRevision,
      paths: session.paths,
      harknessAuditDigest: sha256(canonicalJson(harknessRecords)),
    };
  }

  async prepareDisclosure(sessionId: string, editor: EditorSnapshot): Promise<DisclosureDescriptor> {
    await this.requireCertified();
    if (typeof sessionId !== "string" || !SAFE_ID.test(sessionId)) throw new LmStudioError("AI_PROTOCOL", "Disclosure session id is invalid.");
    const session = this.session(sessionId);
    if (session.pending !== null) throw new LmStudioError("AI_CONSENT", "A disclosure challenge is already pending.");
    const editorNode = object(editor);
    if (editorNode === null || !exactKeys(editorNode, ["schemaVersion", "complete", "documents"])
      || editor.schemaVersion !== "renown/editor-snapshot@1" || editor.complete !== true
      || !Array.isArray(editor.documents) || editor.documents.length > 4096) throw new LmStudioError("AI_PROTOCOL", "Complete editor snapshot is required.");
    const open = new Map<string, EditorDocumentState>();
    for (const document of editor.documents) {
      const documentNode = object(document);
      if (documentNode === null || !exactKeys(documentNode, ["path", "dirty", "bytesSha256"])
        || typeof document.path !== "string" || !safeRelative(document.path) || typeof document.dirty !== "boolean"
        || typeof document.bytesSha256 !== "string" || !HEX_64.test(document.bytesSha256)
        || open.has(document.path)) throw new LmStudioError("AI_PROTOCOL", "Editor snapshot is invalid.");
      open.set(document.path, document);
    }
    for (const path of session.paths) {
      const state = open.get(path);
      const repositoryPath = session.corpusPrefix === "" ? path : `${session.corpusPrefix}/${path}`;
      if (!cleanCommittedPath(session.repositoryRoot, repositoryPath) || state?.dirty === true) throw new LmStudioError("AI_DIRTY", `Scoped path is dirty or unsaved: ${path}.`);
      if (state !== undefined) {
        const blob = gitBytes(session.repositoryRoot, ["cat-file", "blob", `HEAD:${repositoryPath}`]);
        if (blob === null || state.bytesSha256 !== sha256(blob)
          || state.bytesSha256 !== sha256(readFileSync(join(session.corpusRoot, path)))) throw new LmStudioError("AI_DIRTY", `Open editor bytes do not match committed source: ${path}.`);
      }
    }
    const library = openLibrary(session.repositoryRoot, systemGitRunner);
    if (!library.ok) throw new LmStudioError("AI_WRIT", "Writ could not open the selected repository.");
    const read = selectRenownRead(library.library, { paths: session.repositoryPaths, query: session.query });
    if (!read.ok || read.receipt.head !== session.head) throw new LmStudioError("AI_WRIT", "Writ selection failed or moved from the session HEAD.");
    verifyWritRead(session.repositoryRoot, read);
    if (read.fragments.some((fragment) => !session.repositoryPaths.includes(fragment.path))) throw new LmStudioError("AI_WRIT", "Writ returned a fragment outside the grounded path set.");
    for (const fragment of read.fragments) {
      if (!session.broker.isCurrent(session.grounded.manifest.workspace.id, session.grounded.manifest.groundingRevision)
        || !session.grounded.allows({ operation: "fs.read", resource: fragment.path }).allowed) throw new LmStudioError("AI_HARKNESS", "Harkness denied a selected Writ fragment.");
    }
    const registry = loadRegistryEnvironment(session.corpusRoot, {});
    if (!registry.ok) throw new LmStudioError("AI_REGISTRY", "Active registry is unavailable.");
    const receiptBody = {
      schemaVersion: "renown/certified-read@1" as const,
      repositoryDigest: rootCommitment("repository", session.repositoryRoot), corpusDigest: rootCommitment("corpus", session.corpusRoot),
      registryDigest: registry.environment.digest, scopeRevision: session.scopeRevision, policyRevision: session.policyRevision,
      policyDigest: session.grounded.manifest.policyDigest, groundingRevision: session.grounded.manifest.groundingRevision,
      writReceiptDigest: read.receipt.digest, head: read.receipt.head,
      fragments: read.receipt.fragments.map(({ path, startByte, endByte, contentSha256 }) => ({ path, startByte, endByte, contentSha256 })),
    };
    const receipt: GovernedReceipt = Object.freeze({ ...receiptBody, fragments: Object.freeze(receiptBody.fragments), digest: sha256(canonicalJson(receiptBody)) });
    this.storeReceipt(receipt);
    const inventoryDigest = sha256(canonicalJson({ identityRoot: rootCommitment("corpus", session.identityRoot), paths: session.identityPaths }));
    const checkpointIntent = this.intent({
      action: "checkpoint", timestamp: this.#clock().toISOString(), sessionId: session.id,
      policyDigest: session.grounded.manifest.policyDigest, scopeRevision: session.scopeRevision,
      inputCommitment: inventoryDigest, writReceiptDigest: null, checkpointDigest: session.latestCheckpointId ?? "0".repeat(64),
      resourceDigest: inventoryDigest,
    });
    let checkpoint: CheckpointSummary;
    try {
      checkpoint = this.options.checkpointStore.create({
        identityRoot: session.identityRoot, paths: session.identityPaths, dependencies: [...session.dependencies].sort(),
        createdAt: this.#clock().toISOString(), sessionId: session.id, scopeRevision: session.scopeRevision,
      });
      this.result({ intentHash: checkpointIntent.recordHash, timestamp: this.#clock().toISOString(), outcome: "success", detailsDigest: checkpoint.checkpointId });
      session.latestCheckpointId = checkpoint.checkpointId;
    } catch (error) {
      this.result({ intentHash: checkpointIntent.recordHash, timestamp: this.#clock().toISOString(), outcome: "failure", detailsDigest: sha256("checkpoint-failed") });
      throw error;
    }
    const challenge = randomBytes(32).toString("hex");
    session.pending = { challenge, checkpoint, read, receipt };
    return {
      schemaVersion: "renown/disclosure-descriptor@1", sessionId: session.id, challenge,
      checkpointDigest: checkpointDigest(checkpoint), receiptDigest: receipt.digest, head: receipt.head,
      fragments: receipt.fragments,
    };
  }

  async createProposal(request: ProposalRequest, signal?: AbortSignal): Promise<unknown> {
    await this.requireCertified();
    const requestNode = object(request);
    if (requestNode === null || !exactKeys(requestNode, [
      "sessionId", "challenge", "oneWayConsent", "targetPath", "bytePosition", "editor", "task", "prompt",
      "corpusVocabularyOnly", "vocabularyRetries",
    ]) || typeof request.sessionId !== "string" || !SAFE_ID.test(request.sessionId)
      || typeof request.challenge !== "string" || !HEX_64.test(request.challenge)) {
      throw new LmStudioError("AI_PROTOCOL", "Proposal envelope is invalid.");
    }
    const session = this.session(request.sessionId);
    const pending = session.pending;
    if (pending === null || request.oneWayConsent !== true || request.challenge !== pending.challenge) throw new LmStudioError("AI_CONSENT", "Exact one-way disclosure consent is absent or stale.");
    session.pending = null;
    if (!safeRelative(request.targetPath) || !request.targetPath.endsWith(".rn") || !Number.isSafeInteger(request.bytePosition)
      || request.bytePosition < 0 || (request.task !== "formal" && request.task !== "writer" && request.task !== "mixed")
      || typeof request.prompt !== "string" || request.prompt.length === 0 || request.prompt.length > 1024 * 1024
      || typeof request.corpusVocabularyOnly !== "boolean" || !Number.isSafeInteger(request.vocabularyRetries)
      || request.vocabularyRetries < 0 || request.vocabularyRetries > 2) throw new LmStudioError("AI_PROTOCOL", "Proposal parameters are invalid.");
    const paths = repositoryPrivatePaths(session.corpusRoot);
    if (paths === null || paths.repositoryRoot !== session.repositoryRoot) throw new LmStudioError("AI_SCOPE", "Repository moved.");
    const target = inspectInsertionTarget(session.repositoryRoot, session.corpusRoot, join(session.corpusRoot, request.targetPath));
    if (!target.ok || target.relativePath !== request.targetPath) throw new LmStudioError("AI_TARGET", target.ok ? "Target path mismatch." : target.message);
    if (!validEditorAttestation(request.editor, this.#clock())
      || request.editor.targetPath !== request.targetPath || request.editor.baseSha256 !== target.sha256
      || request.editor.repositoryHead !== session.head || !HEX_64.test(request.editor.saveQueueBarrierDigest)) throw new LmStudioError("AI_DIRTY", "Clean editor/save barrier does not bind the target.");
    const registry = loadRegistryEnvironment(session.corpusRoot, {});
    if (!registry.ok || registry.environment.digest !== pending.receipt.registryDigest) throw new LmStudioError("AI_REGISTRY", "Registry changed after disclosure preparation.");
    const lockPath = join(session.corpusRoot, ".renown", "lock.json");
    if (!existsSync(lockPath)) throw new LmStudioError("AI_LOCK", "Identity lock is absent.");
    const lockDigest = sha256(readFileSync(lockPath));
    const now = this.#clock();
    const written = issueWrittenManifest(this.options.writtenPrivateKey, {
      schemaVersion: "renown/written-manifest@1", manifestId: `written-${randomBytes(16).toString("hex")}`, sessionId: session.id,
      repositoryRootDigest: rootCommitment("repository", session.repositoryRoot), corpusRootDigest: rootCommitment("corpus", session.corpusRoot),
      path: request.targetPath, baseSha256: target.sha256, bytePosition: request.bytePosition, insertionPolicy: session.insertionPolicy,
      registryDigest: registry.environment.digest, identityLockDigest: lockDigest, scopeRevision: session.scopeRevision,
      policyRevision: session.policyRevision, checkpointDigest: pending.checkpoint.checkpointId,
      operations: ["propose", "apply"], notBefore: now.toISOString(), expiresAt: new Date(now.getTime() + 15 * 60_000).toISOString(),
    });
    const inputCommitment = commitInput(this.options.commitmentKey, "certified-proposal", [
      request.prompt, pending.receipt.digest, request.targetPath, String(request.bytePosition), target.sha256,
    ]);
    const proposalIntent = this.intent({
      action: "proposal", timestamp: now.toISOString(), sessionId: session.id,
      policyDigest: session.grounded.manifest.policyDigest, scopeRevision: session.scopeRevision,
      inputCommitment, writReceiptDigest: pending.receipt.digest, checkpointDigest: pending.checkpoint.checkpointId,
      resourceDigest: sha256(canonicalJson({ path: request.targetPath, baseSha256: target.sha256, bytePosition: request.bytePosition })),
    });
    const releaseIntent = this.intent({
      action: "fragment-release", timestamp: now.toISOString(), sessionId: session.id,
      policyDigest: session.grounded.manifest.policyDigest, scopeRevision: session.scopeRevision,
      inputCommitment, writReceiptDigest: pending.receipt.digest, checkpointDigest: pending.checkpoint.checkpointId,
      resourceDigest: pending.receipt.digest,
    });
    let releaseClosed = false; let proposalClosed = false;
    try {
      const disclosure = Buffer.from(canonicalJson({
        schemaVersion: "renown/model-context@1",
        fragments: pending.read.fragments.map(({ objectId, path, startByte, endByte, contentSha256, content }) => ({ objectId, path, startByte, endByte, contentSha256, content })),
      }), "utf8");
      const relayed = await this.options.native.relay(session.id, disclosure);
      if (!relayed.equals(disclosure)) throw new LmStudioError("AI_HARKNESS", "Contained release relay changed authorized bytes.");
      session.dependencies.add(pending.receipt.digest);
      session.receipts.set(pending.receipt.digest, pending.receipt);
      this.result({ intentHash: releaseIntent.recordHash, timestamp: this.#clock().toISOString(), outcome: "success", detailsDigest: pending.receipt.digest });
      releaseClosed = true;
      const selection = relayed.toString("utf8");
      const vocabulary = request.corpusVocabularyOnly ? humanVocabulary(pending.read) : undefined;
      const baseCalls = request.task === "mixed" ? 2 : 1;
      const callBudget = Math.min(3, baseCalls + request.vocabularyRetries);
      let remainingCalls = callBudget;
      const proposalPrompt = [
        "Return only one or more complete top-level Renown sequences using canonical {< ... >} syntax and optional surrounding whitespace.",
        "Do not return Markdown fences, commentary, patches, file operations, ^machine-provenance1, or ^machine-zone1.",
        "User request:",
        request.prompt,
      ].join("\n");
      let generated: GenerateResult | null = null;
      let proposalOutcome: ReturnType<typeof createInsertionProposal> | null = null;
      while (remainingCalls > 0) {
        if (remainingCalls < baseCalls) break;
        generated = await this.options.lm.generate({
          task: request.task, prompt: proposalPrompt, selection,
          ...(vocabulary === undefined ? {} : { vocabulary }),
          vocabularyRetries: Math.max(0, Math.min(request.vocabularyRetries, remainingCalls - baseCalls)),
          ...(signal === undefined ? {} : { signal }),
        });
        if (!Number.isSafeInteger(generated.calls) || generated.calls < baseCalls || generated.calls > remainingCalls) {
          throw new LmStudioError("LM_BUDGET", `Model call accounting exceeded the certified ${String(callBudget)}-call budget.`);
        }
        remainingCalls -= generated.calls;
        proposalOutcome = createInsertionProposal({
          targetPath: request.targetPath, before: target.bytes, modelOutput: Buffer.from(generated.text, "utf8"),
          bytePosition: request.bytePosition, insertionPolicy: session.insertionPolicy,
          registryNames: new Set<string>([
            ...registry.environment.tags.keys(), ...registry.environment.entities.keys(), ...registry.environment.propositions.keys(),
          ] as unknown as string[]),
          writtenManifest: written,
          bindings: {
            repositoryDigest: rootCommitment("repository", session.repositoryRoot), corpusDigest: rootCommitment("corpus", session.corpusRoot),
            baseCommit: session.head, registryDigest: registry.environment.digest, identityLockDigest: lockDigest,
            writtenManifestDigest: written.digest, scopeRevision: session.scopeRevision, policyRevision: session.policyRevision,
            checkpointDigest: pending.checkpoint.checkpointId, writReceiptDigest: pending.receipt.digest,
            auditIntentHash: proposalIntent.recordHash, sessionId: session.id, model: generated.model,
            endpoint: "unix:/run/renown/lm-studio.sock->http://127.0.0.1:1234/v1",
          },
          createdAt: this.#clock().toISOString(),
        });
        if (proposalOutcome.ok || remainingCalls <= 0 || !["RP007", "RP008", "RP009", "RP010", "RP011"].includes(proposalOutcome.code)) break;
      }
      if (generated === null || proposalOutcome === null) throw new LmStudioError("AI_PROPOSAL", "Model call budget produced no proposal.");
      if (!proposalOutcome.ok) throw new LmStudioError("AI_PROPOSAL", proposalOutcome.message);
      const registered = await this.options.apply.register({
        repositoryRoot: session.repositoryRoot, corpusRoot: session.corpusRoot,
        proposal: proposalOutcome.proposal, provenance: proposalOutcome.provenance, writtenManifest: written,
      });
      this.result({ intentHash: proposalIntent.recordHash, timestamp: this.#clock().toISOString(), outcome: "success", detailsDigest: proposalOutcome.proposal.proposalDigest });
      proposalClosed = true;
      this.#proposals.set(proposalOutcome.proposal.proposalDigest, session.id);
      return {
        schemaVersion: "renown/proposal-response@1", proposal: proposalOutcome.proposal,
        provenance: proposalOutcome.provenance, writtenManifest: written, approvalToken: registered.approvalToken,
        disclosureReceiptDigest: pending.receipt.digest,
      };
    } catch (error) {
      if (!releaseClosed) this.result({ intentHash: releaseIntent.recordHash, timestamp: this.#clock().toISOString(), outcome: "failure", detailsDigest: sha256("fragment-release-failed") });
      if (!proposalClosed) this.result({ intentHash: proposalIntent.recordHash, timestamp: this.#clock().toISOString(), outcome: "failure", detailsDigest: sha256("proposal-failed") });
      throw error;
    }
  }

  async applyProposal(request: { readonly proposalDigest: string; readonly approvalToken: string; readonly editor: EditorCleanAttestation }): Promise<unknown> {
    await this.requireCertified();
    const requestNode = object(request);
    if (requestNode === null || !exactKeys(requestNode, ["proposalDigest", "approvalToken", "editor"])
      || typeof request.proposalDigest !== "string" || !HEX_64.test(request.proposalDigest)
      || typeof request.approvalToken !== "string" || request.approvalToken.length === 0 || request.approvalToken.length > 16 * 1024
      || !validEditorAttestation(request.editor, this.#clock())) throw new LmStudioError("AI_PROTOCOL", "Apply parameters are invalid.");
    const sessionId = this.#proposals.get(request.proposalDigest);
    if (sessionId === undefined) throw new LmStudioError("AI_PROPOSAL", "Proposal is absent or already used.");
    this.session(sessionId);
    this.#proposals.delete(request.proposalDigest);
    return await this.options.apply.apply(request);
  }

  async narrowAndRevoke(sessionId: string, retainedPaths: readonly string[]): Promise<{ readonly revocation: unknown; readonly restore: RestoreReport }> {
    await this.requireCertified();
    if (typeof sessionId !== "string" || !SAFE_ID.test(sessionId)) throw new LmStudioError("AI_PROTOCOL", "Revocation session id is invalid.");
    const session = this.#sessions.get(sessionId);
    if (session === undefined || session.revoked) throw new LmStudioError("AI_SESSION", "Certified session is absent or revoked.");
    if (!Array.isArray(retainedPaths) || retainedPaths.some((path) => !session.paths.includes(path)) || new Set(retainedPaths).size !== retainedPaths.length) throw new LmStudioError("AI_SCOPE", "Narrowing may only remove existing exact paths.");
    const retainedRepository = new Set(retainedPaths.map((path) => session.corpusPrefix === "" ? path : `${session.corpusPrefix}/${path}`));
    const authorized = new Set<string>();
    for (const [digest, receipt] of session.receipts) if (receipt.fragments.every((fragment) => retainedRepository.has(fragment.path))) authorized.add(digest);
    const intent = this.intent({
      action: "revocation", timestamp: this.#clock().toISOString(), sessionId: session.id,
      policyDigest: session.grounded.manifest.policyDigest, scopeRevision: session.scopeRevision,
      inputCommitment: commitInput(this.options.commitmentKey, "scope-narrowing", retainedPaths), writReceiptDigest: null,
      checkpointDigest: session.latestCheckpointId ?? "0".repeat(64),
      resourceDigest: sha256(canonicalJson({ retainedPaths: [...retainedPaths].sort() })),
    });
    try {
      const native = await this.options.native.revoke(session.id, intent.recordHash);
      if (native.sessionId !== session.id || native.enforcement !== "native" || native.cgroupEmpty !== true || native.auditIntentHash !== intent.recordHash) throw new Error("native revocation evidence is invalid");
      session.broker.revoke(session.grounded.manifest.workspace.id);
      session.revoked = true; session.pending = null;
      const result = this.result({ intentHash: intent.recordHash, timestamp: this.#clock().toISOString(), outcome: "success", detailsDigest: sha256(canonicalJson(native)) });
      const proof = { schemaVersion: "renown/revocation-proof@1" as const, sessionId: session.id, enforcement: "native" as const, cgroupEmpty: true as const, auditResultHash: result.recordHash };
      const restore = this.options.checkpointStore.restoreNewestCompatible({ identityRoot: session.identityRoot, authorizedDependencies: authorized, revocation: proof });
      return { revocation: proof, restore };
    } catch (error) {
      this.result({ intentHash: intent.recordHash, timestamp: this.#clock().toISOString(), outcome: "failure", detailsDigest: sha256("revocation-failed") });
      this.#quarantined = true;
      throw error;
    }
  }
}
