import { randomBytes, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readFile, realpath, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { b64, canonical, demand, digest, hash, house, identifier, keyId, list, record, text, timestamp, unb64, type Envelope } from "./protocol-codec.js";
import { authorizeSigner, certificate, createRoot, delegateDevice, deviceSign, deviceVerify, protectSecret, recoveryExport, recoveryImport, unprotectSecret, verifyRootStatus, type DeviceProof, type DeviceSigner, type RootStatus, type VerificationContext } from "./protocol-identity.js";
import { createPeer, createTransportIdentity, verifyPeer, type ProtocolPeer, type TransportIdentity } from "./protocol-peer.js";
import { createGrant, createRelease, grantId, releaseId, revokeGrant, verifyGrant, verifyRelease, verifyRevocation, type AccessGrant, type GrantOperation, type ReleaseFile, type ReleaseVerification, type SignedGrant, type SignedRelease } from "./protocol-release.js";
import { openTransfer, sealTransfer, type TransferMetadata, type TransferSink } from "./protocol-stream.js";
import { automaticClaims, attachRenownClaims, verifyRenownClaims } from "./standalone-renown.js";
import { createReadRequest, verifyReadRequest, createQueryResponse, requestId, type QueryOffer, type QueryRequest } from "./protocol-query.js";
import type { ByteStream } from "./protocol-stream.js";
import { exclusiveWrite, fileBytes, noSymlinks, openSelectedFile, privateDirectory, TrustStore, writeNewStream, type StoredBlobWriter } from "./standalone-storage.js";

export type ServiceOperation = "release" | "verify" | "share" | "receive" | "export" | "contact" | "revoke" | "rotate" | "status" | "list" | "query" | "publish";
export interface ApplicationSession { readonly application: string; readonly operations: readonly ServiceOperation[]; readonly approvedFiles: readonly string[]; readonly approvedOutputs: readonly string[]; readonly recipients: readonly string[]; }
export interface ProfileAccount { readonly schema: "trust-account@1"; readonly application: string; readonly signer: DeviceSigner; readonly transport: TransportIdentity; readonly transportGeneration: number; readonly storageKey: string; }
interface ServiceState { schema: "trust-state@1"; contacts: ProtocolPeer[]; releases: string[]; grants: SignedGrant[]; revoked: string[]; replay: string[]; statuses: { root: string; envelope: Envelope }[]; sequence: number; }
const emptyState = (): ServiceState => ({ schema: "trust-state@1", contacts: [], releases: [], grants: [], revoked: [], replay: [], statuses: [], sequence: 0 });
const profilePurpose = "trust-local-account@1";
export interface InitializeOptions { readonly profile: string; readonly application: string; readonly password: string; readonly recoveryPassword: string; readonly recoveryFile: string; readonly now?: string; }

export async function initializeTrust(options: InitializeOptions): Promise<{ house: string; contact: ProtocolPeer; recoveryFile: string }> {
  demand(options.password !== options.recoveryPassword, "TRUST_SEPARATE_RECOVERY_PASSWORD");
  const profile = await privateDirectory(options.profile), recoveryFile = resolve(options.recoveryFile); await noSymlinks(dirname(recoveryFile));
  demand(!recoveryFile.startsWith(`${profile}/`), "TRUST_RECOVERY_OUTSIDE_PROFILE");
  for (const path of [join(profile, "account.json"), recoveryFile]) { try { await lstat(path); throw new Error("TRUST_INITIALIZATION_EXISTS"); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; } }
  const now = timestamp(options.now ?? new Date().toISOString()), expiry = new Date(Date.parse(now) + 365 * 86400_000).toISOString(), root = createRoot(), signer = delegateDevice(root, identifier(options.application), now, expiry), transport = await createTransportIdentity();
  const account: ProfileAccount = { schema: "trust-account@1", application: options.application, signer, transport, transportGeneration: 1, storageKey: b64(randomBytes(32)) };
  const recovery = recoveryExport(root, options.recoveryPassword), protectedAccount = protectSecret(account, options.password, profilePurpose);
  const store = await TrustStore.open(profile, unb64(account.storageKey));
  try { await store.write("state", emptyState()); await exclusiveWrite(recoveryFile, recovery); await exclusiveWrite(join(profile, "account.json"), protectedAccount); }
  finally { store.close(); }
  return { house: root.house, contact: createPeer(signer, transport.publicKey, 1, now), recoveryFile };
}
async function loadAccount(profile: string, password: string): Promise<ProfileAccount> {
  const path = join(await noSymlinks(profile), "account.json"), file = await openSelectedFile(path, [path]); let encoded: string;
  try { demand((await file.stat()).size <= 1_048_576, "TRUST_CONTROL_LIMIT"); encoded = await file.readFile("utf8"); } finally { await file.close(); }
  const row = record(unprotectSecret(encoded, password, profilePurpose), ["schema", "application", "signer", "transport", "transportGeneration", "storageKey"]);
  demand(row.schema === "trust-account@1", "TRUST_SCHEMA"); const account = row as unknown as ProfileAccount;
  demand(certificate(account.signer).application === identifier(account.application) && unb64(account.storageKey, 32).length === 32, "TRUST_ACCOUNT_BINDING"); return account;
}
/** {<The host supplies an application session outside the request stream. Requests cannot select a principal, signer, clock, permissions, or profile root. The service enforces exact approved input/output paths and recipient ceilings even if the client is malicious. Native containment is a separate reported capability. ^contract ^application-session ^local-authority>} */
export class TrustService {
  private constructor(readonly profile: string, private account: ProfileAccount, private readonly store: TrustStore, readonly session: ApplicationSession, private readonly clock: () => string) {}
  static async open(profile: string, password: string, session: ApplicationSession, clock = () => new Date().toISOString()): Promise<TrustService> {
    const root = await privateDirectory(profile), account = await loadAccount(root, password);
    demand(account.application === identifier(session.application), "TRUST_APPLICATION_DENIED");
    const policy: ApplicationSession = { application: session.application, operations: Object.freeze([...new Set(session.operations)]), approvedFiles: Object.freeze([...new Set(session.approvedFiles.map(path => resolve(path)))]), approvedOutputs: Object.freeze([...new Set(session.approvedOutputs.map(path => resolve(path)))]), recipients: Object.freeze([...new Set(session.recipients.map(house))]) };
    return new TrustService(root, account, await TrustStore.open(root, unb64(account.storageKey)), Object.freeze(policy), clock);
  }
  close(): void { this.store.close(); }
  get identity(): string { return keyId(this.account.signer.root); }
  get contact(): ProtocolPeer { return createPeer(this.account.signer, this.account.transport.publicKey, this.account.transportGeneration, this.now()); }
  capabilities() { return { protocol: "trust/1", application: this.session.application, identity: this.identity, formats: ["trust-release@1", "trust-access@1", "trust-bundle@1"], arbitraryFiles: true, streaming: true, nativeContainment: "not-established", operations: this.session.operations }; }
  private now(): string { return timestamp(this.clock()); }
  private allowed(operation: ServiceOperation): void { demand(this.session.operations.includes(operation), "TRUST_OPERATION_DENIED"); }
  private output(path: string): string { const result = resolve(path); demand(this.session.approvedOutputs.includes(result), "TRUST_OUTPUT_NOT_APPROVED"); return result; }
  private async state(): Promise<ServiceState> {
    const value = await this.store.read("state"); demand(value, "TRUST_STATE_MISSING");
    const row = record(value, ["schema", "contacts", "releases", "grants", "revoked", "replay", "statuses", "sequence"]); demand(row.schema === "trust-state@1", "TRUST_SCHEMA");
    for (const key of ["contacts", "releases", "grants", "revoked", "replay", "statuses"]) list(row[key], 4096);
    return row as unknown as ServiceState;
  }
  private context(state: ServiceState, issuer?: string): VerificationContext {
    const pinnedRoots = new Map([[this.identity, this.account.signer.root], ...state.contacts.map(peer => [peer.house, peer.proof.root] as [string, string])]);
    const statuses = new Map(state.statuses.map(item => [keyId(item.root), verifyRootStatus(item.envelope, item.root)]));
    return { now: this.now(), pinnedRoots, statuses };
  }
  private async audit(state: ServiceState, operation: string, details: Record<string, unknown>): Promise<void> {
    for (const values of [state.contacts, state.releases, state.grants, state.revoked, state.replay, state.statuses]) demand(values.length <= 4096, "TRUST_STATE_LIMIT");
    const sequence = state.sequence + 1;
    await this.store.write(`audit-${sequence}`, { schema: "trust-audit@1", sequence, application: this.session.application, principal: this.identity, operation, at: this.now(), ...details });
    state.sequence = sequence; await this.store.write("state", state);
  }
  private async artifact(id: string): Promise<SignedRelease> {
    digest(id); const state = await this.state(); demand(state.releases.includes(id), "TRUST_RELEASE_UNKNOWN");
    const source = await this.store.read(`release-${id}`); demand(source, "TRUST_RELEASE_UNKNOWN"); const manifest = (source as SignedRelease).manifest;
    const checked = verifyRelease(source, this.context(state, manifest?.issuer), verifyRenownClaims); demand(checked.verification.release === id, "TRUST_RELEASE_BINDING"); return checked.artifact;
  }
  private checkRead(release: SignedRelease, state: ServiceState, operation: GrantOperation = "read"): SignedGrant | null {
    if (release.manifest.issuer === this.identity) return null;
    const grants = state.grants.filter(grant => grant.terms.mode === "snapshot" && grant.terms.release === releaseId(release) && grant.terms.recipient === this.identity && grant.terms.operations.includes(operation));
    for (const candidate of grants) {
      try { return verifyGrant(candidate, { ...this.context(state, candidate.terms.issuer), recipient: this.identity, release, parents: new Map(state.grants.map(grant => [grantId(grant), grant])), revoked: new Set(state.revoked) }); }
      catch { }
    }
    throw new Error("TRUST_ACCESS_UNAVAILABLE");
  }
  async list(): Promise<{ releases: string[]; contacts: ProtocolPeer[]; grants: SignedGrant[] }> { this.allowed("list"); const state = await this.state(); return { releases: state.releases, contacts: state.contacts, grants: state.grants.filter(grant => !state.revoked.includes(grantId(grant))) }; }
  async approveContact(input: unknown, expectedHouse: string): Promise<ProtocolPeer> {
    this.allowed("contact"); demand(this.session.recipients.includes(expectedHouse), "TRUST_RECIPIENT_NOT_APPROVED");
    return this.store.lock(async () => { const state = await this.state(), contact = verifyPeer(input, { ...this.context(state, expectedHouse), expectedIssuer: expectedHouse }, state.contacts.find(peer => peer.house === expectedHouse));
      demand(contact.house === expectedHouse, "TRUST_CONTACT_FINGERPRINT"); state.contacts = [...state.contacts.filter(peer => peer.house !== expectedHouse), contact]; await this.audit(state, "contact", { identity: contact.house }); return contact; });
  }
  async release(paths: readonly string[], options: { readonly subject?: string; readonly predecessor?: string; readonly claims?: string } = {}): Promise<{ artifact: SignedRelease; verification: ReleaseVerification }> {
    this.allowed("release"); demand(paths.length > 0 && paths.length <= 1024, "TRUST_RELEASE_FILES");
    return this.store.lock(async () => {
      const state = await this.state(); authorizeSigner(this.account.signer, "release", this.now(), this.session.application);
      const previous = options.predecessor ? await this.artifact(options.predecessor) : null;
      if (previous) demand(previous.manifest.issuer === this.identity && (!options.subject || options.subject === previous.manifest.subject), "TRUST_PREDECESSOR_OWNER");
      const files: ReleaseFile[] = []; for (const [index, path] of paths.entries()) files.push(await this.store.capture(path, this.session.approvedFiles, `f${index}`));
      const claims = options.claims === undefined ? automaticClaims(files) : attachRenownClaims(options.claims, files);
      const subject = options.subject ?? previous?.manifest.subject;
      const artifact = createRelease(this.account.signer, files, { now: this.now(), claims, ...(subject ? { subject } : {}), ...(options.predecessor ? { predecessor: options.predecessor } : {}) });
      const checked = verifyRelease(artifact, this.context(state, this.identity), verifyRenownClaims); await this.store.write(`release-${checked.verification.release}`, artifact);
      if (!state.releases.includes(checked.verification.release)) state.releases.push(checked.verification.release); await this.audit(state, "release", { release: checked.verification.release });
      return { artifact, verification: { ...checked.verification, content: "verified" } };
    });
  }
  async verify(id: string): Promise<ReleaseVerification> {
    this.allowed("verify"); const artifact = await this.artifact(id), state = await this.state(); this.checkRead(artifact, state);
    const checked = verifyRelease(artifact, this.context(state, artifact.manifest.issuer), verifyRenownClaims);
    for (const file of artifact.manifest.files) for await (const _bytes of this.store.blob(file)) { }
    return { ...checked.verification, content: "verified" };
  }
  async share(id: string, recipient: string, path: string | null, options: { readonly expiresAt: string; readonly mode?: AccessGrant["mode"]; readonly remainingDepth?: number; readonly operations?: readonly GrantOperation[] }): Promise<{ grant: SignedGrant; bundle: string | null; offer: QueryOffer }> {
    this.allowed("share"); demand(this.session.recipients.includes(recipient), "TRUST_RECIPIENT_NOT_APPROVED"); const destination = path === null ? null : this.output(path);
    return this.store.lock(async () => {
      const state = await this.state(), release = await this.artifact(id), parent = this.checkRead(release, state, "delegate"), peer = state.contacts.find(peer => peer.house === recipient); demand(peer, "TRUST_CONTACT_UNKNOWN");
      verifyPeer(peer, this.context(state, recipient));
      const grant = createGrant(this.account.signer, release, recipient, { now: this.now(), ...options, ...(parent ? { parent } : {}) });
      const all = [...state.grants, grant], parents = this.ancestors(grant, all);
      verifyGrant(grant, { ...this.context(state, grant.terms.issuer), recipient, release, parents: new Map(all.map(grant => [grantId(grant), grant])), revoked: new Set(state.revoked) });
      demand(grant.terms.mode === "snapshot" ? destination !== null : destination === null, "TRUST_SHARE_MODE");
      state.grants.push(grant); await this.audit(state, "share", { release: id, grant: grantId(grant), recipient });
      if (destination) await writeNewStream(destination, sealTransfer({ schema: "trust-transfer@1", release, grant, parents }, peer, file => this.store.blob(file)));
      return { grant, bundle: destination, offer: { release, grant, parents } };
    });
  }
  private ancestors(grant: SignedGrant, all: readonly SignedGrant[]): SignedGrant[] {
    const out: SignedGrant[] = []; let current = grant;
    while (current.terms.parent) { demand(out.length < 16, "TRUST_GRANT_DEPTH"); const parent = all.find(candidate => grantId(candidate) === current.terms.parent); demand(parent && !out.includes(parent), "TRUST_GRANT_PARENT"); out.push(parent); current = parent; } return out;
  }
  async shareStream(id: string, recipient: string, expiresAt: string): Promise<{ grant: SignedGrant; stream: ByteStream }> {
    this.allowed("share"); demand(this.session.recipients.includes(recipient), "TRUST_RECIPIENT_NOT_APPROVED");
    const prepared = await this.store.lock(async () => {
      const state = await this.state(), release = await this.artifact(id), parent = this.checkRead(release, state, "delegate"), peer = state.contacts.find(peer => peer.house === recipient); demand(peer, "TRUST_CONTACT_UNKNOWN"); verifyPeer(peer, this.context(state));
      const grant = createGrant(this.account.signer, release, recipient, { now: this.now(), expiresAt, ...(parent ? { parent } : {}) }), parents = this.ancestors(grant, state.grants);
      verifyGrant(grant, { ...this.context(state), recipient, release, parents: new Map(state.grants.map(grant => [grantId(grant), grant])), revoked: new Set(state.revoked) });
      state.grants.push(grant); await this.audit(state, "share-stream", { release: id, recipient, grant: grantId(grant) }); return { release, grant, parents, peer };
    });
    const service = this;
    return { grant: prepared.grant, stream: (async function* () {
      const state = await service.state(); verifyGrant(prepared.grant, { ...service.context(state), recipient, release: prepared.release, parents: new Map(state.grants.map(grant => [grantId(grant), grant])), revoked: new Set(state.revoked) });
      yield* sealTransfer({ schema: "trust-transfer@1", release: prepared.release, grant: prepared.grant, parents: prepared.parents }, prepared.peer, file => service.store.blob(file));
    })() };
  }
  async receive(path: string): Promise<ReleaseVerification> {
    this.allowed("receive");
    const source = await openSelectedFile(path, this.session.approvedFiles);
    try { return await this.receiveStream(fileBytes(source)); } finally { await source.close(); }
  }
  async receiveStream(source: ByteStream): Promise<ReleaseVerification> {
    this.allowed("receive");
    return this.store.lock(async () => {
      const state = await this.state(), writers = new Map<string, StoredBlobWriter>(); let metadata: TransferMetadata | null = null;
      const sink: TransferSink = {
        begin: async incoming => { demand(!state.replay.includes(grantId(incoming.grant)), "TRUST_TRANSFER_REPLAY"); metadata = incoming; },
        write: async (file, bytes) => { let writer = writers.get(file.id); if (!writer) { writer = await this.store.writer(); writers.set(file.id, writer); } await writer.write(bytes); },
        commit: async () => {
          demand(metadata, "TRUST_TRANSFER_METADATA"); const fresh = await this.state();
          verifyGrant(metadata.grant, { ...this.context(fresh, metadata.grant.terms.issuer), recipient: this.identity, release: metadata.release, parents: new Map(metadata.parents.map(grant => [grantId(grant), grant])), revoked: new Set(fresh.revoked) });
          for (const file of metadata.release.manifest.files) { let writer = writers.get(file.id); if (!writer) { writer = await this.store.writer(); writers.set(file.id, writer); } await writer.finish(file); }
          for (const file of metadata.release.manifest.files) await this.store.install(writers.get(file.id)!, file);
          const id = releaseId(metadata.release); await this.store.write(`release-${id}`, metadata.release);
          if (!fresh.releases.includes(id)) fresh.releases.push(id); for (const grant of [...metadata.parents, metadata.grant]) if (!fresh.grants.some(existing => grantId(existing) === grantId(grant))) fresh.grants.push(grant);
          fresh.replay.push(grantId(metadata.grant)); await this.audit(fresh, "receive", { release: id, grant: grantId(metadata.grant) });
        },
        abort: async () => { for (const writer of writers.values()) await writer.abort(); },
      };
      const result = await openTransfer(source, this.identity, this.account.transport, { ...this.context(state), revoked: new Set(state.revoked) }, sink, verifyRenownClaims);
      return { ...verifyRelease(result.metadata.release, this.context(state, result.metadata.release.manifest.issuer), verifyRenownClaims).verification, content: "verified" };
    });
  }
  async createQuery(offer: QueryOffer): Promise<QueryRequest> {
    this.allowed("query"); demand(this.session.recipients.includes(offer.release.manifest.issuer), "TRUST_RECIPIENT_NOT_APPROVED");
    return this.store.lock(async () => {
      const state = await this.state(); demand(offer.grant.terms.recipient === this.identity, "TRUST_QUERY_RECIPIENT");
      const request = createReadRequest(this.account.signer, offer, this.now());
      verifyReadRequest(request, offer, { ...this.context(state), revoked: new Set(state.revoked) });
      await this.store.write(`query-${requestId(request)}`, { consumed: false, offer });
      await this.audit(state, "query-request", { request: requestId(request), release: releaseId(offer.release) }); return { ...offer, request };
    });
  }
  async answerQuery(query: QueryRequest, path: string): Promise<void> {
    this.allowed("query"); const output = this.output(path);
    await this.store.lock(async () => {
      const state = await this.state(), id = requestId(query.request), checked = verifyReadRequest(query.request, query, { ...this.context(state), revoked: new Set(state.revoked) });
      demand(checked.owner === this.identity && this.session.recipients.includes(checked.recipient), "TRUST_QUERY_OWNER");
      demand(!state.replay.includes(id), "TRUST_QUERY_REPLAY");
      const release = await this.artifact(checked.release), peer = state.contacts.find(peer => peer.house === checked.recipient); demand(peer, "TRUST_CONTACT_UNKNOWN"); verifyPeer(peer, this.context(state));
      state.replay.push(id); await this.audit(state, "query-answer", { request: id, release: checked.release });
      await writeNewStream(output, sealTransfer({ schema: "trust-transfer@1", release, grant: query.grant, parents: query.parents, query: createQueryResponse(this.account.signer, query.request, this.now()) }, peer, file => this.store.blob(file)));
    });
  }
  async receiveQuery(path: string, request: string, fileId: string, destination: string): Promise<ReleaseVerification> {
    this.allowed("query"); const output = this.output(destination); digest(request);
    return this.store.lock(async () => {
      const pending = await this.store.read(`query-${request}`) as { consumed: boolean; offer: QueryOffer } | null; demand(pending && !pending.consumed, "TRUST_QUERY_UNSOLICITED");
      const selected = pending.offer.release.manifest.files.find(file => file.id === fileId); demand(selected, "TRUST_FILE_UNKNOWN");
      const state = await this.state(), writer = await this.store.writer(); let committed = false;
      try {
        const source = await openSelectedFile(path, this.session.approvedFiles);
        const result = await openTransfer(fileBytes(source), this.identity, this.account.transport, { ...this.context(state), revoked: new Set(state.revoked), expectedQuery: request }, {
          async begin(metadata) { demand(releaseId(metadata.release) === releaseId(pending.offer.release) && grantId(metadata.grant) === grantId(pending.offer.grant), "TRUST_QUERY_BINDING"); },
          async write(file, bytes) { if (file.id === fileId) await writer.write(bytes); },
          async commit() { await writer.finish(selected); committed = true; },
          async abort() { await writer.abort(); },
        }, verifyRenownClaims);
        demand(committed, "TRUST_QUERY_INCOMPLETE");
        verifyReadRequest(result.metadata.query!.request, pending.offer, { ...this.context(state), revoked: new Set(state.revoked) });
        await this.store.write(`query-${request}`, { consumed: true, offer: pending.offer }); await this.audit(state, "query-receive", { request });
        await writeNewStream(output, this.store.stagedBlob(writer, selected)); return result.verification;
      } finally { await writer.abort(); }
    });
  }
  async publish(id: string, directory: string): Promise<{ release: string; directory: string }> {
    this.allowed("publish"); const destination = this.output(directory);
    const state = await this.state(), artifact = await this.artifact(id); this.checkRead(artifact, state, "publish");
    await noSymlinks(dirname(destination)); const { mkdir } = await import("node:fs/promises"); await mkdir(destination, { mode: 0o700 });
    try { for (const file of artifact.manifest.files) await writeNewStream(join(destination, file.id), this.store.blob(file)); await exclusiveWrite(join(destination, "release.trust.json"), canonical(artifact)); }
    catch (error) { await rm(destination, { recursive: true, force: true }); throw error; }
    return { release: id, directory: destination };
  }
  async exportFile(id: string, fileId: string, path: string): Promise<void> {
    this.allowed("export"); const destination = this.output(path), artifact = await this.artifact(id), state = await this.state(); this.checkRead(artifact, state);
    const file = artifact.manifest.files.find(file => file.id === fileId); demand(file, "TRUST_FILE_UNKNOWN"); await writeNewStream(destination, this.store.blob(file));
  }
  async exportProof(id: string, path: string): Promise<void> {
    this.allowed("export"); const artifact = await this.artifact(id), state = await this.state(); this.checkRead(artifact, state); await exclusiveWrite(this.output(path), canonical(artifact));
  }
  async revoke(id: string): Promise<DeviceProof> {
    this.allowed("revoke"); return this.store.lock(async () => {
      const state = await this.state(), grant = state.grants.find(grant => grantId(grant) === id); demand(grant, "TRUST_GRANT_UNKNOWN");
      const revocation = revokeGrant(this.account.signer, grant, this.now()); if (!state.revoked.includes(id)) state.revoked.push(id); await this.audit(state, "revoke", { grant: id }); return revocation;
    });
  }
  async importRevocation(input: unknown, id: string): Promise<void> {
    this.allowed("revoke"); await this.store.lock(async () => { const state = await this.state(), grant = state.grants.find(grant => grantId(grant) === id); demand(grant, "TRUST_GRANT_UNKNOWN"); verifyRevocation(input, grant, this.context(state, grant.terms.issuer)); if (!state.revoked.includes(id)) state.revoked.push(id); await this.audit(state, "import-revocation", { grant: id }); });
  }
  async importStatus(root: string, envelope: Envelope): Promise<void> {
    this.allowed("status"); await this.store.lock(async () => { const state = await this.state(), issuer = keyId(root); demand(this.context(state).pinnedRoots?.get(issuer) === root, "TRUST_STATUS_UNPINNED");
      const previous = state.statuses.find(item => item.root === root), status = verifyRootStatus(envelope, root, previous ? verifyRootStatus(previous.envelope, root) : undefined); demand(status.asOf <= this.now(), "TRUST_STATUS_FUTURE");
      state.statuses = [...state.statuses.filter(item => item.root !== root), { root, envelope }]; await this.audit(state, "status", { issuer, sequence: status.sequence }); });
  }
  async rotateDevice(password: string, recovery: string, recoveryPassword: string): Promise<ProtocolPeer> {
    this.allowed("rotate"); return this.store.lock(async () => {
      const root = recoveryImport(recovery, recoveryPassword); demand(root.house === this.identity, "TRUST_RECOVERY_IDENTITY");
      const now = this.now(), current = certificate(this.account.signer), signer = delegateDevice(root, this.session.application, now, new Date(Date.parse(now) + 365 * 86400_000).toISOString(), current.generation + 1);
      const account = { ...this.account, signer, transport: await createTransportIdentity(), transportGeneration: this.account.transportGeneration + 1 };
      const path = join(this.profile, "account.json"), temporary = join(this.profile, `${randomUUID()}.account`);
      await loadAccount(this.profile, password); await exclusiveWrite(temporary, protectSecret(account, password, profilePurpose));
      const { rename } = await import("node:fs/promises"); await rename(temporary, path); this.account = account;
      const state = await this.state(); await this.audit(state, "rotate-device", { generation: signer ? certificate(signer).generation : 0 }); return this.contact;
    });
  }
}
