import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

function authorityRoot(start: string): string | null {
  const configured = process.env.SOVERAIN2_ROOT;
  if (configured !== undefined && configured.length > 0) return resolve(configured);
  let cursor = resolve(start);
  for (;;) {
    if (existsSync(join(cursor, "fleet/config/authority.json")) && existsSync(join(cursor, "package.json"))) return cursor;
    const parent = dirname(cursor);
    if (parent === cursor) return null;
    cursor = parent;
  }
}

function publicBunEntry(root: string, packageName: string): string | null {
  if (!packageName.startsWith("@soverain/")) return null;
  const directory = join(root, "packages", packageName.slice("@soverain/".length));
  const manifestPath = join(directory, "package.json");
  if (!existsSync(manifestPath)) return null;
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
    readonly name?: unknown;
    readonly exports?: unknown;
  };
  if (manifest.name !== packageName || typeof manifest.exports !== "object" || manifest.exports === null) return null;
  const rootExport = (manifest.exports as Record<string, unknown>)["."];
  const entry = typeof rootExport === "string"
    ? rootExport
    : typeof rootExport === "object" && rootExport !== null
      ? (rootExport as Record<string, unknown>).bun ?? (rootExport as Record<string, unknown>).default
      : undefined;
  if (typeof entry !== "string" || !entry.startsWith("./")) return null;
  const resolved = resolve(directory, entry);
  return resolved === directory || resolved.startsWith(`${directory}/`) ? resolved : null;
}

/**
 * Load a public Soverain package. The authority-root fallback follows the
 * package's declared `exports["."]` entry; it never names or guesses a deep
 * source path. Packaged Darksight artifacts resolve the ordinary bare import.
 */
export async function loadPublicPackage<T>(packageName: string): Promise<T> {
  try {
    const bundledLoaders: Readonly<Record<string, () => Promise<unknown>>> = {
      // @ts-expect-error Darksight's protected manifest has not yet ratified workspace links; the artifact builder resolves public root exports.
      "@soverain/renown-core": () => import("@soverain/renown-core"),
      // @ts-expect-error Darksight's protected manifest has not yet ratified workspace links; the artifact builder resolves public root exports.
      "@soverain/renown-index": () => import("@soverain/renown-index"),
      // @ts-expect-error Darksight's protected manifest has not yet ratified workspace links; the artifact builder resolves public root exports.
      "@soverain/renown-lsp": () => import("@soverain/renown-lsp"),
      // @ts-expect-error Darksight's protected manifest has not yet ratified workspace links; the artifact builder resolves public root exports.
      "@soverain/renown-rnd": () => import("@soverain/renown-rnd"),
    };
    const bundled = bundledLoaders[packageName];
    return await (bundled === undefined ? import(packageName) : bundled()) as T;
  } catch (bareError) {
    const root = authorityRoot(import.meta.dir);
    const entry = root === null ? null : publicBunEntry(root, packageName);
    if (entry === null) throw bareError;
    return await import(pathToFileURL(entry).href) as T;
  }
}
