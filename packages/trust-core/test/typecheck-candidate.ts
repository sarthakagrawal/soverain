import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { HPKE } from "./candidate-environment.ts";

/** {<Check staged public exports against canonical implementation without applying protected bytes. The disposable wrappers are verification inputs only. ^contract ^candidate-verification>} */
const root = resolve(import.meta.dir, "../../.."), directory = await mkdtemp(join(tmpdir(), "trust-candidate-types-"));
try {
  await writeFile(join(directory, "package.json"), '{"type":"module"}');
  const paths: Record<string, string[]> = {};
  for (const name of ["trust-core", "chromatic"]) {
    const source = await readFile(resolve(root, `fleet/type-change-candidates/staging/sovereign-mesh/packages/${name}/src/index.ts`), "utf8");
    const wrapper = join(directory, `${name}.ts`);
    await writeFile(wrapper, source.replace(/from "(\.[^"]+)"/g, (_, path: string) => `from ${JSON.stringify(resolve(root, `packages/${name}/src`, path))}`));
    paths[`@soverain/${name}`] = [wrapper];
  }
  for (const [name, additions] of [["harkness-core", "export * from"], ["renown-index", "export { indexDocumentInputs, type DocumentIndexInput } from"]] as const) {
    const wrapper = join(directory, `${name}.ts`), module = name === "harkness-core" ? "mesh-resource" : "indexer";
    await writeFile(wrapper, `export * from ${JSON.stringify(resolve(root, `packages/${name}/src/index.ts`))}; ${additions} ${JSON.stringify(resolve(root, `packages/${name}/src/${module}.ts`))};`);
    paths[`@soverain/${name}`] = [wrapper];
  }
  paths["hpke-js"] = [resolve(HPKE, "esm/mod.d.ts")];
  const config = join(directory, "tsconfig.json");
  await writeFile(config, JSON.stringify({ compilerOptions: { target: "ES2023", module: "NodeNext", moduleResolution: "NodeNext", strict: true, noUncheckedIndexedAccess: true, exactOptionalPropertyTypes: true, skipLibCheck: true, noEmit: true, allowImportingTsExtensions: true, types: ["node", "bun"], typeRoots: [resolve(root, "node_modules/@types")], paths }, include: [resolve(root, "packages/trust-core/src/**/*.ts"), resolve(root, "packages/trust-core/test/*candidate*.ts"), resolve(root, "packages/trust-core/test/candidate-environment.ts"), resolve(root, "packages/chromatic/src/**/*.ts"), ...Object.values(paths).flat().filter(path => path.endsWith(".ts") && !path.endsWith(".d.ts"))] }));
  const result = Bun.spawn([resolve(root, "node_modules/.bin/tsc"), "-p", config], { cwd: root, stdout: "inherit", stderr: "inherit" });
  process.exitCode = await result.exited;
} finally { await rm(directory, { recursive: true, force: true }); }
