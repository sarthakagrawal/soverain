import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { ROOT, DEPENDENCIES } from "./standalone-environment.ts";

const directory = resolve(ROOT, ".soverain-dev/standalone-trust/typecheck"); await mkdir(directory, { recursive: true });
const config = resolve(directory, "tsconfig.json");
const paths: Record<string, string[]> = {
  "canonicalize": [resolve(DEPENDENCIES, "canonicalize/lib/canonicalize.d.ts")],
  "libsodium-wrappers": [resolve(DEPENDENCIES, "libsodium-wrappers/dist/modules/libsodium-wrappers.d.ts")],
  "hpke-js": [resolve(DEPENDENCIES, "hpke-js/esm/mod.d.ts")],
  "@soverain/renown-core": [resolve(ROOT, "packages/renown-core/src/index.ts")],
};
await writeFile(config, JSON.stringify({ compilerOptions: { target: "ES2023", lib: ["ESNext"], module: "NodeNext", moduleResolution: "NodeNext", strict: true, noUncheckedIndexedAccess: true, exactOptionalPropertyTypes: true, skipLibCheck: true, noEmit: !process.argv.includes("--emit"), declaration: process.argv.includes("--emit"), emitDeclarationOnly: process.argv.includes("--emit"), rootDir: ROOT, outDir: resolve(ROOT, ".soverain-dev/standalone-trust/artifact/types"), allowImportingTsExtensions: true, types: ["node", "bun"], typeRoots: [resolve(ROOT, "node_modules/@types")], paths }, include: [resolve(ROOT, "packages/trust-core/src/protocol-*.ts"), resolve(ROOT, "packages/trust-core/src/standalone-*.ts")] }, null, 2));
const result = Bun.spawn([resolve(ROOT, "node_modules/.bin/tsc"), "-p", config], { cwd: ROOT, stdout: "inherit", stderr: "inherit" }); process.exitCode = await result.exited;
