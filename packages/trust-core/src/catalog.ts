import { constants } from "node:fs";
import { lstat, readdir, realpath, open } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { projectDocument, contentDigest, OWNER_DISCLOSURE, type DocumentProjection } from "./projection.js";
import { houseId, freeze, TrustError } from "./validation.js";

export interface AuthorizedDisk { readonly id: string; readonly path: string; readonly label: string; readonly local: boolean; readonly authorized: boolean; readonly available?: boolean; }
export interface CatalogIssue { readonly path: string; readonly reason: "not-authorized" | "network-disk" | "unavailable" | "permission-denied" | "symlink" | "placeholder-or-sparse" | "too-large" | "invalid-renown" | "invalid-encoding" | "changed-during-read"; }
export interface CatalogDocument { readonly id: string; readonly disk: string; readonly path: string; readonly fileIdentity: string; readonly title: string; readonly projection: DocumentProjection; readonly modifiedAt: string; readonly fileRevision?: string; }
export interface InvalidCatalogDocument { readonly id: string; readonly disk: string; readonly path: string; readonly fileIdentity: string; readonly title: string; readonly source: string; readonly edition: string; readonly diagnostic: string; readonly fileRevision?: string; }
export interface CatalogSnapshot { readonly schema: "trust-local-catalog@1"; readonly house: string; readonly scannedAt: string; readonly documents: readonly CatalogDocument[]; readonly invalidDocuments?: readonly InvalidCatalogDocument[]; readonly issues: readonly CatalogIssue[]; readonly complete?: boolean; }
export interface CatalogStorage { load(): Promise<CatalogSnapshot | null>; save(snapshot: CatalogSnapshot): Promise<void>; }
export interface ScanOptions { readonly signal?: AbortSignal; readonly progress?: (count: number) => void; readonly maximumFileBytes?: number; readonly unavailable?: (path: string) => Promise<boolean>; }
const within = (root: string, path: string) => { const r = relative(root, path); return r === "" || (!isAbsolute(r) && r !== ".." && !r.startsWith(`..${sep}`)); };

