import { existsSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, parse, resolve, sep } from "node:path";

export const REGISTRY_FILE = "renown-registry.json";

function startingDirectory(path: string): string {
  try {
    return statSync(path).isDirectory() ? path : dirname(path);
  } catch {
    return dirname(path);
  }
}

function canonical(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

/** Resolve a configured override relative to the first workspace root. */
export function configuredCorpusRoot(configured: string, workspaceRoot: string | undefined): string | null {
  if (configured.length === 0) return null;
  const candidate = isAbsolute(configured) ? configured : workspaceRoot === undefined ? configured : join(workspaceRoot, configured);
  return existsSync(join(candidate, REGISTRY_FILE)) ? canonical(candidate) : null;
}

/**
 * Finds the closest ancestor containing `renown-registry.json`. The walk is
 * bounded by the filesystem root and canonicalizes its result so cache keys
 * cannot split on symlink spellings.
 */
export function nearestCorpusRoot(documentPath: string, override: string | null = null): string | null {
  if (override !== null) return existsSync(join(override, REGISTRY_FILE)) ? canonical(override) : null;
  let cursor = canonical(startingDirectory(documentPath));
  const root = parse(cursor).root;
  for (;;) {
    if (existsSync(join(cursor, REGISTRY_FILE))) return cursor;
    if (cursor === root) return null;
    const parent = dirname(cursor);
    if (parent === cursor) return null;
    cursor = parent;
  }
}

export function corpusRelativePath(corpusRoot: string, absolutePath: string): string | null {
  const root = canonical(corpusRoot);
  const path = canonical(absolutePath);
  const prefix = root.endsWith(sep) ? root : `${root}${sep}`;
  if (path !== root && !path.startsWith(prefix)) return null;
  return path === root ? "" : path.slice(prefix.length).split(sep).join("/");
}

/** Small invalidation-aware cache used by the editor host. */
export class CorpusContextResolver {
  readonly #cache = new Map<string, string | null>();
  #override: string | null;

  constructor(override: string | null = null) {
    this.#override = override;
  }

  setOverride(override: string | null): void {
    this.#override = override;
    this.#cache.clear();
  }

  resolve(documentPath: string): string | null {
    const key = canonical(startingDirectory(documentPath));
    if (this.#override !== null) return nearestCorpusRoot(documentPath, this.#override);
    if (this.#cache.has(key)) return this.#cache.get(key) ?? null;
    const found = nearestCorpusRoot(documentPath);
    this.#cache.set(key, found);
    return found;
  }

  invalidate(): void {
    this.#cache.clear();
  }
}
