import { lstatSync, realpathSync, type Stats } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

import { DarksightRequestError } from "./protocol.js";

export interface OpenCorpusOptions {
  readonly homeDirectory?: string;
  /** Canonical containment roots supplied by an untrusted host. */
  readonly allowedRoots?: readonly string[];
}

function contained(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel === "" || (!rel.startsWith(`..${sep}`) && rel !== ".." && !isAbsolute(rel));
}

function filesystemCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
    ? error.code
    : undefined;
}

function pathData(input: string, path?: string, error?: unknown): Record<string, unknown> {
  const reason = filesystemCode(error);
  return {
    input,
    ...(path === undefined ? {} : { path }),
    ...(reason === undefined ? {} : { reason }),
  };
}

function validatePathText(input: string, label: string): void {
  if (input.trim().length === 0) {
    throw new DarksightRequestError(-32602, `${label} must not be empty`, { input });
  }
  if (input.includes("\0")) {
    throw new DarksightRequestError(-32602, `${label} must not contain a NUL byte`, { input });
  }
}

/**
 * Resolve the deliberately small path language accepted by the corpus picker.
 * Shell expansion is not involved: only `~` and `~/...` name the current home.
 */
export function resolveCorpusInput(input: string, homeDirectory = homedir()): string {
  validatePathText(input, "Corpus path");
  let expanded = input;
  const homeRelative = input === "~" || input.startsWith("~/") || (sep === "\\" && input.startsWith("~\\"));
  if (homeRelative && !isAbsolute(homeDirectory)) {
    throw new DarksightRequestError(-32602, "Home directory must be an absolute path", { path: homeDirectory });
  }
  if (input === "~") {
    expanded = homeDirectory;
  } else if (homeRelative) {
    expanded = `${homeDirectory}${sep}${input.slice(2)}`;
  } else if (input.startsWith("~")) {
    throw new DarksightRequestError(-32602, 'Corpus paths support only "~" and "~/…", not named-user expansion', { input });
  } else if (input.startsWith("$")) {
    throw new DarksightRequestError(-32602, 'Corpus paths do not expand environment variables; use "~/…" or an absolute path', { input });
  }

  if (!isAbsolute(expanded)) {
    throw new DarksightRequestError(-32602, 'Corpus path must be absolute or begin with "~/"', { input });
  }
  return resolve(expanded);
}

function inspectPath(input: string, path: string, code: -32001 | -32004, missingMessage: string, inaccessibleMessage: string): Stats {
  try {
    return lstatSync(path);
  } catch (error) {
    const missing = filesystemCode(error) === "ENOENT" || filesystemCode(error) === "ENOTDIR";
    throw new DarksightRequestError(code, missing ? missingMessage : inaccessibleMessage, pathData(input, path, error));
  }
}

function canonicalDirectory(path: string, input: string, rejectRootSymlink: boolean): string {
  const info = inspectPath(
    input,
    path,
    -32001,
    "Corpus directory does not exist",
    "Corpus directory cannot be inspected",
  );
  if (rejectRootSymlink && info.isSymbolicLink()) {
    throw new DarksightRequestError(-32003, "Corpus root cannot be a symbolic link", pathData(input, path));
  }
  if (!info.isDirectory() && !info.isSymbolicLink()) {
    throw new DarksightRequestError(-32001, "Corpus path is not a directory", pathData(input, path));
  }
  try {
    const canonical = realpathSync(path);
    if (!lstatSync(canonical).isDirectory()) {
      throw new DarksightRequestError(-32001, "Corpus path is not a directory", pathData(input, canonical));
    }
    return canonical;
  } catch (error) {
    if (error instanceof DarksightRequestError) throw error;
    throw new DarksightRequestError(-32001, "Corpus directory cannot be resolved", pathData(input, path, error));
  }
}

function canonicalAllowedRoot(path: string): string {
  validatePathText(path, "Allowed workspace root");
  if (!isAbsolute(path)) {
    throw new DarksightRequestError(-32602, "Allowed workspace roots must be absolute paths", { path });
  }
  return canonicalDirectory(resolve(path), path, false);
}