/** {<This inventory is local-only. Host authorization enumerates disks; source discovery never grants sharing permission, follows symlinks, crosses unapproved mounts, or rewrites a source. The native host must run the scan outside the UI thread. ^invariant ^local-catalog>} */
export class LocalCatalog {
  #snapshot: CatalogSnapshot | null = null;
  #scanning = false;
  constructor(readonly house: string, private readonly storage: CatalogStorage) { houseId(house); }
  async restore(): Promise<CatalogSnapshot | null> {
    const snapshot = await this.storage.load();
    if (snapshot && (snapshot.schema !== "trust-local-catalog@1" || snapshot.house !== this.house)) throw new TrustError("TRUST_CATALOG_IDENTITY_INVALID");
    this.#snapshot = snapshot ? freeze(snapshot) : null;
    return this.#snapshot;
  }
  get snapshot(): CatalogSnapshot | null { return this.#snapshot; }
  async scan(disks: readonly AuthorizedDisk[], options: ScanOptions = {}): Promise<CatalogSnapshot> {
    if (this.#scanning) throw new TrustError("TRUST_SCAN_IN_PROGRESS");
    this.#scanning = true;
    try {
      const previousDocuments = [...this.#snapshot?.documents ?? [], ...this.#snapshot?.invalidDocuments ?? []];
      const byFile = new Map(previousDocuments.map(doc => [doc.fileIdentity, doc]));
      const byPath = new Map(previousDocuments.map(doc => [doc.path, doc]));
      const documents: CatalogDocument[] = [], issues: CatalogIssue[] = [], seen = new Set<string>();
      const invalidDocuments: InvalidCatalogDocument[] = [];
      const hadCompleteCatalog = this.#snapshot?.complete !== false && this.#snapshot !== null;
      const progress = () => {
        const found = documents.length + invalidDocuments.length; options.progress?.(found);
        if (!hadCompleteCatalog && found % 200 === 0) this.#snapshot = freeze({ schema: "trust-local-catalog@1", house: this.house, scannedAt: new Date().toISOString(), documents: [...documents], invalidDocuments: [...invalidDocuments], issues: [...issues], complete: false });
      };
      const mountPaths = new Set(disks.map(disk => disk.path));
      for (const disk of disks) {
        options.signal?.throwIfAborted();
        if (disk.available === false) { issues.push({ path: disk.path, reason: "unavailable" }); continue; }
        if (!disk.local || !disk.authorized) { issues.push({ path: disk.path, reason: !disk.local ? "network-disk" : "not-authorized" }); continue; }
        let root: string, device: number;
        try { root = await realpath(disk.path); const stat = await lstat(root); if (!stat.isDirectory()) throw new Error(); device = stat.dev; } catch { issues.push({ path: disk.path, reason: "unavailable" }); continue; }
        const queue = [root];
        for (let index = 0; index < queue.length; index++) {
          options.signal?.throwIfAborted();
          const directory = queue[index]!;
          let entries;
          try { if (await realpath(directory) !== directory) throw new Error(); entries = await readdir(directory, { withFileTypes: true }); }
          catch { issues.push({ path: directory, reason: "permission-denied" }); continue; }
          entries.sort((a, b) => a.name.localeCompare(b.name, "en"));
          for (const entry of entries) {
            options.signal?.throwIfAborted();
            const path = join(directory, entry.name);
            if (entry.isSymbolicLink()) { issues.push({ path, reason: "symlink" }); continue; }
            if (entry.isDirectory()) {
              if (mountPaths.has(path) && path !== root) continue;
              try { if ((await lstat(path)).dev === device) queue.push(path); } catch { issues.push({ path, reason: "permission-denied" }); }
              continue;
            }
            if (!entry.isFile() || !entry.name.endsWith(".rn")) continue;
            let handle;
            try {
              const stat = await lstat(path);
              if (!stat.isFile() || stat.isSymbolicLink() || stat.dev !== device || !within(root, await realpath(path)) || await realpath(path) !== path) { issues.push({ path, reason: "changed-during-read" }); continue; }
              if (stat.size > (options.maximumFileBytes ?? 8_000_000)) { issues.push({ path, reason: "too-large" }); continue; }
              if ((stat.size > 0 && stat.blocks === 0) || await options.unavailable?.(path)) { issues.push({ path, reason: "placeholder-or-sparse" }); continue; }
              const fileIdentity = `${disk.id}:${stat.dev}:${stat.ino}`;
              if (seen.has(fileIdentity)) continue; seen.add(fileIdentity);
              const previous = byFile.get(fileIdentity) ?? byPath.get(path), fileRevision = `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
              if (previous?.fileRevision === fileRevision && previous.fileIdentity === fileIdentity) {
                if ("projection" in previous) documents.push({ ...previous, path, title: previous.projection.text.match(/^#\s+(.+)$/m)?.[1] ?? entry.name.slice(0, -3) });
                else { invalidDocuments.push({ ...previous, path, title: entry.name }); issues.push({ path, reason: "invalid-renown" }); }
                progress(); continue;
              }
              handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
              const opened = await handle.stat();
              if (!opened.isFile() || opened.dev !== stat.dev || opened.ino !== stat.ino || opened.size !== stat.size || await realpath(path) !== path) { issues.push({ path, reason: "changed-during-read" }); continue; }
              const buffer = Buffer.alloc(Math.min(opened.size, options.maximumFileBytes ?? 8_000_000) + 1); let length = 0;
              while (length < buffer.length) { const read = await handle.read(buffer, length, buffer.length - length, null); if (!read.bytesRead) break; length += read.bytesRead; }
              const data = buffer.subarray(0, length);
              const after = await handle.stat();
              if (after.mtimeMs !== opened.mtimeMs || after.size !== opened.size || data.byteLength > (options.maximumFileBytes ?? 8_000_000)) { issues.push({ path, reason: "changed-during-read" }); continue; }
              const id = previous?.id ?? randomUUID();
              let projection: DocumentProjection;
              let source: string;
              try { source = new TextDecoder("utf-8", { fatal: true }).decode(data); }
              catch { issues.push({ path, reason: "invalid-encoding" }); continue; }
              try { projection = projectDocument(source, { houseId: this.house, kind: "documents", id }, [OWNER_DISCLOSURE]); }
              catch (error) { issues.push({ path, reason: "invalid-renown" }); invalidDocuments.push({ id, disk: disk.id, path, fileIdentity, title: entry.name, source, edition: contentDigest(source), diagnostic: error instanceof Error ? error.message : "Invalid Renown", fileRevision }); progress(); continue; }
              const title = projection.text.match(/^#\s+(.+)$/m)?.[1] ?? entry.name.slice(0, -3);
              documents.push({ id, disk: disk.id, path, fileIdentity, title, projection, modifiedAt: stat.mtime.toISOString(), fileRevision });
              progress();
            } catch { issues.push({ path, reason: "permission-denied" }); }
            finally { await handle?.close(); }
          }
        }
      }
      const snapshot = freeze({ schema: "trust-local-catalog@1" as const, house: this.house, scannedAt: new Date().toISOString(), documents: documents.sort((a, b) => a.path.localeCompare(b.path, "en")), invalidDocuments, issues });
      await this.storage.save(snapshot); this.#snapshot = snapshot; return snapshot;
    } catch (error) { if (this.#snapshot?.complete === false) await this.storage.save(this.#snapshot); throw error; }
    finally { this.#scanning = false; }
  }
}

export interface LibraryItem { readonly id: string; readonly address: string; readonly title: string; readonly folder: string; readonly tags: readonly string[]; readonly edition: string; readonly diagnostic?: string; }
export interface LibraryCluster { readonly tag: string; readonly count: number; readonly sample: readonly string[]; }
export function libraryView(snapshot: CatalogSnapshot, query = "", tags: readonly string[] = [], offset = 0, limit = 100) {
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 500) throw new TrustError("TRUST_PAGE_INVALID");
  const needle = query.toLocaleLowerCase();
  const selected: LibraryItem[] = [], clusters = new Map<string, { count: number; sample: string[] }>(), folders = new Map<string, number>();
  for (const document of snapshot.documents) {
    const written = [...new Set(document.projection.passages.flatMap(passage => passage.written.map(tag => String(tag.name))))].sort();
    if (!tags.every(tag => tag === "(untagged)" ? written.length === 0 : written.includes(tag)) || (needle && !`${document.title}\n${document.path}\n${document.projection.text}`.toLocaleLowerCase().includes(needle))) continue;
    selected.push({ id: document.id, address: `trust://local/documents/${document.id}?rev=${document.projection.edition}`, title: document.title, folder: document.path.slice(0, document.path.lastIndexOf(sep)), tags: written, edition: document.projection.edition });
    const folder = document.path.slice(0, document.path.lastIndexOf(sep)); folders.set(folder, (folders.get(folder) ?? 0) + 1);
    for (const tag of written.length ? written : ["(untagged)"]) { const cluster = clusters.get(tag) ?? { count: 0, sample: [] }; cluster.count++; if (cluster.sample.length < 12) cluster.sample.push(document.id); clusters.set(tag, cluster); }
  }
  for (const document of snapshot.invalidDocuments ?? []) {
    if (tags.length || (needle && !`${document.title}\n${document.path}\n${document.source}`.toLocaleLowerCase().includes(needle))) continue;
    const folder = document.path.slice(0, document.path.lastIndexOf(sep));
    selected.push({ id: document.id, address: `trust://local/documents/${document.id}?rev=${document.edition}`, title: document.title, folder, tags: [], edition: document.edition, diagnostic: document.diagnostic });
    folders.set(folder, (folders.get(folder) ?? 0) + 1);
  }
  const pageOffset = Math.min(offset, Math.max(0, Math.floor((selected.length - 1) / limit) * limit));
  return { items: selected.slice(pageOffset, pageOffset + limit), total: selected.length, offset: pageOffset, clusters: [...clusters].map(([tag, value]) => ({ tag, ...value })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, "en")), folders: [...folders].map(([path, count]) => ({ path, count })).sort((a, b) => a.path.localeCompare(b.path)), issues: snapshot.issues, scannedAt: snapshot.scannedAt, complete: snapshot.complete !== false };
}

export function folderChildren(folders: readonly { readonly path: string; readonly count: number }[], parent = "/"): readonly { readonly path: string; readonly count: number }[] {
  const prefix = parent.endsWith("/") ? parent : `${parent}/`, children = new Map<string, number>();
  for (const folder of folders) { if (!folder.path.startsWith(prefix)) continue; const name = folder.path.slice(prefix.length).split("/", 1)[0]; if (!name) continue; const path = prefix + name; children.set(path, (children.get(path) ?? 0) + folder.count); }
  return [...children].map(([path, count]) => ({ path, count })).sort((a, b) => a.path.localeCompare(b.path));
}
