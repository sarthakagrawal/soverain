import { createIdentity, exportRecovery, recoverIdentity } from "./identity.js";
import { createEncryptionIdentity, type EncryptionIdentity, type SealedMessage } from "./sealed-message.js";
import { LocalCatalog, libraryView, folderChildren, type AuthorizedDisk, type CatalogSnapshot } from "./catalog.js";
import { EncryptedLocalState } from "./local-state.js";
import { MeshNode, httpMeshExchange, parsePeerCard, type MeshNodeState, type MeshExchange, type AcceptedMeshRead } from "./mesh-node.js";
import { parseMeshAddress, formatMeshAddress, resourceKey, resourceAddress, type ResourceKind } from "./address.js";
import { OWNER_DISCLOSURE, projectDocument, contentDigest, type DocumentProjection } from "./projection.js";
import { parseLens, authorLens, lensIncludes } from "./lens.js";
import { DEFAULT_MESH_SETTINGS, type MeshBrowserReply, type MeshBrowserRequest, type MeshBrowserSettings } from "./browser-api.js";
import { canonicalJson, identifier, uniqueStrings, TrustError } from "./validation.js";
import { entrustmentDigest } from "./grants.js";
import type { MeshWillAdapter, MeshWillEvaluation } from "./will-view.js";
import { parseHue, chromaticView } from "@soverain/chromatic";
import { DisclosedRenownIndex, passageRelevance } from "./disclosed-index.js";
import { randomUUID } from "node:crypto";
import { readingLinks } from "./links.js";
import { AliasDirectory, publicOrigin, publicationAddress, type AliasAuthority, type AliasDirectoryState } from "./names.js";
import { PublicationGateway, preparePublication, type PublicArtifact, type PublicArtifactStore } from "./publication.js";
import { LocalMeshBroker } from "./broker.js";
import { relayClient, type RelayEndpoint, type RelayOutbox } from "./relay.js";
import { reconcileDisks } from "./disks.js";

interface SavedResource { kind: Exclude<ResourceKind, "documents">; id: string; source: string; }
export interface NativeMeshOptions { readonly state: EncryptedLocalState | null; readonly key: Uint8Array; readonly disks: (excluded: readonly string[]) => Promise<readonly AuthorizedDisk[]>; readonly clock?: () => string; readonly transport?: MeshExchange; readonly willAdapter?: MeshWillAdapter; readonly openWillAdapter?: (path: string) => MeshWillAdapter; readonly hueSource: string; readonly publications?: PublicArtifactStore; readonly fetcher?: typeof fetch; readonly unavailableFile?: (path: string) => Promise<boolean>; }

