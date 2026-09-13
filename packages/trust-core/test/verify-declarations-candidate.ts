import ts from "typescript";
import { mkdtemp, readFile, access, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { resolve, join, relative, isAbsolute } from "node:path";
import { tmpdir } from "node:os";
import { ROOT, STAGED, HPKE } from "./candidate-environment.ts";

/** {<Emit and inspect the real declared package type entries through a compiler-only overlay. No protected source path is authored, no external consumer executes, and all emitted artifacts are disposable verification output. ^contract ^declaration-parity>} */
const directory = await mkdtemp(join(tmpdir(), "trust-declarations-"));
try {
  const names = ["trust-core", "chromatic", "harkness-core", "renown-index"], overrides = new Map<string, string>();
  const paths: Record<string, string[]> = { "hpke-js": [resolve(HPKE, "esm/mod.d.ts")] };
  for (const name of names) {
    const target = resolve(ROOT, `packages/${name}/src/index.ts`);
    overrides.set(target, readFileSync(resolve(STAGED, `packages/${name}/src/index.ts`), "utf8"));
    paths[`@soverain/${name}`] = [target];
  }
  const base = JSON.parse(await readFile(join(ROOT, "tsconfig.base.json"), "utf8"));
  for (const name of ["trust-core", "chromatic"]) {
  const packageRoot = resolve(ROOT, `packages/${name}`), config = JSON.parse(await readFile(resolve(STAGED, `packages/${name}/tsconfig.json`), "utf8"));
  const options = ts.convertCompilerOptionsFromJson({ ...base.compilerOptions, ...config.compilerOptions, typeRoots: [resolve(ROOT, "node_modules/@types")], paths, rootDir: resolve(packageRoot, config.compilerOptions.rootDir), outDir: resolve(directory, name, config.compilerOptions.outDir), tsBuildInfoFile: resolve(directory, name, "build.tsbuildinfo") }, ROOT);
  if (options.errors.length) throw new Error(ts.formatDiagnostics(options.errors, { getCanonicalFileName: path => path, getCurrentDirectory: () => ROOT, getNewLine: () => "\n" }));
  const host = ts.createCompilerHost(options.options), originalRead = host.readFile, originalExists = host.fileExists, originalWrite = host.writeFile;
  host.fileExists = path => overrides.has(resolve(path)) || originalExists(path);
  host.readFile = path => overrides.get(resolve(path)) ?? originalRead(path);
  host.writeFile = (path, data, bom, onError, sourceFiles) => {
    const rel = relative(directory, path);
    if (isAbsolute(rel) || rel === ".." || rel.startsWith("../")) throw new Error("TRUST_DECLARATION_OUTPUT_ESCAPE");
    originalWrite(path, data, bom, onError, sourceFiles);
  };
  const roots = [...new Set([...ts.sys.readDirectory(resolve(packageRoot, "src"), [".ts"]), resolve(packageRoot, "src/index.ts")])];
  const program = ts.createProgram(roots, options.options, host);
  const emitted = program.emit(), errors = [...ts.getPreEmitDiagnostics(program), ...emitted.diagnostics];
  if (errors.length || emitted.emitSkipped) throw new Error(ts.formatDiagnostics(errors, { getCanonicalFileName: path => path, getCurrentDirectory: () => ROOT, getNewLine: () => "\n" }) || "Declaration emission skipped");
    const manifest = JSON.parse(await readFile(resolve(STAGED, `packages/${name}/package.json`), "utf8"));
    await access(resolve(directory, name, manifest.exports["."].types));
  }
  process.stdout.write(JSON.stringify({ declarationEmission: true, declaredTypeEntries: ["@soverain/trust-core", "@soverain/chromatic"] }) + "\n");
} finally { await rm(directory, { recursive: true, force: true }); }
