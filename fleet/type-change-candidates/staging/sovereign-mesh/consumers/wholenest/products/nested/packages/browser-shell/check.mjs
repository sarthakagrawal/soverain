import { readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

/** {<The browser's Trust types resolve through the public export of the Fleet-provided canonical authority. No consumer-local package copy, stack version pin, or source deep import is created. This check executes only in the approved Fleet Linux venue. ^contract ^canonical-package-resolution ^consumer-verification>} */
const directory = dirname(fileURLToPath(import.meta.url));
const authority = process.env.SOVERAIN2_ROOT?.trim();
if (!authority || !isAbsolute(authority)) throw new Error("SOVERAIN2_ROOT must identify the canonical Soverain authority.");
const root = realpathSync(authority);
if (JSON.parse(readFileSync(join(root, "package.json"), "utf8")).name !== "soverain2") {
  throw new Error("SOVERAIN2_ROOT does not identify Soverain2.");
}
const format = diagnostics => ts.formatDiagnosticsWithColorAndContext(diagnostics, {
  getCanonicalFileName: path => path,
  getCurrentDirectory: () => directory,
  getNewLine: () => "\n",
});
const config = ts.readConfigFile(join(directory, "tsconfig.json"), ts.sys.readFile);
if (config.error) throw new Error(format([config.error]));
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, directory);
if (parsed.errors.length) throw new Error(format(parsed.errors));
const resolved = ts.resolveModuleName("@soverain/trust-core", join(root, "package.json"), {
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  resolvePackageJsonExports: true,
}, ts.sys).resolvedModule;
if (!resolved || !resolved.resolvedFileName.endsWith(".d.ts")) {
  throw new Error("Build the approved @soverain/trust-core public type export in the canonical authority before checking Wholenest.");
}
const typeEntry = realpathSync(resolved.resolvedFileName);
const within = relative(root, typeEntry);
if (isAbsolute(within) || within === ".." || within.startsWith("../")) throw new Error("The Trust public type export escapes the canonical authority.");
const program = ts.createProgram({
  rootNames: parsed.fileNames,
  options: { ...parsed.options, noEmit: true, paths: { ...parsed.options.paths, "@soverain/trust-core": [typeEntry] } },
  projectReferences: parsed.projectReferences,
});
const diagnostics = ts.getPreEmitDiagnostics(program);
if (diagnostics.length) {
  process.stderr.write(format(diagnostics));
  process.exitCode = 1;
} else {
  process.stdout.write("Wholenest browser types match the canonical Trust public export.\n");
}