export class NativeMeshService {
  #settings: MeshBrowserSettings = DEFAULT_MESH_SETTINGS;
  #resources: SavedResource[] = [];
  #will: MeshWillEvaluation[] = [];
  #identityBundle!: { recovery: string; encryption: EncryptionIdentity; generation: number };
  #willAdapter: MeshWillAdapter | undefined;
  #willStore: string | null = null;
  #relay: { origin: string; error: string | null } | null = null;
  #relayAbort: AbortController | null = null;
  #relayTask: Promise<void> | null = null;
  #relayTransport: MeshExchange | null = null;
  #gateway: PublicationGateway | null = null;
  #origin: string | null = null;
  #authorities: AliasAuthority[] = [];
  #aliases!: AliasDirectory;
  #previews = new Map<string, { address: string; base: DocumentProjection; projection: DocumentProjection; deniedTags: readonly string[]; expiresAt: string }>();
  #prepared = new Map<string, { artifact: PublicArtifact; expiresAt: string; parentDigest: string | null }>();
  #scan = { running: false, found: 0, error: null as string | null };
  #controller: AbortController | null = null;
  #scanTask: Promise<void> | null = null;
  #rescanTimer: ReturnType<typeof setTimeout> | null = null;
  #revocationTimer: ReturnType<typeof setInterval> | null = null;
  #revocationTask: Promise<void> | null = null;
  #closed = false;
  #catalog!: LocalCatalog;
  #node!: MeshNode;
  #index = new DisclosedRenownIndex("trust://local/library");
  #indexedSnapshot: CatalogSnapshot | null = null;
  #indexVisibility = "";
  #knownDisks: readonly AuthorizedDisk[] = [];
  private constructor(private readonly options: NativeMeshOptions) {}
  static async create(options: NativeMeshOptions): Promise<NativeMeshService> {
    const service = new NativeMeshService(options), state = options.state;
    const saved = await state?.read<{ recovery: string; encryption: EncryptionIdentity; generation?: number }>("identity");
    const password = Buffer.from(options.key).toString("hex");
    const identity = saved ? recoverIdentity(saved.recovery, password) : createIdentity();
    const encryption = saved?.encryption ?? await createEncryptionIdentity();
    service.#identityBundle = { recovery: saved?.recovery ?? exportRecovery(identity, password), encryption, generation: saved?.generation ?? 1 };
    if (!saved) await state?.write("identity", service.#identityBundle);
    service.#origin = await state?.read<string>("public-origin") ?? null;
    service.#authorities = await state?.read<AliasAuthority[]>("alias-authorities") ?? [];
    service.#aliases = new AliasDirectory(service.#authorities, options.clock ?? (() => new Date().toISOString()));
    const aliases = await state?.read<AliasDirectoryState>("aliases"); if (aliases) service.#aliases.restore(aliases);
    if (options.publications) { service.#gateway = new PublicationGateway(options.publications); await service.#gateway.restore(); }
    service.#settings = await state?.read<MeshBrowserSettings>("settings") ?? DEFAULT_MESH_SETTINGS;
    service.#knownDisks = await state?.read<readonly AuthorizedDisk[]>("disks") ?? [];
    service.#will = await state?.read<MeshWillEvaluation[]>("will") ?? [];
    service.#willStore = await state?.read<string>("will-store") ?? null;
    service.#willAdapter = options.willAdapter;
    if (service.#willStore && options.openWillAdapter) { try { service.#willAdapter = options.openWillAdapter(service.#willStore); } catch { service.#willStore = null; } }
    service.#resources = await state?.read<SavedResource[]>("resources") ?? [
      { kind: "lenses", id: "all", source: authorLens({ id: "all", name: "Everything", include: [], exclude: [], order: "relevance", evaluatorHouse: null, hue: "read" }) },
      { kind: "hues", id: "reading", source: options.hueSource },
      { kind: "scopes", id: "local", source: "#!renown/1.1\n{<Your local library may read the authorized Renown files on this computer. Sharing, publishing, and onward delegation require a separate explicit grant. ^scope ^local-read>}\n" },
    ];
    service.#catalog = new LocalCatalog(identity.house, { load: async () => await state?.read<CatalogSnapshot>("catalog") ?? null, save: async snapshot => { await state?.write("catalog", snapshot); } });
    await service.#catalog.restore();
    service.#node = new MeshNode(identity, encryption, { save: async snapshot => { await state?.write("mesh", snapshot); } }, options.clock ?? (() => new Date().toISOString()), record => { state?.appendAudit(record); }, await state?.read<MeshNodeState>("mesh") ?? undefined, service.#identityBundle.generation);
    const relay = await state?.read<RelayEndpoint>("relay"); if (relay) service.#connectRelay(relay);
    service.#startScan();
    service.#revocationTimer = setInterval(() => service.#pumpRevocations(), 30_000); service.#revocationTimer.unref();
    service.#pumpRevocations();
    return service;
  }
  #base(): MeshBrowserReply { return { settings: this.#settings, house: this.#node.identity.house, scan: { ...this.#scan }, willStore: this.#willStore, publicOrigin: this.#origin, relay: this.#relay }; }
  #refreshWill(): MeshWillEvaluation[] {
    return this.#will.flatMap(evaluation => { try { return this.#willAdapter ? [this.#willAdapter.project(evaluation.resource, evaluation.evaluatorHouse, evaluation.tide)] : []; } catch { return []; } });
  }
  #startScan(): void {
    if (this.#scan.running || this.#closed) return;
    if (this.#rescanTimer) clearTimeout(this.#rescanTimer);
    this.#scan = { running: true, found: 0, error: null }; this.#controller = new AbortController();
    this.#scanTask = this.#inventory().then(disks => this.#catalog.scan(disks, { signal: this.#controller!.signal, progress: found => { this.#scan.found = found; }, ...(this.options.unavailableFile ? { unavailable: this.options.unavailableFile } : {}) })).then(() => {}).catch(error => { this.#scan.error = error instanceof Error && error.name === "AbortError" ? "Scan stopped. The saved map may be incomplete." : error instanceof Error ? error.message : String(error); }).finally(() => { this.#scan.running = false; this.#controller = null; if (!this.#closed) { this.#rescanTimer = setTimeout(() => this.#startScan(), 30_000); this.#rescanTimer.unref(); } });
  }
  async handle(request: MeshBrowserRequest): Promise<MeshBrowserReply> {
    if (this.#closed) throw new TrustError("TRUST_BROWSER_CLOSED");
    switch (request.method) {
      case "validate-address": return { ...this.#base(), exported: formatMeshAddress(parseMeshAddress(request.address)) };
      case "library": {
        const location = parseMeshAddress(this.#aliases.resolve(request.address ?? "trust://local/library"));
        if (location.kind !== "library" || (location.authorityKind !== "local" && location.authority !== this.#node.identity.house)) throw new TrustError("TRUST_LOCAL_LIBRARY_REQUIRED");
        const selectedLens = request.lens ?? location.lens;
        const snapshot = this.#catalog.snapshot;
        if (!snapshot) return this.#base();
        const libraryResource = `trust://${this.#node.identity.house}/library`;
        this.#localRelease(libraryResource, "mesh.query", { address: request.address ?? "trust://local/library", query: request.query ?? "", tags: request.tags ?? [], lens: selectedLens });
        let filtered = { ...snapshot, documents: snapshot.documents.filter(document => !this.#settings.excludedDisks.includes(document.disk)), invalidDocuments: snapshot.invalidDocuments?.filter(document => !this.#settings.excludedDisks.includes(document.disk)) ?? [] };
        const visibility = canonicalJson(this.#settings.excludedDisks);
        const dependencies: AcceptedMeshRead[] = [];
        if (this.#indexedSnapshot !== snapshot || this.#indexVisibility !== visibility) { this.#index.replace(filtered.documents.map(document => document.projection)); this.#indexedSnapshot = snapshot; this.#indexVisibility = visibility; }
        let query = request.query ?? "";
        let matches: ReadonlyMap<string, number> | null = null, lensTags: readonly string[] = [], willOrder = false;
        let ordering = "Relevance counts matching passages. Ties retain file order; unmeasured files remain available.";
        if (query.startsWith("^")) { matches = this.#index.matchCounts(query); filtered = { ...filtered, documents: filtered.documents.filter(document => matches!.has(resourceAddress({ ...document.projection.resource, revision: document.projection.edition }))), invalidDocuments: [] }; query = ""; }
        if (request.folder) { const prefix = request.folder.endsWith("/") ? request.folder : `${request.folder}/`; filtered = { ...filtered, documents: filtered.documents.filter(document => document.path.startsWith(prefix)), invalidDocuments: filtered.invalidDocuments?.filter(document => document.path.startsWith(prefix)) ?? [] }; }
        if (selectedLens) {
          const lens = parseLens(await this.#selection("lenses", selectedLens, dependencies));
          lensTags = lens.include;
          filtered = { ...filtered, documents: filtered.documents.filter(document => lensIncludes(document.projection, lens)), invalidDocuments: [] };
          if (lens.order === "will") {
            willOrder = true; ordering = `Will uses exact evaluations through ${lens.evaluatorHouse}. Unmeasured editions follow measured editions; zero is a measured value.`;
            if (!this.#willAdapter || !lens.evaluatorHouse) throw new TrustError("TRUST_WILL_EVALUATOR_UNAVAILABLE");
            const addresses = filtered.documents.map(document => resourceKey(document.projection.resource)), order = this.#willAdapter.order(addresses, lens.evaluatorHouse, this.#refreshWill().filter(view => filtered.documents.some(document => resourceKey(document.projection.resource) === view.resource && document.projection.edition === view.principleDigest))), positions = new Map(order.map((address, index) => [address, index]));
            filtered = { ...filtered, documents: [...filtered.documents].sort((a, b) => positions.get(resourceKey(a.projection.resource))! - positions.get(resourceKey(b.projection.resource))!) };
          }
        }
        if (!willOrder) {
          const scores = new Map(filtered.documents.map(document => [document.id, matches?.get(resourceAddress({ ...document.projection.resource, revision: document.projection.edition })) ?? passageRelevance(document.projection, query, lensTags)]));
          filtered = { ...filtered, documents: [...filtered.documents].sort((a, b) => scores.get(b.id)! - scores.get(a.id)!) };
        }
        if (visibility !== canonicalJson(this.#settings.excludedDisks)) throw new TrustError("TRUST_LIBRARY_CHANGED");
        for (const dependency of dependencies) this.#node.releaseAccepted(dependency, dependency.projection);
        const view = libraryView(filtered, query, request.tags ?? [], request.offset ?? 0);
        const items = view.items.map(item => ({ ...item, address: formatMeshAddress({ ...parseMeshAddress(item.address), lens: selectedLens || null, hue: location.hue, view: location.view }) }));
        return this.#localRelease(libraryResource, "mesh.query", { ...this.#base(), ordering, library: { ...view, items, folders: [...folderChildren(view.folders, request.folder || "/")] }, resources: this.#resources.filter(resource => resource.kind === "lenses").map(resource => this.#summary(resource)) });
      }
      case "scan": this.#startScan(); return this.#base();
      case "cancel-scan": this.#controller?.abort(); return this.#base();
      case "settings": {
        if (request.settings) {
          const next = { ...this.#settings, ...request.settings };
          for (const address of [next.home, next.newTab]) { if (address.startsWith("trust:")) parseMeshAddress(address); else { const url = new URL(address); if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) throw new TrustError("TRUST_HOME_INVALID"); } }
          if (!["map", "files"].includes(next.view) || !["light", "dark"].includes(next.theme)) throw new TrustError("TRUST_SETTINGS_INVALID");
          uniqueStrings(next.excludedDisks);
          await this.options.state?.write("settings", next); const disksChanged = canonicalJson(next.excludedDisks) !== canonicalJson(this.#settings.excludedDisks); this.#settings = next; if (disksChanged) { this.#controller?.abort(); await this.#scanTask; this.#startScan(); }
        }
        return { ...this.#base(), disks: await this.#inventory() };
      }
      case "resolve": {
        const address = parseMeshAddress(this.#aliases.resolve(request.address));
        const local = address.authorityKind === "local" || address.authority === this.#node.identity.house;
        if (address.kind === "library") {
          if (local) return this.handle({ ...request, method: "library" });
          return { ...this.#base(), remoteHouse: address.authority, resources: this.#node.knownResources(address.authority).map(resource => ({ id: resource.id, title: resource.id, kind: resource.kind, address: resource.resource })) };
        }
        const document = local ? this.#catalog.snapshot?.documents.find(document => document.id === address.id && address.kind === "documents") : null;
        const invalid = local && address.kind === "documents" ? this.#catalog.snapshot?.invalidDocuments?.find(document => document.id === address.id) : null;
        if ((document && this.#settings.excludedDisks.includes(document.disk)) || (invalid && this.#settings.excludedDisks.includes(invalid.disk))) throw new TrustError("TRUST_DISK_EXCLUDED");
        const canonicalResource = resourceKey({ houseId: local ? this.#node.identity.house : address.authority, kind: address.kind, id: address.id! });
        if (local) this.#localRelease(canonicalResource, "mesh.read", { address: request.address });
        if (invalid) {
          if ((address.revision && address.revision !== invalid.edition) || address.passage || address.lens) throw new TrustError("TRUST_INVALID_DOCUMENT_SELECTION");
          return this.#localRelease(canonicalResource, "mesh.read", { ...this.#base(), diagnostics: [invalid.diagnostic], resource: { address: request.address, kind: "documents", title: invalid.title, source: invalid.source, projection: null, lens: null, will: [], scope: "Local source · excluded from semantic queries and sharing", presentation: chromaticView([], parseHue(this.options.hueSource)), links: [] } });
        }
        const saved = local && address.kind === "scopes" && address.id?.startsWith("grant-") ? { kind: "scopes" as const, id: address.id, source: this.#node.scopeSource(address.id.slice(6)) } : local ? this.#resources.find(resource => resource.kind === address.kind && resource.id === address.id) : null;
        const accepted = local ? null : await this.#node.readAcceptedBinding(canonicalResource, this.#exchange(), address.revision ?? undefined);
        const projection = document?.projection ?? (saved ? projectDocument(saved.source, { houseId: this.#node.identity.house, kind: saved.kind, id: saved.id }, [OWNER_DISCLOSURE]) : accepted?.projection);
        if (!projection) throw new TrustError("TRUST_RESOURCE_UNAVAILABLE");
        if (address.revision && address.revision !== projection.edition) throw new TrustError("TRUST_EDITION_UNAVAILABLE");
        if (address.passage && !projection.passages.some(passage => passage.id === address.passage)) throw new TrustError("TRUST_PASSAGE_UNAVAILABLE");
        const dependencies: AcceptedMeshRead[] = accepted ? [accepted] : [];
        let lens = null;
        if (address.lens) lens = parseLens(await this.#selection("lenses", address.lens, dependencies));
        const selected = address.hue ?? lens?.hue ?? "read";
        const definition = parseHue(["read", "thesis", "connections", "evidence"].includes(selected) ? this.options.hueSource : await this.#selection("hues", selected, dependencies));
        const hue = address.view ?? (definition.hues.some(hue => hue.id === selected) ? selected : "read");
        if (document && this.#settings.excludedDisks.includes(document.disk)) throw new TrustError("TRUST_DISK_EXCLUDED");
        for (const dependency of dependencies) this.#node.releaseAccepted(dependency, dependency.projection);
        /** {<A cached inventory can retain excluded disks during refresh. Resolve authored local links only against currently visible documents, so hidden file identities and editions cannot escape through an allowed reader. ^invariant ^authorized-link-resolution ^disk-exclusion>} */
        const catalog = this.#catalog.snapshot, visibleCatalog = catalog ? { ...catalog, documents: catalog.documents.filter(item => !this.#settings.excludedDisks.includes(item.disk)) } : null;
        const reply: MeshBrowserReply = { ...this.#base(), resource: { address: request.address, kind: address.kind, title: document?.title ?? saved?.id ?? address.id!, source: projection.source, projection, lens, will: this.#refreshWill().filter(evaluation => evaluation.resource === resourceKey(projection.resource) && evaluation.principleDigest === projection.edition), scope: local ? "Local read · sharing requires an explicit grant" : "Entrusted read · bounded by the current grant", presentation: chromaticView(projection.passages, definition, hue), links: readingLinks(projection.source, document?.path ?? null, visibleCatalog, local) } };
        for (const dependency of dependencies) this.#node.releaseAccepted(dependency, reply);
        return local ? this.#localRelease(canonicalResource, "mesh.read", reply) : reply;
      }
      case "resources": return { ...this.#base(), resources: [...this.#resources.filter(resource => resource.kind === request.kind).map(resource => this.#summary(resource)), ...(request.kind === "scopes" ? this.#node.grants().map(grant => ({ id: `grant-${entrustmentDigest(grant)}`, kind: "scopes" as const, title: "Entrustment scope", address: `trust://local/scopes/grant-${entrustmentDigest(grant)}` })) : [])], ...(request.kind === "will" ? { willEvaluations: this.#refreshWill() } : {}) };
      case "save-lens": return this.handle({ method: "save-resource", kind: "lenses", id: request.definition.id, source: authorLens(request.definition) });
      case "save-resource": {
        const id = identifier(request.id);
        if (request.kind === "lenses") { const lens = parseLens(request.source); if (lens.id !== id) throw new TrustError("TRUST_LENS_ID_MISMATCH"); }
        else if (request.kind === "hues") parseHue(request.source);
        else projectDocument(request.source, { houseId: this.#node.identity.house, kind: request.kind, id }, [OWNER_DISCLOSURE]);
        const resources = this.#resources.filter(resource => !(resource.id === id && resource.kind === request.kind));
        resources.push({ kind: request.kind, id, source: request.source }); await this.options.state?.write("resources", resources); this.#resources = resources;
        return this.handle({ method: "resources", kind: request.kind });
      }
      case "mesh": {
        const state = this.#node.snapshot();
        return { ...this.#base(), peers: this.#node.peers(), grants: this.#node.grants().map(grant => { const terms = JSON.parse(Buffer.from(grant.envelope.payload, "base64").toString()).body, digest = entrustmentDigest(grant); return { digest, issuer: terms.issuer, recipient: terms.recipient, mode: terms.mode, expiresAt: terms.expiresAt, resource: resourceKey(terms.resource), revoked: state.revoked.includes(digest), pendingRevocations: state.pendingRevocations.filter(item => item.digest === digest).length }; }) };
      }
      case "accept-peer": await this.#node.acceptPeer(parsePeerCard(JSON.parse(request.invitation))); this.#pumpRevocations(); return this.handle({ method: "mesh" });
      case "invitation": return { ...this.#base(), exported: canonicalJson(this.#node.card(request.endpoint)) };
      case "accept-grant": { const input = JSON.parse(request.grant); await this.#node.acceptGrant(input.grant ?? input, input.parents ?? []); return this.handle({ method: "mesh" }); }
      case "entrust": {
        const preview = this.#previews.get(request.preview);
        if (!preview || preview.address !== request.address || preview.expiresAt <= this.#now() || canonicalJson(preview.deniedTags) !== canonicalJson(request.deniedTags)) throw new TrustError("TRUST_DISCLOSURE_PREVIEW_REQUIRED");
        const resource = preview.base;
        const parent = resource.resource.houseId === this.#node.identity.house ? null : this.#node.acceptedGrant(resourceKey(resource.resource), resource.edition);
        if (resource.resource.houseId !== this.#node.identity.house && !parent) throw new TrustError("TRUST_GRANT_UNKNOWN");
        const grant = await this.#node.entrust({ recipient: request.recipient, mode: request.mode, resource: resource.resource, source: resource.source, disclosure: { ...OWNER_DISCLOSURE, deniedTags: request.deniedTags }, now: this.options.clock?.() ?? new Date().toISOString(), expiresAt: request.expiresAt, operations: ["mesh.read", "mesh.query", ...(request.remainingDepth ? ["mesh.entrust" as const] : []), ...(request.allowPublication ? ["mesh.publish" as const] : [])], remainingDepth: request.remainingDepth, ...(parent ? { parent } : {}) }, this.#exchange());
        this.#previews.delete(request.preview); return { ...this.#base(), exported: canonicalJson(this.#node.exportGrant(entrustmentDigest(grant))) };
      }
      case "revoke": await this.#node.revoke(request.digest, this.#exchange()); return this.handle({ method: "mesh" });
      case "recovery": return { ...this.#base(), exported: exportRecovery(this.#node.identity, request.password) };
      case "preview-disclosure": {
        const resolved = await this.handle({ method: "resolve", address: request.address }), resource = resolved.resource?.projection;
        if (!resource) throw new TrustError("TRUST_RESOURCE_UNAVAILABLE");
        const projection = projectDocument(resource.source, resource.resource, [{ ...OWNER_DISCLOSURE, deniedTags: request.deniedTags }]);
        this.#expirePreviews();
        if (this.#previews.size >= 32) throw new TrustError("TRUST_PREVIEW_LIMIT");
        const id = randomUUID(), expiresAt = new Date(Date.parse(this.#now()) + 600_000).toISOString();
        this.#previews.set(id, { address: request.address, base: resource, projection, deniedTags: [...request.deniedTags], expiresAt });
        return { ...this.#base(), preview: { id, source: projection.source, edition: projection.edition, expiresAt } };
      }
      case "publications": {
        if (request.origin !== undefined) { const origin = publicOrigin(request.origin); await this.options.state?.write("public-origin", origin); this.#origin = origin; }
        return { ...this.#base(), publications: (this.#gateway?.list() ?? []).map(artifact => ({ id: artifact.id, title: artifact.title, edition: artifact.projection.edition, address: this.#origin ? publicationAddress(this.#origin, artifact.id) : null })) };
      }
      case "prepare-publication": {
        const preview = this.#previews.get(request.preview); if (!preview || preview.expiresAt <= this.#now()) throw new TrustError("TRUST_DISCLOSURE_PREVIEW_REQUIRED");
        if (!this.#gateway) throw new TrustError("TRUST_PUBLIC_STORE_REQUIRED");
        const lenses = request.lenses.map(id => { const resource = this.#resources.find(item => item.kind === "lenses" && item.id === id); if (!resource) throw new TrustError("TRUST_LENS_UNKNOWN"); return projectDocument(resource.source, { houseId: this.#node.identity.house, kind: "lenses", id }, [{ ...OWNER_DISCLOSURE, deniedTags: preview.deniedTags }]).source; });
        const will = request.includeWill ? this.#refreshWill().filter(view => view.resource === resourceKey(preview.projection.resource) && view.principleDigest === preview.projection.edition) : [];
        const artifact = preparePublication(request.title, preview.projection, lenses, this.#now(), { hues: [this.options.hueSource], will });
        this.#expirePreviews(); if (this.#prepared.size >= 32) throw new TrustError("TRUST_PREVIEW_LIMIT");
        const parentDigest = artifact.projection.resource.houseId === this.#node.identity.house ? null : this.#node.acceptedGrant(resourceKey(preview.base.resource), preview.base.edition)?.digest;
        if (parentDigest === undefined) throw new TrustError("TRUST_GRANT_UNKNOWN");
        this.#prepared.set(artifact.id, { artifact, expiresAt: preview.expiresAt, parentDigest });
        return { ...this.#base(), publication: artifact };
      }
      case "publish": {
        const prepared = this.#prepared.get(request.id); if (!prepared || prepared.expiresAt <= this.#now() || !this.#gateway) throw new TrustError("TRUST_PUBLICATION_PREVIEW_REQUIRED");
        const artifact = prepared.artifact;
        await this.#gateway.release(artifact, this.#node.publicationBroker(resourceKey(artifact.projection.resource), artifact, prepared.parentDigest ?? undefined));
        this.#prepared.delete(request.id); return this.handle({ method: "publications" });
      }
      case "withdraw": {
        const artifact = this.#gateway?.list().find(artifact => artifact.id === request.id); if (!artifact || !this.#gateway) throw new TrustError("TRUST_PUBLICATION_UNKNOWN");
        const payload = { withdraw: request.id }, resource = resourceKey(artifact.projection.resource), house = this.#node.identity.house;
        const broker = new LocalMeshBroker(house, { principal: house, permissions: [{ resource, revision: contentDigest(canonicalJson(payload)), operations: ["mesh.revoke"], expiresAt: new Date(Date.parse(this.#now()) + 60_000).toISOString(), grant: null }] }, () => ({ now: this.#now(), publicKey: () => null, revoked: () => false, parent: () => null }), record => this.options.state?.appendAudit(record));
        await this.#gateway.withdraw(request.id, broker); return this.handle({ method: "publications" });
      }
      case "aliases": return { ...this.#base(), aliases: this.#aliases.list(), aliasAuthorities: this.#authorities };
      case "pin-alias-authority": {
        if (this.#authorities.some(authority => authority.namespace === request.authority.namespace)) throw new TrustError("TRUST_ALIAS_AUTHORITY_ALREADY_PINNED");
        const authorities = [...this.#authorities, request.authority], directory = new AliasDirectory(authorities, () => this.#now()); directory.restore(this.#aliases.snapshot());
        await this.options.state?.write("alias-authorities", authorities); this.#authorities = authorities; this.#aliases = directory; return this.handle({ method: "aliases" });
      }
      case "accept-alias":
      case "revoke-alias": {
        const directory = new AliasDirectory(this.#authorities, () => this.#now()); directory.restore(this.#aliases.snapshot());
        if (request.method === "accept-alias") directory.accept(JSON.parse(request.envelope)); else directory.revoke(request.alias);
        await this.options.state?.write("aliases", directory.snapshot()); this.#aliases = directory; return this.handle({ method: "aliases" });
      }
      case "rotate-transport-key": {
        this.#node.card(request.endpoint);
        const encryption = await createEncryptionIdentity(), generation = this.#identityBundle.generation + 1, bundle = { ...this.#identityBundle, encryption, generation };
        await this.#node.replaceEncryption(encryption, generation, async () => { await this.options.state?.write("identity", bundle); this.#identityBundle = bundle; });
        return { ...this.#base(), exported: canonicalJson(this.#node.card(request.endpoint)) };
      }
      case "connect-relay": {
        const endpoint = { origin: publicOrigin(request.origin), signingKey: request.signingKey };
        relayClient(this.#node.identity, endpoint);
        this.#relayAbort?.abort(); await this.#relayTask; await this.options.state?.write("relay", endpoint); this.#connectRelay(endpoint); return this.handle({ method: "mesh" });
      }
      case "disconnect-relay": this.#relayAbort?.abort(); await this.#relayTask; this.#relay = null; this.#relayTransport = null; await this.options.state?.write("relay", null); return this.handle({ method: "mesh" });
      case "connect-will-store": {
        if (!this.options.openWillAdapter) throw new TrustError("TRUST_WILL_STORE_UNAVAILABLE");
        const adapter = this.options.openWillAdapter(request.path);
        try { await this.options.state?.write("will-store", request.path); } catch (error) { adapter.close?.(); throw error; }
        this.#willAdapter?.close?.(); this.#willAdapter = adapter; this.#willStore = request.path;
        return this.handle({ method: "resources", kind: "will" });
      }
      case "import-will": {
        if (!this.#willAdapter) throw new TrustError("TRUST_WILL_STORE_UNAVAILABLE");
        const resolved = await this.handle({ method: "resolve", address: request.address }), projection = resolved.resource?.projection;
        if (!projection) throw new TrustError("TRUST_RESOURCE_UNAVAILABLE");
        const view = this.#willAdapter.project(resourceKey(projection.resource), request.evaluatorHouse, request.tide);
        if (view.principleDigest !== projection.edition) throw new TrustError("TRUST_WILL_EDITION_MISMATCH");
        const evaluations = [...this.#will.filter(item => !(item.resource === view.resource && item.evaluatorHouse === view.evaluatorHouse)), view];
        await this.options.state?.write("will", evaluations); this.#will = evaluations;
        const id = identifier(`tide-${projection.edition.slice(0, 20)}-${view.tide.replace(/[^A-Za-z0-9._~-]/g, "-").slice(-50)}`);
        const resource: SavedResource = { kind: "will", id, source: `#!renown/1.1\n{<\n\x60\x60\x60json\n${canonicalJson(view)}\n\x60\x60\x60\n^will>}\n` };
        this.#resources = [...this.#resources.filter(item => !(item.kind === "will" && item.id === id)), resource]; await this.options.state?.write("resources", this.#resources);
        return this.handle({ method: "resources", kind: "will" });
      }
    }
    throw new TrustError("TRUST_BROWSER_REQUEST_INVALID");
  }
  async receive(message: SealedMessage): Promise<SealedMessage> { const reply = await this.#node.receive(message); this.#pumpRevocations(); return reply; }
  async #selection(kind: "lenses" | "hues", selection: string, dependencies?: AcceptedMeshRead[]): Promise<string> {
    if (selection.startsWith("trust://")) {
      const address = parseMeshAddress(this.#aliases.resolve(selection));
      if (address.kind !== kind || address.lens || address.hue || address.view || address.passage) throw new TrustError("TRUST_SELECTION_INVALID");
      if (address.authorityKind !== "local" && address.authority !== this.#node.identity.house) {
        const accepted = await this.#node.readAcceptedBinding(resourceKey({ houseId: address.authority, kind, id: address.id! }), this.#exchange(), address.revision ?? undefined);
        dependencies?.push(accepted); return this.#node.releaseAccepted(accepted, accepted.projection.source);
      }
      const result = await this.handle({ method: "resolve", address: selection }); if (!result.resource || result.resource.kind !== kind) throw new TrustError("TRUST_SELECTION_UNAVAILABLE"); return result.resource.source;
    }
    const selected = this.#resources.find(resource => resource.kind === kind && resource.id === selection); if (!selected) throw new TrustError("TRUST_SELECTION_UNAVAILABLE"); return selected.source;
  }
  #connectRelay(endpoint: RelayEndpoint): void {
    const client = relayClient(this.#node.identity, endpoint, this.options.fetcher ?? fetch, () => this.#now());
    this.#relay = { origin: endpoint.origin, error: null }; this.#relayTransport = client.transport; this.#relayAbort = new AbortController();
    let memory: Awaited<ReturnType<RelayOutbox["load"]>> = [];
    const outbox: RelayOutbox = { load: async () => await this.options.state?.read<Awaited<ReturnType<RelayOutbox["load"]>>>("relay-outbox") ?? memory, save: async entries => { await this.options.state?.write("relay-outbox", entries); memory = entries; } };
    this.#relayTask = client.serve(this.#node, outbox, this.#relayAbort.signal, error => { if (this.#relay) this.#relay.error = error; }).catch(error => { if (this.#relay) this.#relay.error = String(error); });
    this.#pumpRevocations();
  }
  /** {<Retry persisted revocations after startup, peer/relay reconnection and received traffic, and every thirty seconds. Delivery runs outside receive's reply path so an entrustment awaiting its parent cannot deadlock on a callback. Failed or unacknowledged delivery remains queued. ^contract ^durable-revocation ^revocation-retry>} */
  #pumpRevocations(): void {
    if (this.#closed || this.#revocationTask || !this.#node.snapshot().pendingRevocations.length) return;
    this.#revocationTask = this.#node.flushRevocations(this.#exchange()).catch(() => {}).finally(() => { this.#revocationTask = null; });
  }
  #exchange(): MeshExchange {
    if (this.options.transport) return this.options.transport;
    const direct = httpMeshExchange(this.options.fetcher ?? fetch);
    return { exchange: (peer, message, signal) => this.#relay && this.#relayTransport && new URL(peer.endpoint).origin === this.#relay.origin ? this.#relayTransport.exchange(peer, message, signal) : direct.exchange(peer, message, signal) };
  }
  #now(): string { return this.options.clock?.() ?? new Date().toISOString(); }
  async #inventory(): Promise<readonly AuthorizedDisk[]> {
    const disks = reconcileDisks(await this.options.disks(this.#settings.excludedDisks), this.#knownDisks);
    if (canonicalJson(disks) !== canonicalJson(this.#knownDisks)) { await this.options.state?.write("disks", disks); this.#knownDisks = disks; }
    return disks;
  }
  /** {<Only this privileged host derives local read/query permissions from its authorized disk inventory and owned resource store. Native preflight and returned representations pass the canonical Harkness gate; rags and renderer messages cannot supply a broker or expand disk policy. Private sessions keep no persistent audit file. Filesystem enforcement remains advisory at the OS boundary. ^contract ^local-read-authority>} */
  #localRelease<T>(resource: string, operation: "mesh.read" | "mesh.query", payload: T): T {
    const house = this.#node.identity.house;
    const broker = new LocalMeshBroker(house, { principal: house, permissions: [{ resource, revision: contentDigest(canonicalJson(payload)), operations: [operation], expiresAt: new Date(Date.parse(this.#now()) + 60_000).toISOString(), grant: null }] }, () => ({ now: this.#now(), publicKey: () => null, revoked: () => false, parent: () => null }), record => this.options.state?.appendAudit(record));
    return JSON.parse(new TextDecoder().decode(broker.authorizeAndRelease(resource, operation, payload))) as T;
  }
  #expirePreviews(): void { const now = this.#now(); for (const [id, preview] of this.#previews) if (preview.expiresAt <= now) this.#previews.delete(id); for (const [id, preview] of this.#prepared) if (preview.expiresAt <= now) this.#prepared.delete(id); }
  async close(): Promise<void> { this.#closed = true; if (this.#rescanTimer) clearTimeout(this.#rescanTimer); if (this.#revocationTimer) clearInterval(this.#revocationTimer); this.#controller?.abort(); this.#relayAbort?.abort(); await Promise.allSettled([this.#relayTask, this.#scanTask, this.#revocationTask]); this.#index.close(); this.#willAdapter?.close?.(); this.#gateway?.close(); }
  #summary(resource: SavedResource) { return { id: resource.id, kind: resource.kind, title: resource.id, address: `trust://local/${resource.kind}/${resource.id}` }; }
}
