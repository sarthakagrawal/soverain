import { type MeshAuditRecord, type MeshOperation } from "@soverain/harkness-core";
import { createEntrustment, verifyEntrustment, inspectEntrustment, approveDelegation, exportGrantProof, entrustmentDigest, type Entrustment, type CreateEntrustment, type GrantVerification, type VerifiedGrant } from "./grants.js";
import { signMessage, verifyMessage, publicHouse, type SigningIdentity, type SignedEnvelope, type ReplayLedger } from "./identity.js";
import { sealMessage, openMessage, type EncryptionIdentity, type SealedMessage } from "./sealed-message.js";
import { OWNER_DISCLOSURE, projectDocument, contentDigest, type DocumentProjection } from "./projection.js";
import { LocalMeshBroker } from "./broker.js";
import { resourceKey } from "./address.js";
import { DisclosedRenownIndex } from "./disclosed-index.js";
import { canonicalJson, freeze, houseId, instant, object, sha256Digest, TrustError } from "./validation.js";

export interface PeerCard { readonly schema: "trust-peer@2"; readonly house: string; readonly signingKey: string; readonly encryptionKey: string; readonly endpoint: string; readonly generation: number; readonly binding: SignedEnvelope; }
export interface MeshNodeState { readonly peers: readonly PeerCard[]; readonly grants: readonly Entrustment[]; readonly ownerArtifacts: readonly { readonly digest: string; readonly projection: DocumentProjection }[]; readonly revoked: readonly string[]; readonly replay: readonly { readonly issuer: string; readonly nonce: string; readonly expiresAt: string }[]; readonly pendingRevocations: readonly { readonly peer: string; readonly digest: string }[]; }
export interface MeshNodeStorage { save(state: MeshNodeState): Promise<void>; }
export interface MeshExchange { exchange(peer: PeerCard, message: SealedMessage, signal?: AbortSignal): Promise<SealedMessage>; }
export interface GrantBundle { readonly grant: Entrustment; readonly parents: readonly Entrustment[]; }
export interface MeshReadRequest { readonly operation: "read" | "query"; readonly grant: string; readonly query: string; readonly proof?: GrantBundle; }
export interface AcceptedMeshRead { readonly projection: DocumentProjection; readonly grant: string; }
export type MeshRemoteRequest = MeshReadRequest | { readonly operation: "approve-delegation"; readonly child: Entrustment } | { readonly operation: "revocation"; readonly digest: string };

/** {<Peer acceptance is a local act. A self-consistent invitation establishes the identity the user chose, not a global alias or endorsement. Endpoint keys remain pinned until an explicit verified rotation. ^contract ^peer-identity>} */
export function parsePeerCard(value: unknown): PeerCard {
  const row = object(value, ["schema", "house", "signingKey", "encryptionKey", "endpoint", "generation", "binding"]);
  if (row.schema !== "trust-peer@2" || typeof row.signingKey !== "string" || publicHouse(row.signingKey) !== row.house || typeof row.encryptionKey !== "string" || Buffer.from(row.encryptionKey, "base64").length !== 32 || Buffer.from(row.encryptionKey, "base64").toString("base64") !== row.encryptionKey || typeof row.endpoint !== "string" || !Number.isSafeInteger(row.generation) || Number(row.generation) < 1) throw new TrustError("TRUST_PEER_INVALID");
  const url = new URL(row.endpoint);
  if (url.username || url.password || url.hash || url.search || url.protocol !== "https:") throw new TrustError("TRUST_PEER_ENDPOINT_INVALID");
  const hint = JSON.parse(Buffer.from((row.binding as SignedEnvelope).payload, "base64").toString()), binding = verifyMessage(row.binding, row.signingKey, String(row.house), instant(hint.issuedAt));
  const body = { schema: "trust-peer@2" as const, house: houseId(row.house), signingKey: row.signingKey, encryptionKey: row.encryptionKey, endpoint: url.href, generation: Number(row.generation) };
  if (binding.kind !== "peer-binding" || canonicalJson(binding.body) !== canonicalJson(body)) throw new TrustError("TRUST_PEER_BINDING_INVALID");
  return freeze({ ...body, binding: row.binding as SignedEnvelope });
}

