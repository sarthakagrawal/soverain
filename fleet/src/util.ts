import { createHash } from "node:crypto";
import {
  lstatSync,
  readFileSync,
  realpathSync,
  readdirSync,
  statSync,
} from "node:fs";
import { basename, relative, resolve, sep } from "node:path";

export const REPO_ROOT = realpathSync(resolve(import.meta.dir, "../.."));
export const DEFAULT_DEV_ROOT = resolve(REPO_ROOT, "..");

export function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

export function normalizePath(path: string): string {
  return path.split(sep).join("/");
}

export function relativeTo(root: string, path: string): string {
  const value = normalizePath(relative(root, path));
  return value === "" ? "." : value;
}

export function isInside(root: string, candidate: string): boolean {
  const base = realpathSync(root);
  let target: string;
  try {
    target = realpathSync(candidate);
  } catch {
    target = resolve(candidate);
  }
  return target === base || target.startsWith(`${base}${sep}`);
}

export function safeRealpath(path: string): { ok: true; path: string } | { ok: false; error: string } {
  try {
    return { ok: true, path: realpathSync(path) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export function readBoundedText(path: string, maxBytes = 512 * 1024): string | null {
  try {
    const info = lstatSync(path);
    if (!info.isFile() || info.size > maxBytes) return null;
    const buffer = readFileSync(path);
    if (buffer.includes(0)) return null;
    return buffer.toString("utf8");
  } catch {
    return null;
  }
}

export function stableJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

export function sanitizeExcerpt(value: string, max = 180): string {
  const singleLine = value.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();
  return singleLine.length <= max ? singleLine : `${singleLine.slice(0, max - 1)}…`;
}

export function slug(value: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || sha256(value).slice(0, 12);
}

export function pathDigest(path: string, files: readonly string[]): string {
  const hash = createHash("sha256");
  hash.update(`root:${basename(path)}\n`);
  for (const file of [...files].sort()) {
    const text = readBoundedText(file);
    if (text === null) continue;
    hash.update(`${relativeTo(path, file)}\0`);
    hash.update(text);
    hash.update("\0");
  }
  return hash.digest("hex");
}

export function sortedDirectoryEntries(path: string): readonly string[] {
  try {
    return readdirSync(path).sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

export function isReadableDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