function enforceAllowedRoots(root: string, allowedRoots: readonly string[]): void {
  const canonicalRoots = allowedRoots.map(canonicalAllowedRoot);
  if (canonicalRoots.length === 0 || !canonicalRoots.some((allowed) => contained(allowed, root))) {
    throw new DarksightRequestError(-32002, "Corpus is outside the folders allowed by this untrusted workspace", {
      path: root,
      allowedRoots: canonicalRoots,
    });
  }
}

function rejectSymbolicComponents(root: string, candidate: string, input: string): void {
  const rel = relative(root, candidate);
  let cursor = root;
  for (const part of rel.split(sep).filter(Boolean)) {
    cursor = resolve(cursor, part);
    let info: Stats;
    try {
      info = lstatSync(cursor);
    } catch (error) {
      if (filesystemCode(error) === "ENOENT" || filesystemCode(error) === "ENOTDIR") return;
      throw new DarksightRequestError(-32004, "Path cannot be inspected", pathData(input, cursor, error));
    }
    if (info.isSymbolicLink()) {
      throw new DarksightRequestError(-32003, "Symbolic paths are not allowed", pathData(input, cursor));
    }
  }
}

function candidateWithin(root: string, input: string): string {
  validatePathText(input, "Path");
  const candidate = resolve(root, input);
  if (!contained(root, candidate)) {
    throw new DarksightRequestError(-32002, "Path escapes the open corpus", pathData(input, candidate));
  }
  return candidate;
}

function existingWithin(root: string, input: string, kind: "any" | "file"): string {
  const candidate = candidateWithin(root, input);
  rejectSymbolicComponents(root, candidate, input);
  const info = inspectPath(input, candidate, -32004, "Path does not exist", "Path cannot be inspected");
  if (kind === "file" && !info.isFile()) {
    throw new DarksightRequestError(-32004, "Path is not a regular file", pathData(input, candidate));
  }
  let real: string;
  try {
    real = realpathSync(candidate);
  } catch (error) {
    throw new DarksightRequestError(-32004, "Path cannot be resolved", pathData(input, candidate, error));
  }
  if (!contained(root, real)) {
    throw new DarksightRequestError(-32002, "Resolved path escapes the open corpus", pathData(input, real));
  }
  return real;
}

export function openCorpusRoot(input: string, options: OpenCorpusOptions = {}): string {
  const absolute = resolveCorpusInput(input, options.homeDirectory);
  const root = canonicalDirectory(absolute, input, true);
  if (options.allowedRoots !== undefined) enforceAllowedRoots(root, options.allowedRoots);
  return root;
}

export function existingPathWithin(root: string, input: string): string {
  return existingWithin(root, input, "any");
}

export function existingFileWithin(root: string, input: string): string {
  return existingWithin(root, input, "file");
}

export function creatablePathWithin(root: string, input: string): string {
  const candidate = candidateWithin(root, input);
  rejectSymbolicComponents(root, candidate, input);
  let parent = dirname(candidate);
  for (;;) {
    let info: Stats;
    try {
      info = lstatSync(parent);
    } catch (error) {
      if (filesystemCode(error) === "ENOENT" || filesystemCode(error) === "ENOTDIR") {
        const ancestor = dirname(parent);
        if (ancestor !== parent) {
          parent = ancestor;
          continue;
        }
      }
      throw new DarksightRequestError(-32004, "Target parent cannot be inspected", pathData(input, parent, error));
    }
    if (info.isSymbolicLink()) {
      throw new DarksightRequestError(-32003, "Symbolic paths are not allowed", pathData(input, parent));
    }
    if (!info.isDirectory()) {
      throw new DarksightRequestError(-32004, "Target parent is not a directory", pathData(input, parent));
    }
    break;
  }
  let realParent: string;
  try {
    realParent = realpathSync(parent);
  } catch (error) {
    throw new DarksightRequestError(-32004, "Target parent cannot be resolved", pathData(input, parent, error));
  }
  if (!contained(root, realParent)) {
    throw new DarksightRequestError(-32002, "Target parent escapes the open corpus", pathData(input, realParent));
  }
  return candidate;
}
