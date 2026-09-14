import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync, lstatSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Library } from "@soverain/writ-core";
import { writ, rn, ri, ownedPath } from "./stack";
import { canonical, checkRecord, fail, hash, type AnyRecord, type Kind, type RecordOf } from "./model";

export interface WriteSet { records: AnyRecord[]; blobs?: Map<string, Uint8Array>; }
function prose(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\{/g, "\\{").replace(/\}/g, "\\}").replace(/\^/g, "\\^");
}
export function recordRenown(r: AnyRecord): string {
  let reading = r.kind + " " + r.id;
  if (r.kind === "investigation") reading = r.payload.title + "\n" + r.payload.description;
  if (r.kind === "claim") reading = r.payload.statement;
  if (r.kind === "version") reading = r.payload.metadata.title + "\nCaptured " + r.payload.capturedAt +
    "\nSource digest " + r.payload.rawHash + "\nPrevious version " + (r.payload.parentId || "none");
  if (r.kind === "evidence") reading = r.payload.quotation + "\n" + r.payload.relation + ": " + r.payload.rationale +
    "\nVersion " + r.payload.versionId + "; UTF-8 bytes " + r.payload.start + ".." + r.payload.end;
  return "#!renown/1.1\n# Winnow " + r.kind + "\n\n{<" + prose(reading) + "\n^" +
    r.kind + " ^provenance>}\n\n{<Record " + r.id + "\nDigest " + r.digest + "\n^evidence>}\n";
}
export class Store {
  readonly root: string;
  readonly library: Library;
  private broken = false;
  constructor(dataRoot: string, public readonly allowDirty = false) {
    mkdirSync(dataRoot, { recursive: true, mode: 0o700 });
    this.root = realpathSync(dataRoot);
    const libraryRoot = join(this.root, "library");
    mkdirSync(libraryRoot, { recursive: true, mode: 0o700 });
    if (lstatSync(libraryRoot).isSymbolicLink()) fail("PATH", "The owned library may not be a symlink.");
    const marker = join(libraryRoot, ".winnow-library");
    if (!existsSync(marker)) {
      if (readdirSync(libraryRoot).length) fail("LIBRARY", "Use an empty directory for the Winnow library.");
      const made = writ.systemGitRunner.run({ cwd: libraryRoot, args: ["init", "-b", "main"] });
      if (made.exitCode !== 0) fail("LIBRARY", "Could not initialize the owned library.");
      writeFileSync(marker, "winnow-owned-library/1\n", { flag: "wx", mode: 0o600 });
      const opened = writ.openLibrary(libraryRoot, writ.systemGitRunner);
      if (!opened.ok) fail("LIBRARY", "Could not open the owned Writ library.");
      const first = writ.commitPaths(opened.library, [".winnow-library"], {
        verb: "track", subject: "Initialize Winnow library", meta: { product: "winnow" }
      });
      if (!first.ok) fail("LIBRARY", "Could not record the initial Writ version.");
    }
    const identity = writ.systemGitRunner.run({ cwd: libraryRoot, args: ["rev-parse", "--show-toplevel"] });
    if (identity.exitCode !== 0 || realpathSync(identity.stdout.trim()) !== realpathSync(libraryRoot))
      fail("LIBRARY", "This is not a dedicated Winnow library.");
    const opened = writ.openLibrary(libraryRoot, writ.systemGitRunner);
    if (!opened.ok) fail("LIBRARY", "The Writ library is unavailable.");
    this.library = opened.library;
    for (const name of ["records", "blobs", "corpus"]) mkdirSync(join(libraryRoot, name), { recursive: true, mode: 0o700 });
    if (!allowDirty && !this.clean()) fail("UNCOMMITTED", "The library has uncommitted changes. Run verify before continuing.", 409);
  }
  clean(): boolean {
    const s = writ.systemGitRunner.run({ cwd: this.library.root, args: ["status", "--porcelain", "--untracked-files=all"] });
    return s.exitCode === 0 && !s.stdout.trim();
  }
  all(): AnyRecord[] {
    return readdirSync(join(this.library.root, "records")).filter(f => f.endsWith(".json")).sort()
      .map(f => checkRecord(JSON.parse(readFileSync(ownedPath(this.library.root, "records/" + f), "utf8"))));
  }
  list<K extends Kind>(kind: K): RecordOf<K>[] { return this.all().filter(r => r.kind === kind) as RecordOf<K>[]; }
  get<K extends Kind>(kind: K, id: string): RecordOf<K> {
    const found = this.list(kind).find(r => r.id === id);
    if (!found) return fail("NOT_FOUND", kind + " was not found.", 404);
    return found;
  }
  blob(digest: string): Uint8Array {
    if (!/^[a-f0-9]{64}$/.test(digest)) return fail("INTEGRITY", "Invalid blob identity.");
    const data = readFileSync(ownedPath(this.library.root, "blobs/" + digest));
    if (hash(data) !== digest) return fail("INTEGRITY", "Captured bytes have changed.");
    return data;
  }
  content(versionId: string): string {
    return new TextDecoder("utf-8", { fatal: true }).decode(this.blob(this.get("version", versionId).payload.textHash));
  }
  latest(sourceId: string): RecordOf<"version"> | undefined {
    return this.list("version").filter(v => v.payload.sourceId === sourceId).sort((a,b) => b.payload.number - a.payload.number)[0];
  }
  // {<Only a clean, dedicated library receives writes; failed commits remain explicitly pending. ^invariant>}
  write(build: () => WriteSet, subject: string): { commit: string; records: AnyRecord[] } {
    if (this.broken || !this.clean()) return fail("UNCOMMITTED", "The library has pending changes; verify it before writing.", 409);
    const lock = join(this.root, ".writer-lock");
    try { mkdirSync(lock, { mode: 0o700 }); } catch { return fail("BUSY", "Another workspace operation is in progress.", 409); }
    try {
      if (!this.clean()) return fail("UNCOMMITTED", "The library changed before this operation.", 409);
      const set = build();
      const paths: string[] = [];
      const pending: Array<[string, Uint8Array | string]> = [];
      for (const [digest, bytes] of set.blobs || []) {
        if (hash(bytes) !== digest) fail("INTEGRITY", "Source digest mismatch.");
        const path = "blobs/" + digest;
        if (existsSync(ownedPath(this.library.root, path))) this.blob(digest);
        else pending.push([path, bytes]);
      }
      for (const record of set.records) {
        checkRecord(record);
        const file = "records/" + record.id;
        if (existsSync(ownedPath(this.library.root, file + ".json"))) {
          const old = checkRecord(JSON.parse(readFileSync(ownedPath(this.library.root, file + ".json"), "utf8")));
          if (old.digest !== record.digest) fail("CONFLICT", "An immutable record identity already exists.", 409);
          continue;
        }
        const source = recordRenown(record);
        const parsed = rn.parseDocument(source, { documentId: file as import("@soverain/renown-core").DocumentId, profile: rn.markdownProfile });
        if (!parsed.ok) fail("RENOWN", "Could not encode the record as Renown.");
        pending.push([file + ".json", canonical(record) + "\n"], [file + ".rn", source]);
        if (record.kind === "version" && record.payload.format === "rn") {
          const bytes = set.blobs?.get(record.payload.rawHash) || this.blob(record.payload.rawHash);
          pending.push(["corpus/" + record.id + ".rn", bytes]);
        }
      }
      if (!pending.length) {
        const head = writ.systemGitRunner.run({ cwd: this.library.root, args: ["rev-parse", "HEAD"] });
        return { commit: head.stdout.trim(), records: set.records };
      }
      for (const [path, bytes] of pending) {
        writeFileSync(ownedPath(this.library.root, path), bytes, { flag: "wx", mode: 0o600 }); paths.push(path);
      }
      const committed = writ.commitPaths(this.library, paths, { verb: "desk-commit", subject: subject.slice(0,72), meta: { product: "winnow", records: String(set.records.length) } });
      if (!committed.ok) { this.broken = true; return fail("UNCOMMITTED", "The operation is pending because its Writ commit failed.", 500); }
      return { commit: committed.commitId, records: set.records };
    } finally { rmSync(lock, { recursive: true }); }
  }
  query(selectorText: string, mode: "written" | "scope" = "written") {
    const selector = ri.parseSelector(selectorText);
    if (!selector.ok) return fail("QUERY", "Enter a valid Renown selector, such as ^evidence.");
    const handle = ri.openIndex({ db: join(this.root, "renown-index.sqlite"), env: {} });
    try {
      const indexed = ri.indexCorpus(handle, this.library.root, {});
      if (!indexed.ok) return fail("QUERY", "The captured Renown corpus could not be indexed.");
      const result = mode === "scope" ? ri.queryScope(handle, this.library.root, selector.selector) :
        ri.queryWritten(handle, this.library.root, selector.selector);
      return { indexed, result };
    } finally { handle.db.close(); }
  }
  history() {
    const r = writ.systemGitRunner.run({ cwd: this.library.root, args: ["log", "-30", "--format=%H%x09%aI%x09%s"] });
    return r.stdout.trim().split("\n").filter(Boolean).map(line => {
      const [commit, date, subject] = line.split("\t"); return { commit, date, subject };
    });
  }
}