export class MeshNode {
  #peers = new Map<string, PeerCard>();
  #grants = new Map<string, Entrustment>();
  #artifacts = new Map<string, DocumentProjection>();
  #revoked = new Set<string>();
  #replay = new Map<string, { issuer: string; nonce: string; expiresAt: string }>();
  #tail: Promise<unknown> = Promise.resolve();
  #pendingRevocations: { peer: string; digest: string }[] = [];
  constructor(readonly identity: SigningIdentity, private encryption: EncryptionIdentity, private readonly storage: MeshNodeStorage, private readonly clock: () => string, private readonly audit: (record: MeshAuditRecord) => void, state?: MeshNodeState, private generation = 1) {
    for (const peer of state?.peers ?? []) this.#peers.set(peer.house, parsePeerCard(peer));
    for (const grant of state?.grants ?? []) this.#grants.set(entrustmentDigest(grant), grant);
    for (const artifact of state?.ownerArtifacts ?? []) this.#artifacts.set(artifact.digest, artifact.projection);
    for (const digest of state?.revoked ?? []) this.#revoked.add(sha256Digest(digest));
    for (const item of state?.replay ?? []) this.#replay.set(`${item.issuer}:${item.nonce}`, item);
    this.#pendingRevocations = [...state?.pendingRevocations ?? []];
  }
  snapshot(): MeshNodeState { return structuredClone({ peers: [...this.#peers.values()], grants: [...this.#grants.values()], ownerArtifacts: [...this.#artifacts].map(([digest, projection]) => ({ digest, projection })), revoked: [...this.#revoked], replay: [...this.#replay.values()], pendingRevocations: this.#pendingRevocations }); }
  #persist() { return this.storage.save(this.snapshot()); }
  #serial<T>(action: () => Promise<T>): Promise<T> { const result = this.#tail.then(action); this.#tail = result.catch(() => {}); return result; }
  card(endpoint: string): PeerCard {
    const body = { schema: "trust-peer@2" as const, house: this.identity.house, signingKey: this.identity.publicKey, encryptionKey: this.encryption.publicKey, endpoint: new URL(endpoint).href, generation: this.generation };
    return parsePeerCard({ ...body, binding: signMessage(this.identity, { audience: this.identity.house, issuedAt: this.clock(), expiresAt: "9999-12-31T23:59:59.999Z", kind: "peer-binding", body }) });
  }
  async replaceEncryption(encryption: EncryptionIdentity, generation: number, commit: () => Promise<void>): Promise<void> {
    await this.#serial(async () => { if (!Number.isSafeInteger(generation) || generation <= this.generation) throw new TrustError("TRUST_KEY_ROLLBACK"); await commit(); this.encryption = encryption; this.generation = generation; });
  }
  peers(): readonly PeerCard[] { return [...this.#peers.values()]; }
  grants(): readonly Entrustment[] { return [...this.#grants.values()]; }
  scopeSource(digest: string): string {
    const grant = this.#grants.get(sha256Digest(digest)); if (!grant) throw new TrustError("TRUST_SCOPE_UNKNOWN");
    let description: unknown;
    try { const checked = inspectEntrustment(grant, this.#context()); description = { resource: resourceKey(checked.terms.resource), issuer: checked.terms.issuer, recipient: checked.terms.recipient, operations: checked.terms.operations, expiresAt: checked.terms.expiresAt, disclosure: checked.terms.narrowing, delegation: checked.chain, remainingDepth: checked.terms.remainingDepth, status: "current", enforcement: "broker", operatingSystemEnforcement: "advisory" }; }
    catch { description = { grant: digest, status: "expired-revoked-or-unavailable", operations: [], enforcement: "broker", operatingSystemEnforcement: "advisory" }; }
    return `#!renown/1.1\n{<This disclosed scope record describes a grant. Loading it does not ground authority. ^scope ^constraint>}\n{<\n\x60\x60\x60json\n${canonicalJson(description)}\n\x60\x60\x60\n^harkness-scope>}\n`;
  }
  knownResources(owner: string): readonly { readonly resource: string; readonly kind: DocumentProjection["resource"]["kind"]; readonly id: string }[] {
    const resources = new Map<string, { resource: string; kind: DocumentProjection["resource"]["kind"]; id: string }>();
    for (const grant of this.#grants.values()) {
      try { const { terms } = inspectEntrustment(grant, this.#context()); if (terms.recipient === this.identity.house && terms.resource.houseId === owner) { const resource = resourceKey(terms.resource); resources.set(resource, { resource, kind: terms.resource.kind, id: terms.resource.id }); } } catch {}
    }
    return [...resources.values()];
  }
  publicationBroker(resource: string, payload: unknown, parentDigest?: string): LocalMeshBroker {
    const stored = parentDigest ? this.#grants.get(parentDigest) : undefined; if (parentDigest && !stored) throw new TrustError("TRUST_GRANT_UNKNOWN");
    const parent = stored ? verifyEntrustment(stored, this.#context()) : this.acceptedGrant(resource), owner = new URL(resource).hostname;
    if (owner !== this.identity.house && !parent) throw new TrustError("TRUST_GRANT_UNKNOWN");
    return new LocalMeshBroker(this.identity.house, { principal: this.identity.house, permissions: [{ resource, revision: contentDigest(canonicalJson(payload)), operations: ["mesh.publish"], expiresAt: parent?.terms.expiresAt ?? new Date(Date.parse(this.clock()) + 60_000).toISOString(), grant: parent ? this.#grants.get(parent.digest)! : null }] }, () => this.#context(), this.audit);
  }
  exportGrant(digest: string): GrantBundle {
    const grant = this.#grants.get(digest); if (!grant) throw new TrustError("TRUST_GRANT_UNKNOWN");
    const metadata = inspectEntrustment(grant, this.#context());
    return freeze({ grant, parents: metadata.chain.filter(id => id !== digest).map(id => exportGrantProof(this.#grants.get(id)!)) });
  }
  acceptedGrant(resource: string, edition?: string): VerifiedGrant | null {
    for (const grant of [...this.#grants.values()].reverse()) {
      try { const metadata = inspectEntrustment(grant, this.#context()); if (metadata.terms.recipient === this.identity.house && resourceKey(metadata.terms.resource) === resource && (!edition || metadata.terms.edition === edition)) return verifyEntrustment(grant, this.#context()); } catch {}
    }
    return null;
  }
  /** {<After asynchronous presentation choices, the native host rechecks the exact accepted edition and gates the final representation against the current delegation chain. Cached source alone is not release authority. ^contract ^final-release ^revocation>} */
  releaseAccepted<T>(accepted: AcceptedMeshRead, payload: T): T {
    const { projection } = accepted, resource = resourceKey(projection.resource), grant = this.#grants.get(sha256Digest(accepted.grant));
    let current: VerifiedGrant;
    try { if (!grant) throw new Error("missing grant"); current = verifyEntrustment(grant, this.#context()); }
    catch { throw new TrustError("TRUST_UNAVAILABLE"); }
    if (current.terms.recipient !== this.identity.house || canonicalJson(current.projection) !== canonicalJson(projection)) throw new TrustError("TRUST_UNAVAILABLE");
    const broker = new LocalMeshBroker(this.identity.house, { principal: this.identity.house, permissions: [{ resource, revision: contentDigest(canonicalJson(payload)), operations: ["mesh.read"], expiresAt: current.terms.expiresAt, grant: grant! }] }, () => this.#context(), this.audit);
    return JSON.parse(new TextDecoder().decode(broker.authorizeAndRelease(resource, "mesh.read", payload))) as T;
  }
  async readAccepted(resource: string, transport: MeshExchange, edition?: string): Promise<DocumentProjection> {
    return (await this.readAcceptedBinding(resource, transport, edition)).projection;
  }
  async readAcceptedBinding(resource: string, transport: MeshExchange, edition?: string): Promise<AcceptedMeshRead> {
    for (const grant of [...this.#grants.values()].reverse()) {
      try {
        const { terms } = inspectEntrustment(grant, this.#context());
        if (terms.recipient !== this.identity.house || resourceKey(terms.resource) !== resource || (edition && terms.edition !== edition)) continue;
        if (grant.projection) return { projection: this.#answer(this.identity.house, { operation: "read", grant: entrustmentDigest(grant), query: "" }) as DocumentProjection, grant: entrustmentDigest(grant) };
        const projection = await this.request(terms.resource.houseId, { operation: "read", grant: entrustmentDigest(grant), query: "" }, transport) as DocumentProjection;
        const context = this.#context(), digest = entrustmentDigest(grant);
        verifyEntrustment(grant, { ...context, ownerProjection: id => id === digest ? projection : context.ownerProjection?.(id) ?? null });
        this.#transient.set(digest, projection); return { projection, grant: digest };
      } catch {}
    }
    throw new TrustError("TRUST_UNAVAILABLE");
  }
  async acceptPeer(card: PeerCard): Promise<void> {
    return this.#serial(async () => {
      const peer = parsePeerCard(card), prior = this.#peers.get(peer.house);
      if (prior && (peer.generation < prior.generation || (peer.generation === prior.generation && (peer.encryptionKey !== prior.encryptionKey || peer.endpoint !== prior.endpoint)))) throw new TrustError("TRUST_PEER_ROTATION_REQUIRED");
      this.#peers.set(peer.house, peer); await this.#persist();
    });
  }
  #transient = new Map<string, DocumentProjection>();
  #context(candidates: ReadonlyMap<string, Entrustment> = this.#grants): GrantVerification {
    const context: GrantVerification = { now: this.clock(), publicKey: house => house === this.identity.house ? this.identity.publicKey : this.#peers.get(house)?.signingKey ?? null, revoked: digest => this.#revoked.has(digest), parent: digest => this.#grants.get(digest) ?? candidates.get(digest) ?? null, ownerProjection: digest => materialize(digest, new Set()) };
    const materialize = (digest: string, seen: Set<string>): DocumentProjection | null => {
      const held = this.#artifacts.get(digest) ?? this.#transient.get(digest); if (held) return held;
      if (seen.has(digest) || seen.size > 16) throw new TrustError("TRUST_GRANT_REVOKED_OR_CYCLIC"); seen.add(digest);
      const grant = context.parent(digest); if (!grant) return null;
      const terms = inspectEntrustment(grant, { ...context, ownerProjection: id => this.#artifacts.get(id) ?? this.#transient.get(id) ?? null }).terms;
      if (terms.resource.houseId !== this.identity.house || !terms.parent) return null;
      const parent = materialize(terms.parent, seen); if (!parent) return null;
      const projection = projectDocument(parent.source, terms.resource, [terms.narrowing]);
      if (projection.edition !== terms.edition) throw new TrustError("TRUST_GRANT_DISCLOSURE_WIDENING");
      return projection;
    };
    return context;
  }
  async entrust(input: CreateEntrustment, transport: MeshExchange = httpMeshExchange()): Promise<Entrustment> {
    return this.#serial(async () => {
      if (!this.#peers.has(input.recipient)) throw new TrustError("TRUST_PEER_UNKNOWN");
      if (input.parent) {
        const existing = this.#grants.get(input.parent.digest);
        if (!existing) throw new TrustError("TRUST_GRANT_UNKNOWN");
        verifyEntrustment(existing, this.#context());
      }
      let grant = createEntrustment(this.identity, input);
      const digest = entrustmentDigest(grant), projection = projectDocument(input.source, input.resource, [input.disclosure]);
      const broker = new LocalMeshBroker(this.identity.house, { principal: this.identity.house, permissions: [{ resource: resourceKey(input.resource), revision: contentDigest(canonicalJson(grant)), operations: ["mesh.entrust"], expiresAt: input.expiresAt, grant: input.parent ? this.#grants.get(input.parent.digest)! : null }] }, () => this.#context(), this.audit);
      broker.authorizeAndRelease(resourceKey(input.resource), "mesh.entrust", grant);
      if (input.parent) {
        grant = await this.request(input.parent.terms.issuer, { operation: "approve-delegation", child: grant }, transport) as Entrustment;
        if (entrustmentDigest(grant) !== digest) throw new TrustError("TRUST_DELEGATION_APPROVAL_INVALID");
        verifyEntrustment(grant, { ...this.#context(), ownerProjection: id => id === digest ? projection : this.#context().ownerProjection?.(id) ?? null });
      }
      this.#grants.set(digest, grant);
      if (input.mode === "owner-query") { if (input.resource.houseId === this.identity.house) this.#artifacts.set(digest, projection); else this.#transient.set(digest, projection); }
      await this.#persist(); return grant;
    });
  }
  async acceptGrant(grant: Entrustment, parents: readonly Entrustment[] = []): Promise<string> {
    return this.#serial(async () => {
      const candidates = new Map(this.#grants);
      for (const parent of parents) { if (parent.projection !== null) throw new TrustError("TRUST_PARENT_SOURCE_FORBIDDEN"); candidates.set(entrustmentDigest(parent), parent); }
      const context = { ...this.#context(), parent: (digest: string) => candidates.get(digest) ?? null };
      if (grant.projection) {
        const checked = verifyEntrustment(grant, context);
        if (checked.terms.recipient !== this.identity.house) throw new TrustError("TRUST_GRANT_RECIPIENT_INVALID");
      } else {
        const metadata = inspectEntrustment(grant, context);
        if (metadata.terms.recipient !== this.identity.house || metadata.terms.mode !== "owner-query") throw new TrustError("TRUST_GRANT_RECIPIENT_INVALID");
      }
      for (const parent of parents) this.#grants.set(entrustmentDigest(parent), parent);
      const digest = entrustmentDigest(grant); this.#grants.set(digest, structuredClone(grant)); await this.#persist(); return digest;
    });
  }
  /** {<Revocation follows signed descendant chains and queues only grants for which this house is issuer or recipient. Ignoring existing revocations here discovers additional denials; it never authorizes a read. Each harbor forwards its own affected grants, so no fully connected peer graph or transferable unsigned authority is assumed. ^invariant ^revocation-propagation>} */
  #recordRevocation(digest: string, sender?: string): void {
    const context = { ...this.#context(), revoked: () => false };
    const affected = [...this.#grants.values()].flatMap(grant => {
      try { const metadata = inspectEntrustment(grant, context); return metadata.chain.includes(digest) ? [metadata] : []; }
      catch { return []; }
    });
    for (const metadata of affected) {
      const alreadyRevoked = this.#revoked.has(metadata.digest);
      this.#revoked.add(metadata.digest); this.#artifacts.delete(metadata.digest); this.#transient.delete(metadata.digest);
      if (alreadyRevoked || ![metadata.terms.issuer, metadata.terms.recipient].includes(this.identity.house)) continue;
      for (const peer of [metadata.terms.issuer, metadata.terms.recipient]) {
        if (peer !== this.identity.house && peer !== sender && !this.#pendingRevocations.some(item => item.peer === peer && item.digest === metadata.digest)) this.#pendingRevocations.push({ peer, digest: metadata.digest });
      }
    }
    this.#revoked.add(digest); this.#artifacts.delete(digest); this.#transient.delete(digest);
  }
  async revoke(digest: string, transport?: MeshExchange): Promise<void> {
    await this.#serial(async () => {
      const grant = this.#grants.get(sha256Digest(digest));
      if (!grant) throw new TrustError("TRUST_GRANT_UNKNOWN");
      if (this.#revoked.has(digest)) return;
      const checked = verifyEntrustment(grant, this.#context());
      if (checked.terms.issuer !== this.identity.house && checked.terms.recipient !== this.identity.house) throw new TrustError("TRUST_DENIED");
      const broker = new LocalMeshBroker(this.identity.house, { principal: this.identity.house, permissions: [{ resource: resourceKey(checked.terms.resource), revision: contentDigest(canonicalJson({ revoke: digest })), operations: ["mesh.revoke"], expiresAt: checked.terms.expiresAt, grant: null }] }, () => this.#context(), this.audit);
      broker.authorizeAndRelease(resourceKey(checked.terms.resource), "mesh.revoke", { revoke: digest });
      this.#recordRevocation(digest); await this.#persist();
    });
    if (transport) await this.flushRevocations(transport);
  }
  async flushRevocations(transport: MeshExchange): Promise<void> {
    const pending = [...this.#pendingRevocations];
    const delivered = await Promise.all(pending.map(async item => { try { const reply = await this.request(item.peer, { operation: "revocation", digest: item.digest }, transport); return (reply as { recorded?: unknown })?.recorded === true ? item : null; } catch { return null; } }));
    await this.#serial(async () => { this.#pendingRevocations = this.#pendingRevocations.filter(item => !delivered.some(sent => sent?.peer === item.peer && sent.digest === item.digest)); await this.#persist(); });
  }
  #answer(requester: string, request: MeshReadRequest): unknown {
    const candidates = new Map(this.#grants);
    if (request.proof) {
      if (request.proof.parents.length > 16 || request.proof.parents.some(parent => parent.projection !== null)) throw new TrustError("TRUST_PARENT_SOURCE_FORBIDDEN");
      for (const parent of request.proof.parents) if (!candidates.has(entrustmentDigest(parent))) candidates.set(entrustmentDigest(parent), parent);
      if (entrustmentDigest(request.proof.grant) !== request.grant) throw new TrustError("TRUST_GRANT_BINDING_INVALID");
      if (!candidates.has(request.grant)) candidates.set(request.grant, request.proof.grant);
    }
    const grant = candidates.get(sha256Digest(request.grant));
    if (!grant) throw new TrustError("TRUST_UNAVAILABLE");
    const metadata = inspectEntrustment(grant, this.#context(candidates));
    if (metadata.terms.recipient !== requester || (metadata.terms.issuer !== this.identity.house && metadata.terms.resource.houseId !== this.identity.house && !this.#grants.has(request.grant))) throw new TrustError("TRUST_UNAVAILABLE");
    const checked = verifyEntrustment(grant, this.#context(candidates));
    if (checked.terms.recipient !== requester) throw new TrustError("TRUST_UNAVAILABLE");
    const operation: MeshOperation = request.operation === "query" ? "mesh.query" : "mesh.read";
    if (!checked.terms.operations.includes(operation)) throw new TrustError("TRUST_UNAVAILABLE");
    let matches = false;
    if (request.operation === "query") {
      if (request.query.startsWith("^")) { const index = new DisclosedRenownIndex(`trust-query://${request.grant}`); try { index.replace([checked.projection]); matches = index.select(request.query).size > 0; } finally { index.close(); } }
      else matches = checked.projection.text.toLocaleLowerCase().includes(request.query.toLocaleLowerCase());
    }
    const body = request.operation === "read" ? checked.projection : { schema: "trust-query@1", status: "complete", results: matches ? [checked.projection] : [] };
    const broker = new LocalMeshBroker(this.identity.house, { principal: requester, permissions: [{ resource: resourceKey(checked.terms.resource), revision: contentDigest(canonicalJson(body)), operations: [operation], expiresAt: checked.terms.expiresAt, grant }] }, () => this.#context(candidates), this.audit);
    return JSON.parse(new TextDecoder().decode(broker.authorizeAndRelease(resourceKey(checked.terms.resource), operation, body)));
  }
  async receive(sealed: SealedMessage): Promise<SealedMessage> {
    return this.#serial(async () => {
      const plaintext = await openMessage(this.identity.house, this.encryption, sealed), envelope = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plaintext)) as SignedEnvelope;
      const hint = JSON.parse(Buffer.from(envelope.payload, "base64").toString()), peer = this.#peers.get(houseId(hint.issuer));
      if (!peer) throw new TrustError("TRUST_UNAVAILABLE");
      const now = Date.parse(this.clock()); for (const [key, entry] of this.#replay) if (Date.parse(entry.expiresAt) <= now) this.#replay.delete(key);
      const replay: ReplayLedger = { consume: (issuer, nonce, expiresAt) => { const key = `${issuer}:${nonce}`; if (this.#replay.has(key)) return false; if (this.#replay.size >= 50_000 || Date.parse(expiresAt) - now > 60_000) throw new TrustError("TRUST_REQUEST_LIMIT"); this.#replay.set(key, { issuer, nonce, expiresAt }); return true; } };
      const message = verifyMessage(envelope, peer.signingKey, this.identity.house, this.clock(), replay);
      await this.#persist();
      if (message.kind !== "request") throw new TrustError("TRUST_REQUEST_INVALID");
      let body: unknown;
      try {
        const operation = (message.body as Record<string, unknown>)?.operation;
        let value: unknown;
        if (operation === "revocation") {
          const input = object(message.body, ["operation", "digest"]), digest = sha256Digest(input.digest), grant = this.#grants.get(digest);
          if (!grant) { value = { recorded: false }; }
          else if (this.#revoked.has(digest)) { value = { recorded: true }; }
          else {
            const metadata = inspectEntrustment(grant, this.#context());
            if (![metadata.terms.issuer, metadata.terms.recipient, metadata.terms.resource.houseId].includes(peer.house)) throw new TrustError("TRUST_DENIED");
            this.#recordRevocation(digest, peer.house); await this.#persist(); value = { recorded: true };
          }
        } else if (operation === "approve-delegation") {
          const input = object(message.body, ["operation", "child"]), child = input.child as Entrustment;
          const metadata = inspectEntrustment(child, this.#context());
          if (metadata.terms.issuer !== peer.house || !metadata.terms.parent) throw new TrustError("TRUST_DENIED");
          const approved = approveDelegation(this.identity, child, this.#context()), parent = this.#grants.get(metadata.terms.parent)!;
          const broker = new LocalMeshBroker(this.identity.house, { principal: peer.house, permissions: [{ resource: resourceKey(metadata.terms.resource), revision: contentDigest(canonicalJson(approved.grant)), operations: ["mesh.entrust"], expiresAt: metadata.terms.expiresAt, grant: parent }] }, () => this.#context(), this.audit);
          broker.authorizeAndRelease(resourceKey(metadata.terms.resource), "mesh.entrust", approved.grant);
          this.#grants.set(metadata.digest, approved.grant);
          if (metadata.terms.mode === "owner-query") { if (metadata.terms.resource.houseId === this.identity.house) this.#artifacts.set(metadata.digest, approved.projection); else this.#transient.set(metadata.digest, approved.projection); }
          await this.#persist(); value = approved.grant;
        } else {
          const input = object(message.body, ["operation", "grant", "query"], ["proof"]);
          if (!["read", "query"].includes(String(input.operation)) || typeof input.query !== "string" || input.query.length > 2000) throw new TrustError("TRUST_REQUEST_INVALID");
          value = this.#answer(peer.house, { operation: input.operation as "read" | "query", grant: sha256Digest(input.grant), query: input.query, ...(input.proof ? { proof: input.proof as GrantBundle } : {}) });
        }
        body = { ok: true, request: message.nonce, value };
      }
      catch { body = { ok: false, request: message.nonce, error: "TRUST_UNAVAILABLE" }; }
      const response = signMessage(this.identity, { audience: peer.house, issuedAt: this.clock(), expiresAt: message.expiresAt, kind: "response", body });
      return sealMessage(peer.house, peer.encryptionKey, new TextEncoder().encode(canonicalJson(response)));
    });
  }
  async request(peerHouse: string, request: MeshRemoteRequest, transport: MeshExchange, signal?: AbortSignal): Promise<unknown> {
    const peer = this.#peers.get(houseId(peerHouse)); if (!peer) throw new TrustError("TRUST_PEER_UNKNOWN");
    const now = instant(this.clock()), expiresAt = new Date(Date.parse(now) + 60_000).toISOString();
    const body = (request.operation === "read" || request.operation === "query") && this.#grants.has(request.grant) ? { ...request, proof: this.exportGrant(request.grant) } : request;
    const signed = signMessage(this.identity, { audience: peer.house, issuedAt: now, expiresAt, kind: "request", body });
    const nonce = JSON.parse(Buffer.from(signed.payload, "base64").toString()).nonce;
    const reply = await transport.exchange(peer, await sealMessage(peer.house, peer.encryptionKey, new TextEncoder().encode(canonicalJson(signed))), signal);
    const response = verifyMessage(JSON.parse(new TextDecoder().decode(await openMessage(this.identity.house, this.encryption, reply))), peer.signingKey, this.identity.house, this.clock());
    const result = object(response.body, ["ok", "request"], ["value", "error"]);
    if (response.kind !== "response" || result.request !== nonce || result.ok !== true) throw new TrustError("TRUST_UNAVAILABLE");
    return result.value;
  }
}

export function httpMeshExchange(fetcher: typeof fetch = fetch): MeshExchange {
  return { async exchange(peer, message, signal) {
    const response = await fetcher(new URL("mesh/v1/exchange", peer.endpoint), { method: "POST", headers: { "Content-Type": "application/json" }, body: canonicalJson(message), redirect: "error", credentials: "omit", referrerPolicy: "no-referrer", signal: signal ?? AbortSignal.timeout(30_000) });
    if (!response.ok || Number(response.headers.get("content-length") ?? 0) > 16_000_000) throw new TrustError("TRUST_PEER_UNAVAILABLE");
    const reader = response.body?.getReader(); if (!reader) throw new TrustError("TRUST_PEER_UNAVAILABLE");
    const chunks: Uint8Array[] = []; let size = 0;
    for (;;) { const item = await reader.read(); if (item.done) break; size += item.value.length; if (size > 16_000_000) { await reader.cancel(); throw new TrustError("TRUST_RESPONSE_TOO_LARGE"); } chunks.push(item.value); }
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as SealedMessage;
  } };
}
