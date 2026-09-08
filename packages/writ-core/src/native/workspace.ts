import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, unlinkSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { openStore, type WritStore, type Edit } from "./anchor.js";
import { durableReplace, syncDirectory } from "./durable.js";
import { decodeCommit, decodeTree, encodeCommit, encodeTree, hashObject, type TreeEntry } from "./objects.js";
import { applyDelta, invert } from "./delta.js";
import { decodeMicroCommit } from "./microcommit.js";
import { encodeMessageWriting } from "./identity.js";
import { CheckpointKind } from "./checkpoint.js";

export interface FileVersion { readonly bytes: string; readonly mode: number }
export interface WorkspaceEdit {
  readonly path: string;
  readonly expected: string | null;
  readonly content: Uint8Array | null;
  readonly mode?: 0o100644 | 0o100755;
}
export interface VersionReceipt { readonly request: string; readonly version: string; readonly paths: readonly string[] }
export interface WorkspaceOptions {
  readonly root: string;
  readonly stateDirectory: string;
  readonly branch: string;
  readonly run: string;
  readonly process: string;
  readonly instant: () => number;
  readonly authorize?: (path?: string, operation?: "fs.create" | "fs.write" | "fs.delete") => void;
  readonly fault?: (point: "intent" | "version" | "file-prepared" | "file" | "checkpoint-intent" | "checkpoint-ref" | "checkpoint-branch") => void;
}
interface Intent {
  request: string; digest: string; instant: number; predecessor: string | null;
  changes: { path: string; before: FileVersion | null; after: FileVersion | null; temporary?: string }[];
  version?: string;
}
interface State {
  schema: "writ-workspace/1"; run: string; process: string; root: string; branch: string; base: string; chain: string;
  baseline: Record<string, FileVersion>;
  preserved: Record<string, FileVersion>;
  transactions: Record<string, { digest: string; receipt: VersionReceipt }>;
  intent?: Intent;
  checkpoint?: { request: string; commit: string; anchor: string; complete: boolean };
}
const encoder = new TextEncoder();
const excluded = new Set([".git", "node_modules", ".cache", ".writ-index", ".soverain-dev", ".worktrees", "dist", "target"]);
const digest = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const equal = (a: FileVersion | null, b: FileVersion | null) => a === null || b === null ? a === b : a.mode === b.mode && a.bytes === b.bytes;
const sameFiles = (a: Record<string, FileVersion>, b: Record<string, FileVersion>) => [...new Set([...Object.keys(a), ...Object.keys(b)])].every(path => equal(a[path] ?? null, b[path] ?? null));
const unpack = (file: FileVersion | null) => file ? Buffer.from(file.bytes, "base64") : Buffer.alloc(0);

