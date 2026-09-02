import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

import { canonicalJson, sha256 } from "./canonical.ts";
import type { PublicFileChange, RuntimeFileChange, SnapshotFile, WorkspaceSnapshot } from "./app-types.ts";

const MAX_FILE_BYTES = 1024 * 1024;
const EXCLUDED_SEGMENTS = new Set([
  ".git", "node_modules", "target", "dist", "build", ".next", ".turbo", "coverage", ".cache", "vendor",
]);
const SECRET_BASENAMES = /^(\.env(?:\..*)?|id_(?:rsa|ed25519)|.*\.(?:pem|key|p12|pfx)|credentials(?:\.json)?|secrets?(?:\.json|\.ya?ml)?)$/i;
const GENERATED_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".pdf", ".zip", ".gz", ".woff", ".woff2", ".ico", ".mp4", ".mov"]);

function git(cwd: string, ...args: string[]): string {
  const result = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr.toString().trim()}`);
  return result.stdout.toString().trim();
}

export function resolveGitWorkspace(input: string): string {
  const path = realpathSync(resolve(input));
  const top = realpathSync(git(path, "rev-parse", "--show-toplevel"));
  if (top !== path) throw new Error(`workspace must name the Git root (${top})`);
  return top;
}

function utf8Text(path: string): string | null {
  const bytes = readFileSync(path);
  if (bytes.includes(0)) return null;
  const text = bytes.toString("utf8");
  return Buffer.from(text, "utf8").equals(bytes) ? text : null;
}

function extension(path: string): string {
  const index = path.lastIndexOf(".");
  return index < 0 ? "" : path.slice(index).toLowerCase();
}

function classify(relativePath: string, absolutePath: string): { classification: SnapshotFile["classification"]; reason: string | null } {
  const segments = relativePath.split("/");
  if (segments.some((segment) => EXCLUDED_SEGMENTS.has(segment))) return { classification: "excluded", reason: "generated-or-dependency-directory" };
  const base = segments.at(-1) ?? "";
  if (SECRET_BASENAMES.test(base)) return { classification: "metadata-only", reason: "secret-or-credential-name" };
  if (GENERATED_EXTENSIONS.has(extension(base))) return { classification: "metadata-only", reason: "binary-or-generated-extension" };
  const details = lstatSync(absolutePath);
  if (details.isSymbolicLink()) return { classification: "metadata-only", reason: "symlink" };
  if (!details.isFile()) return { classification: "excluded", reason: "not-an-ordinary-file" };
  if (details.size > MAX_FILE_BYTES) return { classification: "metadata-only", reason: "oversized" };
  if (utf8Text(absolutePath) === null) return { classification: "metadata-only", reason: "binary-or-invalid-utf8" };
  return { classification: "content", reason: null };
}

function trackedFiles(workspace: string): Set<string> {
  const output = git(workspace, "ls-files", "-z", "--cached", "--others", "--exclude-standard");
  return new Set(output.split("\0").filter(Boolean));
}

function trackedOnly(workspace: string): Set<string> {
  const output = git(workspace, "ls-files", "-z", "--cached");
  return new Set(output.split("\0").filter(Boolean));
}

export function captureWorkspaceSnapshot(workspaceInput: string, now = new Date().toISOString()): { snapshot: WorkspaceSnapshot; contents: ReadonlyMap<string, string> } {
  const workspace = resolveGitWorkspace(workspaceInput);
  const paths = [...trackedFiles(workspace)].sort();
  const tracked = trackedOnly(workspace);
  const contents = new Map<string, string>();
  const files: SnapshotFile[] = [];
  const exclusions: string[] = [];
  for (const path of paths) {
    const normalized = path.split(sep).join("/");
    const absolute = join(workspace, normalized);
    if (!existsSync(absolute)) continue;
    const classification = classify(normalized, absolute);
    const details = lstatSync(absolute);
    const text = classification.classification === "content" ? utf8Text(absolute) : null;
    if (text !== null) contents.set(normalized, text);
    if (classification.classification !== "content") exclusions.push(`${normalized}: ${classification.reason}`);
    files.push(Object.freeze({
      path: normalized,
      digest: details.isFile() && !details.isSymbolicLink() ? sha256(readFileSync(absolute)) : sha256(`${details.mode}:${details.size}:${classification.reason}`),
      bytes: details.size,
      mode: details.mode & 0o777,
      tracked: tracked.has(normalized),
      classification: classification.classification,
      reason: classification.reason,
    }));
  }
  const draft = {
    schema: "shell-vibes/workspace-snapshot@1" as const,
    workspace,
    head: git(workspace, "rev-parse", "HEAD"),
    tree: git(workspace, "rev-parse", "HEAD^{tree}"),
    dirty: git(workspace, "status", "--porcelain=v1", "--untracked-files=all") !== "",
    capturedAt: now,
    files: Object.freeze(files),
    exclusions: Object.freeze(exclusions.sort()),
  };
  const snapshot = Object.freeze({ ...draft, digest: sha256(canonicalJson(draft)) });
  return { snapshot, contents };
}

export function materializeCandidate(workspace: string, candidateRoot: string, snapshot: WorkspaceSnapshot, pinnedContents?: ReadonlyMap<string, string>): void {
  mkdirSync(candidateRoot, { recursive: true, mode: 0o700 });
  for (const file of snapshot.files) {
    if (file.classification !== "content") continue;
    const source = join(workspace, file.path);
    const target = join(candidateRoot, file.path);
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
    const pinned = pinnedContents?.get(file.path);
    if (pinned === undefined) cpSync(source, target, { dereference: false, force: false, errorOnExist: true });
    else {
      writeFileSync(target, pinned, { mode: file.mode });
    }
  }
  git(candidateRoot, "init", "--quiet");
  git(candidateRoot, "config", "user.name", "Shell Vibes Candidate");
  git(candidateRoot, "config", "user.email", "shell-vibes@local.invalid");
  git(candidateRoot, "add", "-A");
  git(candidateRoot, "commit", "--quiet", "-m", "chore(shell-vibes): pin candidate baseline");
}

function scanCandidate(root: string, prefix = ""): Map<string, string> {
  const output = new Map<string, string>();
  const absolute = join(root, prefix);
  for (const entry of readdirSync(absolute, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === ".git" || entry.name === ".shell-vibes") continue;
    const rel = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    const path = join(root, rel);
    if (entry.isSymbolicLink()) throw new Error(`candidate created a symlink, which is refused: ${rel}`);
    if (entry.isDirectory()) {
      if (EXCLUDED_SEGMENTS.has(entry.name)) continue;
      for (const [nested, text] of scanCandidate(root, rel)) output.set(nested, text);
      continue;
    }
    if (!entry.isFile()) throw new Error(`candidate created a non-file: ${rel}`);
    if (statSync(path).size > MAX_FILE_BYTES) throw new Error(`candidate file is oversized: ${rel}`);
    if (SECRET_BASENAMES.test(entry.name)) throw new Error(`candidate created a secret-shaped file: ${rel}`);
    const text = utf8Text(path);
    if (text === null) throw new Error(`candidate created a binary or invalid UTF-8 file: ${rel}`);
    output.set(rel, text);
  }
  return output;
}

function lineCount(diff: string, marker: "+" | "-"): number {
  return diff.split("\n").filter((line) => line.startsWith(marker) && !line.startsWith(marker.repeat(3))).length;
}

function fileDiff(root: string, path: string): string {
  const result = Bun.spawnSync(["git", "diff", "--no-ext-diff", "--no-color", "--unified=3", "HEAD", "--", path], {
    cwd: root,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (result.exitCode !== 0) throw new Error(`git diff failed for ${path}: ${result.stderr.toString().trim()}`);
  return result.stdout.toString();
}

export function collectCandidateChanges(workspace: string, candidateRoot: string, snapshot: WorkspaceSnapshot, pinnedContents?: ReadonlyMap<string, string>): readonly RuntimeFileChange[] {
  const beforeFiles = new Map(snapshot.files.filter((file) => file.classification === "content").map((file) => [file.path, file]));
  const afterContents = scanCandidate(candidateRoot);
  git(candidateRoot, "add", "-N", ".");
  const all = [...new Set([...beforeFiles.keys(), ...afterContents.keys()])].sort();
  const changes: RuntimeFileChange[] = [];
  for (const path of all) {
    const before = beforeFiles.get(path) ?? null;
    const beforeText = before === null ? null : pinnedContents?.get(path) ?? utf8Text(join(workspace, path));
    const afterText = afterContents.get(path) ?? null;
    if (beforeText === afterText) continue;
    const diff = fileDiff(candidateRoot, path);
    const afterMode = afterText === null ? null : statSync(join(candidateRoot, path)).mode & 0o777;
    changes.push(Object.freeze({
      path,
      kind: beforeText === null ? "create" : afterText === null ? "delete" : "modify",
      beforeDigest: before?.digest ?? null,
      afterDigest: afterText === null ? null : sha256(afterText),
      beforeMode: before?.mode ?? null,
      afterMode,
      additions: lineCount(diff, "+"),
      deletions: lineCount(diff, "-"),
      diff,
      beforeText,
      afterText,
    }));
  }
  return Object.freeze(changes);
}

export function publicChanges(changes: readonly RuntimeFileChange[]): readonly PublicFileChange[] {
  return Object.freeze(changes.map(({ beforeText: _before, afterText: _after, ...change }) => Object.freeze(change)));
}

export function writeCandidateControlFile(candidateRoot: string, name: string, content: string): string {
  const directory = join(candidateRoot, ".shell-vibes");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, name);
  writeFileSync(path, content, { mode: 0o600 });
  return path;
}

export function workspaceRelative(workspace: string, path: string): string {
  const value = relative(workspace, path).split(sep).join("/");
  if (value === "" || value === ".") return ".";
  if (value.startsWith("../") || value === "..") throw new Error(`path is outside workspace: ${path}`);
  return value;
}
