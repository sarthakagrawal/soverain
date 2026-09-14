import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { fail } from "./model";

const sourceRoot = realpathSync(resolve(import.meta.dir, "../../.."));
export const stackRoot = realpathSync(process.env.SOVERAIN2_ROOT || sourceRoot);
export const productRoot = resolve(import.meta.dir, "..");

// {<Only a package's declared public root export may cross this boundary. ^contract>}
async function publicPackage<T>(name: string): Promise<T> {
  if (!/^@soverain\/[a-z0-9-]+$/.test(name)) return fail("STACK", "Invalid package name.");
  const directory = realpathSync(join(stackRoot, "packages", name.split("/")[1]!));
  if (!directory.startsWith(stackRoot + sep)) return fail("STACK", "Package leaves the canonical root.");
  const manifest = JSON.parse(readFileSync(join(directory, "package.json"), "utf8"));
  const exported = manifest.exports?.["."];
  const entry = typeof exported === "string" ? exported : exported?.bun ?? exported?.default;
  if (manifest.name !== name || typeof entry !== "string" || !entry.startsWith("./"))
    return fail("STACK", "Missing public root export: " + name);
  const file = realpathSync(resolve(directory, entry));
  if (!file.startsWith(directory + sep)) return fail("STACK", "Export leaves its package.");
  return await import(pathToFileURL(file).href) as T;
}
export const rn = await publicPackage<typeof import("@soverain/renown-core")>("@soverain/renown-core");
export const ri = await publicPackage<typeof import("@soverain/renown-index")>("@soverain/renown-index");
export const writ = await publicPackage<typeof import("@soverain/writ-core")>("@soverain/writ-core");
export const hark = await publicPackage<typeof import("@soverain/harkness-core")>("@soverain/harkness-core");
export const harkRun = await publicPackage<typeof import("@soverain/harkness-run")>("@soverain/harkness-run");

export function stackStatus() {
  const r = writ.systemGitRunner.run({ cwd: stackRoot, args: ["rev-parse", "HEAD"] });
  return { root: stackRoot, revision: r.exitCode === 0 ? r.stdout.trim() : "unknown",
    mode: "source-run", certified: false, enforcement: "advisory",
    capabilities: ["Renown parsing and queries", "Writ history", "Harkness read decisions"] };
}
export function pythonPath(): string {
  const local = join(stackRoot, "fleet/.local/winnow-runtime/python/bin/python");
  const configured = process.env.WINNOW_PYTHON;
  if (configured) return realpathSync(configured);
  if (existsSync(local)) return local;
  return "python3";
}
export function inside(root: string, path: string): boolean { return path === root || path.startsWith(root + sep); }
export function ownedPath(root: string, path: string): string {
  const absolute = resolve(root, path);
  if (!inside(root, absolute)) return fail("PATH", "Path leaves the workspace.");
  let current = absolute;
  while (!existsSync(current)) current = dirname(current);
  if (!inside(root, realpathSync(current))) return fail("PATH", "Symlink leaves the workspace.");
  return absolute;
}