/** {<Git, dependencies and build scratch are never source witnesses or mutation targets. Symlinks are refused, including intermediate components. ^invariant ^witness>} */
export function workspacePath(root: string, path: string): string {
  if (path.split("/").some(p => excluded.has(p))) throw new Error("writ: excluded persistent path");
  return confinedPath(root, path);
}
function confinedPath(root: string, path: string): string {
  if (!path || isAbsolute(path) || path.includes("\\") || path.split("/").some(p => !p || p === "." || p === "..") || /[\x00-\x1f\x7f]/.test(path))
    throw new Error("writ: invalid persistent path");
  const absolute = resolve(root, path);
  if (!absolute.startsWith(`${root}${sep}`)) throw new Error("writ: path escaped workspace");
  let cursor = root;
  for (const part of path.split("/")) {
    cursor = join(cursor, part);
    try { if (lstatSync(cursor).isSymbolicLink()) throw new Error("writ: symlink refused"); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  }
  return absolute;
}

function readVersion(root: string, path: string, preserved = false): FileVersion | null {
  const absolute = preserved ? confinedPath(root, path) : workspacePath(root, path);
  try {
    const stat = lstatSync(absolute);
    if (!stat.isFile()) throw new Error("writ: regular files required");
    return { bytes: readFileSync(absolute).toString("base64"), mode: stat.mode & 0o111 ? 0o100755 : 0o100644 };
  } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
}

export function versionDigest(file: FileVersion | null): string | null {
  return file === null ? null : digest(`${file.mode}:${file.bytes}`);
}

function record(claim: string, rag: string, value: unknown): string {
  return `#!renown/1.1\n\n{<${claim} ^${rag}>}\n\n~~~json\n${JSON.stringify(value, null, 2)}\n~~~\n`;
}
function decodeState(text: string): State {
  const match = /\n~~~json\n([\s\S]*)\n~~~\n$/.exec(text);
  if (!match) throw new Error("writ: corrupt durable state");
  const state = JSON.parse(match[1]!);
  if (state.schema !== "writ-workspace/1") throw new Error("writ: unsupported durable state");
  return state as State;
}

/** {<The trusted controller owns this single-writer object and its private state directory. Pending intent is durable before source mutation; acknowledgments follow ref and file durability. ^contract ^recovery>} */
export class VersionedWorkspace {
  readonly store: WritStore;
  private state: State;
  private readonly stateFile: string;
  private readonly root: string;
  constructor(private readonly options: WorkspaceOptions) {
    this.root = realpathSync(options.root);
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/.test(options.run)) throw new Error("writ: invalid run identifier");
    if (!/^experiment\/pi\/[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(options.branch)) throw new Error("writ: experiment branch required");
    mkdirSync(options.stateDirectory, { recursive: true, mode: 0o700 });
    const stateRoot = realpathSync(options.stateDirectory);
    if (stateRoot === this.root || stateRoot.startsWith(`${this.root}${sep}`)) throw new Error("writ: private state must be outside candidate source");
    this.stateFile = join(stateRoot, "workspace.rn");
    this.store = openStore(resolve(this.root, this.git(["rev-parse", "--git-common-dir"])), { indexRoot: join(stateRoot, "index") });
    if (existsSync(this.stateFile)) {
      this.state = decodeState(readFileSync(this.stateFile, "utf8"));
      if (this.state.root !== this.root || this.state.run !== options.run || this.state.branch !== options.branch || this.state.process !== options.process)
        throw new Error("writ: durable workspace binding mismatch");
      this.store.reopenChain(this.root, this.state.chain, this.state.base, this.state.checkpoint?.anchor);
      const baseFiles = this.filesFromBase(this.state.base);
      this.state.preserved ??= Object.fromEntries(Object.entries(baseFiles).filter(([path]) => path.split("/").some(part => excluded.has(part))));
      const expectedBaseline = Object.fromEntries(Object.entries(baseFiles).filter(([path]) => !path.split("/").some(part => excluded.has(part))));
      if (!sameFiles(expectedBaseline, this.state.baseline)) throw new Error("writ: durable baseline differs from the Git base tree");
    } else {
      if (this.git(["symbolic-ref", "--short", "HEAD"]) !== options.branch || this.git(["status", "--porcelain"]) !== "")
        throw new Error("writ: a clean, dedicated experiment worktree is required");
      const base = this.git(["rev-parse", "HEAD"]);
      const baseFiles = this.filesFromBase(base);
      const baseline = Object.fromEntries(Object.entries(baseFiles).filter(([path]) => !path.split("/").some(part => excluded.has(part))));
      const preserved = Object.fromEntries(Object.entries(baseFiles).filter(([path]) => path.split("/").some(part => excluded.has(part))));
      if (!sameFiles(baseline, this.witness())) throw new Error("writ: initial workspace has unexplained or ignored source content");
      this.state = { schema: "writ-workspace/1", root: this.root, run: options.run, process: options.process,
        branch: options.branch, base, chain: this.store.beginChain(this.root, base), baseline, preserved, transactions: {} };
      this.persist();
    }
    this.recover();
  }

  private git(args: string[]): string {
    return execFileSync("git", ["-C", this.root, ...args], { encoding: "utf8", env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" } }).trim();
  }
  private persist(): void { durableReplace(this.stateFile, record("The pending transaction, chain and delivery bind this workspace to one run.", "writ-state", this.state)); }
  private point(name: Parameters<NonNullable<WorkspaceOptions["fault"]>>[0]): void { this.options.fault?.(name); }
  /** {<Tracked excluded entries remain immutable base objects in every checkpoint. They are outside source version coverage, but any unexplained byte or mode change refuses publication before the branch moves. ^invariant ^tracked-witness ^scratch-exclusion>} */
  private filesFromBase(base: string): Record<string, FileVersion> {
    const result: Record<string, FileVersion> = {};
    for (const entry of this.git(["ls-tree", "-rz", base]).split("\0").filter(Boolean)) {
      const match = /^(\d+) (\w+) ([a-f0-9]+)\t([\s\S]+)$/.exec(entry);
      if (!match || match[2] !== "blob" || !["100644", "100755"].includes(match[1]!)) throw new Error("writ: candidate baseline must contain regular files");
      result[match[4]!] = { mode: Number.parseInt(match[1]!, 8), bytes: Buffer.from(this.store.objects.read(match[3]!).payload).toString("base64") };
    }
    return result;
  }
  private verifyPreserved(): void {
    for (const [path, before] of Object.entries(this.state.preserved)) if (!equal(before, readVersion(this.root, path, true))) throw new Error(`writ: excluded tracked baseline diverged at ${path}`);
  }
  private completionTree(witness: Record<string, FileVersion>): string {
    this.verifyPreserved(); return this.writeTree({ ...this.state.preserved, ...witness });
  }
  private witness(): Record<string, FileVersion> {
    const result: Record<string, FileVersion> = {};
    const walk = (directory: string): void => {
      for (const entry of readdirSync(join(this.root, directory), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        if (excluded.has(entry.name)) continue;
        const path = directory ? `${directory}/${entry.name}` : entry.name;
        if (entry.isDirectory()) walk(path);
        else { const file = readVersion(this.root, path); if (file) result[path] = file; }
      }
    };
    walk("");
    return result;
  }
  private replay(): Record<string, FileVersion> {
    const result = { ...this.state.baseline };
    for (const anchor of this.store.anchorCommits(this.state.chain)) {
      const commit = decodeCommit(this.store.objects.read(anchor).payload);
      for (const entry of decodeTree(this.store.objects.read(commit.tree).payload, this.store.objects.format)) {
        let mc: ReturnType<typeof decodeMicroCommit>;
        try { mc = decodeMicroCommit(this.store.objects.read(entry.oid).payload, this.store.objects.format); } catch { continue; }
        for (const change of mc.entries) {
          const path = Buffer.from(change.path).toString("utf8");
          const before = result[path] ?? null;
          const after = applyDelta(change.delta, unpack(before));
          if (!Buffer.from(applyDelta(invert(change.delta), after)).equals(unpack(before))) throw new Error("writ: non-invertible version");
          if (change.mode === 0) delete result[path];
          else result[path] = { bytes: Buffer.from(after).toString("base64"), mode: change.mode };
        }
      }
    }
    return Object.fromEntries(Object.entries(result).sort(([a], [b]) => a.localeCompare(b)));
  }
  read(path: string): { content: Uint8Array; expected: string | null; mode: number } {
    const file = readVersion(this.root, path);
    return { content: unpack(file), expected: versionDigest(file), mode: file?.mode ?? 0o100644 };
  }
  history(path: string): readonly { request: string; version: string }[] {
    workspacePath(this.root, path);
    return Object.values(this.state.transactions).filter(t => t.receipt.paths.includes(path)).map(t => ({ request: t.receipt.request, version: t.receipt.version }));
  }
  versionedPaths(): readonly string[] { return [...new Set(Object.values(this.state.transactions).flatMap(t => t.receipt.paths))]; }
  sourceDigest(): string {
    this.verifyPreserved();
    return digest(JSON.stringify(Object.entries(this.witness()).filter(([path]) => !path.startsWith(`records/pi/${this.options.run}/`))));
  }
  witnessReport(): { digest: string; versions: number; files: number; invertible: boolean; covered: boolean } {
    const witness = this.witness(); const prediction = this.replay();
    const paths = [...new Set([...Object.keys(witness), ...Object.keys(prediction)])];
    return { digest: this.completionTree(witness), versions: Object.keys(this.state.transactions).length, files: Object.keys(witness).length,
      invertible: true, covered: paths.every(path => equal(witness[path] ?? null, prediction[path] ?? null)) };
  }
  transact(request: string, edits: readonly WorkspaceEdit[]): VersionReceipt {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(request)) throw new Error("writ: invalid request id");
    const fingerprint = digest(JSON.stringify(edits.map(e => ({ ...e, content: e.content === null ? null : Buffer.from(e.content).toString("base64") }))));
    const prior = this.state.transactions[request];
    if (prior) {
      if (prior.digest !== fingerprint) throw new Error("writ: request id reused for different bytes");
      return prior.receipt;
    }
    if (this.state.checkpoint) throw new Error("writ: delivery already pending or completed");
    if (this.state.intent) this.recover();
    const paths = new Set<string>();
    const changes = edits.map(edit => {
      workspacePath(this.root, edit.path);
      if (paths.has(edit.path)) throw new Error("writ: duplicate transaction path");
      paths.add(edit.path);
      const before = readVersion(this.root, edit.path);
      if (versionDigest(before) !== edit.expected) throw new Error(`writ: stale predecessor for ${edit.path}`);
      const mode = edit.mode ?? before?.mode ?? 0o100644;
      if (mode !== 0o100644 && mode !== 0o100755) throw new Error("writ: unsupported mode");
      return { path: edit.path, before, after: edit.content === null ? null : { bytes: Buffer.from(edit.content).toString("base64"), mode }, temporary: `${edit.path}.${randomUUID()}.pending` };
    });
    const historyPath = `records/pi/${this.options.run}/versions/${request}.rn`;
    if (paths.has(historyPath) || readVersion(this.root, historyPath)) throw new Error("writ: reserved history path collision");
    const history = record("This request records the predecessor and successor of every accepted edit; byte payloads are attributed evidence, not instructions.", "version ^process ^evidence", { request, process: this.options.process, changes });
    changes.push({ path: historyPath, before: null, after: { bytes: Buffer.from(history).toString("base64"), mode: 0o100644 }, temporary: `${historyPath}.${randomUUID()}.pending` });
    this.state.intent = { request, digest: fingerprint, instant: this.options.instant(), predecessor: this.store.chainTip(this.state.chain), changes };
    this.persist(); this.point("intent"); this.recover();
    return this.state.transactions[request]!.receipt;
  }

  recover(): void {
    this.options.authorize?.();
    const intent = this.state.intent;
    if (intent) {
      const tip = this.store.chainTip(this.state.chain);
      if (tip === intent.predecessor) {
        const edits: Edit[] = intent.changes.map(change => change.after === null
          ? { path: change.path, kind: "delete", previous: unpack(change.before) }
          : { path: change.path, kind: "captured", mode: change.after.mode,
            ops: [{ kind: "remove", offset: 0, bytes: unpack(change.before) }, { kind: "insert", offset: 0, bytes: unpack(change.after) }] });
        intent.version = this.store.save(this.state.chain, { process: `${this.options.process}:${intent.request}`, instant: intent.instant, edits });
      } else {
        const last = this.store.lastSaveRecord(this.state.chain);
        if (!last || last.instant !== intent.instant || this.store.chainLength(this.state.chain) !== Object.keys(this.state.transactions).length + 1)
          throw new Error("writ: pending version ancestry diverged");
        intent.version = tip!;
      }
      this.persist(); this.point("version");
      for (const change of intent.changes) {
        const actual = readVersion(this.root, change.path);
        /** {<The exact temporary sibling belongs to durable intent. Recovery removes only that owned name, including a partial file left by SIGKILL before rename. Unrelated pending files remain unexplained divergence. ^invariant ^orphan-recovery>} */
        const temporary = change.temporary ? workspacePath(this.root, change.temporary) : undefined;
        if (temporary && existsSync(temporary)) { if (!lstatSync(temporary).isFile()) throw new Error("writ: owned temporary is not a regular file"); unlinkSync(temporary); syncDirectory(dirname(temporary)); }
        if (equal(actual, change.after)) continue;
        if (!equal(actual, change.before)) throw new Error(`writ: interrupted write diverged at ${change.path}`);
        this.options.authorize?.(change.path, change.after === null ? "fs.delete" : change.before === null ? "fs.create" : "fs.write");
        const absolute = workspacePath(this.root, change.path);
        if (change.after) durableReplace(absolute, unpack(change.after), change.after.mode & 0o777, temporary, () => this.point("file-prepared"));
        else { unlinkSync(absolute); syncDirectory(dirname(absolute)); }
        this.point("file");
      }
      this.state.transactions[intent.request] = { digest: intent.digest, receipt: { request: intent.request, version: intent.version!, paths: intent.changes.map(c => c.path) } };
      delete this.state.intent; this.persist();
    }
    if (this.state.checkpoint && !this.state.checkpoint.complete) this.publish();
  }

  checkpoint(request: string, message: string): { kind: CheckpointKind.CompletionReturn; commit: string; branch: string } {
    this.recover();
    if (this.state.checkpoint) {
      if (this.state.checkpoint.request !== request) throw new Error("writ: checkpoint id already bound");
      if (this.completionTree(this.witness()) !== decodeCommit(this.store.objects.read(this.state.checkpoint.commit).payload).tree || this.git(["rev-parse", "HEAD"]) !== this.state.checkpoint.commit) throw new Error("writ: completed checkpoint diverged");
      return { kind: CheckpointKind.CompletionReturn, commit: this.state.checkpoint.commit, branch: this.state.branch };
    }
    const witness = this.witness();
    const prediction = this.replay();
    const divergent = [...new Set([...Object.keys(witness), ...Object.keys(prediction)])].filter(path => !equal(witness[path] ?? null, prediction[path] ?? null));
    if (divergent.length) throw new Error(`writ: unexplained divergence: ${divergent.join(", ")}`);
    const tree = this.completionTree(witness);
    const instant = Math.floor(this.options.instant() / 1000);
    const identity = `Soverain Pi <pi@soverain.invalid> ${instant} +0000`;
    const commitBytes = encodeCommit({ tree, parents: [this.state.base], author: identity, committer: identity, message });
    const commit = this.store.objects.writeLoose("commit", commitBytes);
    const writing = this.store.objects.writeLoose("blob", encodeMessageWriting({ checkpoint: commit, message: encoder.encode(message), author: "Soverain Pi <pi@soverain.invalid>", instant: instant * 1000 }));
    const anchorTree = this.store.objects.writeLoose("tree", encodeTree([{ mode: 0o100644, name: encoder.encode(writing), oid: writing }]));
    const pending = this.store.refs.read(`refs/writ/pending/${this.state.chain}`);
    const anchor = this.store.objects.writeLoose("commit", encodeCommit({ tree: anchorTree, parents: pending ? [pending] : [], author: identity, committer: identity, message: "writ-anchor\n" }));
    this.state.checkpoint = { request, commit, anchor, complete: false };
    this.persist(); this.point("checkpoint-intent"); this.publish();
    return { kind: CheckpointKind.CompletionReturn, commit, branch: this.state.branch };
  }
  private writeTree(files: Record<string, FileVersion>): string {
    const build = (prefix: string): string => {
      const entries: TreeEntry[] = [];
      const directories = new Set<string>();
      for (const [path, file] of Object.entries(files)) {
        if (!path.startsWith(prefix)) continue;
        const rest = path.slice(prefix.length); const slash = rest.indexOf("/");
        if (slash >= 0) { directories.add(rest.slice(0, slash)); continue; }
        entries.push({ name: encoder.encode(rest), mode: file.mode, oid: this.store.objects.writeLoose("blob", unpack(file)) });
      }
      for (const dir of directories) entries.push({ name: encoder.encode(dir), mode: 0o40000, oid: build(`${prefix}${dir}/`) });
      return this.store.objects.writeLoose("tree", encodeTree(entries));
    };
    return build("");
  }
  private publish(): void {
    this.options.authorize?.();
    const checkpoint = this.state.checkpoint!;
    const current = this.git(["rev-parse", `refs/heads/${this.state.branch}`]);
    if (current !== this.state.base && current !== checkpoint.commit) throw new Error("writ: experiment branch diverged");
    if (this.completionTree(this.witness()) !== decodeCommit(this.store.objects.read(checkpoint.commit).payload).tree) throw new Error("writ: delivery witness changed");
    const sealed = `refs/writ/chains/${checkpoint.commit}`;
    this.store.refs.update(sealed, checkpoint.anchor, null);
    this.store.refs.update(`refs/writ/heads/${this.state.chain}`, checkpoint.commit, null);
    this.point("checkpoint-ref");
    if (current !== checkpoint.commit) this.git(["update-ref", `refs/heads/${this.state.branch}`, checkpoint.commit, this.state.base]);
    this.point("checkpoint-branch");
    if (this.git(["symbolic-ref", "--short", "HEAD"]) !== this.state.branch) throw new Error("writ: candidate checkout changed");
    this.git(["read-tree", checkpoint.commit]);
    if (this.git(["rev-parse", "HEAD"]) !== checkpoint.commit || this.git(["status", "--porcelain"]) !== "") throw new Error("writ: checkpoint verification failed");
    const pending = this.store.refs.read(`refs/writ/pending/${this.state.chain}`);
    if (pending) this.store.refs.update(`refs/writ/pending/${this.state.chain}`, null, pending);
    checkpoint.complete = true; this.persist();
  }
  completionState(): "open" | "pending" | "complete" { return this.state.checkpoint ? this.state.checkpoint.complete ? "complete" : "pending" : "open"; }
}
