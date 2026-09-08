import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";

/** {<Typechecking resolves the exact staged public surface in ignored test assembly. It never materializes a protected destination. ^constraint ^candidate>} */
const root = resolve(import.meta.dir, "../../..");
const temporary = resolve(root, ".soverain-dev/pi-typecheck"); mkdirSync(temporary, { recursive: true });
const paths: Record<string, string[]> = {};
for (const name of readdirSync(resolve(root, "packages"))) {
  const live = resolve(root, `packages/${name}/src/index.ts`);
  const staged = resolve(root, `fleet/type-change-candidates/staging/pi-harness/packages/${name}/src/index.ts`);
  if (existsSync(staged)) {
    const mirror = resolve(temporary, `${name}.ts`);
    writeFileSync(mirror, readFileSync(staged, "utf8").replaceAll(/from "\.\/([^"]+)\.js"/g, (_, path) => `from "${root}/packages/${name}/src/${path}.ts"`));
    paths[`@soverain/${name}`] = [mirror];
  } else if (existsSync(live)) paths[`@soverain/${name}`] = [live];
}
const config = resolve(temporary, "tsconfig.json");
writeFileSync(config, JSON.stringify({ compilerOptions: { target: "ES2023", module: "Preserve", moduleResolution: "Bundler", lib: ["ES2023", "DOM"], strict: true, noUncheckedIndexedAccess: true, exactOptionalPropertyTypes: true, skipLibCheck: true, allowImportingTsExtensions: true, noEmit: true, types: ["bun"], paths }, include: [resolve(root, "products/pi-harness/src/**/*.ts"), resolve(root, "products/pi-harness/test/*.ts"), resolve(root, "products/pi-harness/tools/*.ts"), resolve(root, "fleet/src/pi-admission.ts"), resolve(root, "fleet/src/pi-verify.ts")] }, null, 2));
const parsed = ts.getParsedCommandLineOfConfigFile(config, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: diagnostic => { throw new Error(String(diagnostic.messageText)); } });
if (!parsed) throw new Error("TypeScript candidate configuration failed");
const host = ts.createCompilerHost(parsed.options);
const readFile = host.readFile.bind(host);
host.readFile = path => {
  const staged = path.startsWith(`${root}/`) ? resolve(root, "fleet/type-change-candidates/staging/pi-harness", path.slice(root.length + 1)) : "";
  return staged && existsSync(staged) ? readFile(staged) : readFile(path);
};
const program = ts.createProgram(parsed.fileNames, parsed.options, host);
const diagnostics = ts.getPreEmitDiagnostics(program);
if (diagnostics.length) process.stderr.write(ts.formatDiagnosticsWithColorAndContext(diagnostics, { getCanonicalFileName: path => path, getCurrentDirectory: () => root, getNewLine: () => "\n" }));
process.exit(diagnostics.length ? 1 : 0);
