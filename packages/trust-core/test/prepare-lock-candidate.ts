import { mkdtemp, mkdir, readFile, writeFile, readdir, rm, realpath } from "node:fs/promises";
import { join, resolve, relative, isAbsolute } from "node:path";
import { tmpdir } from "node:os";
import { isDeepStrictEqual } from "node:util";
import ts from "typescript";
import { ROOT, STAGED } from "./candidate-environment.ts";

/** {<Derive the candidate workspace lock from inert manifest copies in a temporary directory. Lifecycle scripts and dependency installation are disabled. Existing resolutions must remain identical and HPKE versions must match the already verified dependency lock. Only the staged lock is written into the repository. ^contract ^candidate-verification ^dependency-lock>} */
const directory = await mkdtemp(join(tmpdir(), "trust-lock-candidate-"));
const parseLock = (source: string): { workspaces: Record<string, unknown>; packages: Record<string, readonly unknown[]> } => {
  const result = ts.parseConfigFileTextToJson("bun.lock", source);
  if (result.error) throw new Error("Invalid Bun lock JSON");
  return result.config;
};
try {
  const rootManifest = await readFile(join(ROOT, "package.json"), "utf8");
  await writeFile(join(directory, "package.json"), rootManifest);
  const oldBytes = await readFile(join(ROOT, "bun.lock"), "utf8"), previous = parseLock(oldBytes);
  await writeFile(join(directory, "bun.lock"), oldBytes);
  const directories = ["conformance"];
  for (const area of ["packages", "products"]) {
    for (const entry of await readdir(join(ROOT, area), { withFileTypes: true })) {
      if (entry.isDirectory()) directories.push(`${area}/${entry.name}`);
    }
  }
  for (const path of directories) {
    const candidate = ["packages/trust-core", "packages/chromatic"].includes(path) ? join(STAGED, path, "package.json") : join(ROOT, path, "package.json");
    let source: string;
    try { source = await readFile(candidate, "utf8"); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") continue; throw error; }
    await mkdir(join(directory, path), { recursive: true });
    await writeFile(join(directory, path, "package.json"), source);
  }
  const child = Bun.spawn([process.execPath, "install", "--lockfile-only", "--ignore-scripts", "--no-progress", "--cache-dir", join(directory, "cache")], { cwd: directory, stdout: "inherit", stderr: "inherit" });
  const timer = setTimeout(() => child.kill(), 60_000);
  let code: number;
  try { code = await child.exited; } finally { clearTimeout(timer); }
  if (code !== 0) throw new Error(`Candidate lock generation failed with exit ${code}`);
  const bytes = await readFile(join(directory, "bun.lock"), "utf8"), next = parseLock(bytes);
  for (const [path, value] of Object.entries(previous.workspaces)) {
    if (!isDeepStrictEqual(value, next.workspaces[path])) throw new Error(`Existing workspace changed: ${path}`);
  }
  for (const [name, value] of Object.entries(previous.packages)) {
    if (!isDeepStrictEqual(value, next.packages[name])) throw new Error(`Existing dependency resolution changed: ${name}`);
  }
  const pinned = JSON.parse(await readFile(join(STAGED, "verification/hpke/package-lock.json"), "utf8")) as { packages: Record<string, { version?: string }> };
  const allowed = new Set(["@soverain/trust-core", "@soverain/chromatic"]);
  for (const [path, value] of Object.entries(pinned.packages)) {
    if (!path.startsWith("node_modules/")) continue;
    const name = path.slice("node_modules/".length);
    allowed.add(name);
    if (next.packages[name]?.[0] !== `${name}@${value.version}`) throw new Error(`Dependency differs from verified HPKE version: ${name}`);
  }
  for (const name of Object.keys(next.packages)) if (!(name in previous.packages) && !allowed.has(name)) throw new Error(`Unexpected new dependency: ${name}`);
  const parent = await realpath(STAGED), rel = relative(await realpath(ROOT), parent);
  if (isAbsolute(rel) || rel === ".." || rel.startsWith("../")) throw new Error("Staged lock output escapes the repository");
  const output = resolve(parent, "bun.lock");
  try { await writeFile(output, bytes, { flag: "wx" }); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST" || await readFile(output, "utf8") !== bytes) throw error;
  }
  console.log(JSON.stringify({ stagedLock: output, existingResolutionsUnchanged: true, verifiedHpkeVersions: true }));
} finally { await rm(directory, { recursive: true, force: true }); }
