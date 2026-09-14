import { mkdir, readFile, writeFile, realpath } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { ROOT, HPKE, STAGED } from "./candidate-environment.ts";

const destination = resolve(ROOT, ".soverain-dev/sovereign-mesh-hpke");
if (HPKE !== resolve(destination, "node_modules/hpke-js")) throw new Error("Use the explicitly configured HPKE installation or omit TRUST_HPKE_ROOT to prepare the locked dependency.");
const parent = dirname(destination); await mkdir(parent, { recursive: true });
if (await realpath(parent) !== parent) throw new Error("Candidate dependency cache escapes the canonical workspace.");
await mkdir(destination, { recursive: true }); if (await realpath(destination) !== destination) throw new Error("Candidate dependency cache is a symlink.");
for (const name of ["package.json", "package-lock.json"]) {
  const source = await readFile(resolve(STAGED, "verification/hpke", name), "utf8"), target = resolve(destination, name);
  try { if (await readFile(target, "utf8") !== source) throw new Error(`Preserve pre-existing candidate dependency file: ${name}`); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; await writeFile(target, source, { flag: "wx" }); }
}
const cache = resolve(process.env.TRUST_NPM_CACHE ?? resolve(ROOT, ".soverain-dev/mesh-npm-cache"));
await mkdir(cache, { recursive: true }); if (await realpath(cache) !== cache) throw new Error("Candidate dependency cache is a symlink.");
const installation = Bun.spawn(["npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund", ...(process.argv.includes("--offline") ? ["--offline"] : []), "--cache", cache], { cwd: destination, stdout: "inherit", stderr: "inherit" });
if (await installation.exited !== 0) throw new Error("Locked HPKE dependency preparation failed.");
