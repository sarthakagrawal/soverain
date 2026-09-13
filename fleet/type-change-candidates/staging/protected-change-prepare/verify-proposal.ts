import ts from "typescript";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { tmpdir } from "node:os";

/** {<Verify proposed controller bytes through an in-memory compiler view and disposable synthetic Git fixtures. The live controller and real authority worktree are never modified or prepared. Test Git configuration excludes human signing credentials and hooks. ^contract ^proposal-verification ^candidate-preparation>} */
const staged = import.meta.dir, root = resolve(staged, "../../../..");
const paths = ["fleet/src/protected-change.ts", "fleet/test/protected-change.test.ts"];
const overrides = new Map(paths.map(path => [join(root, path), readFileSync(join(staged, path), "utf8")]));
const config = ts.readConfigFile(join(root, "fleet/tsconfig.json"), ts.sys.readFile);
if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, "\n"));
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, join(root, "fleet"));
const host = ts.createCompilerHost(parsed.options), originalRead = host.readFile;
host.readFile = path => overrides.get(resolve(path)) ?? originalRead(path);
const program = ts.createProgram(paths.map(path => join(root, path)), parsed.options, host);
const diagnostics = [...parsed.errors, ...ts.getPreEmitDiagnostics(program)];
const cli = ts.createSourceFile("cli.ts", readFileSync(join(staged, "fleet/src/cli.ts"), "utf8"), ts.ScriptTarget.Latest, true);
diagnostics.push(...(cli as typeof cli & { parseDiagnostics: ts.Diagnostic[] }).parseDiagnostics);
if (diagnostics.length) throw new Error(ts.formatDiagnostics(diagnostics, { getCanonicalFileName: path => path, getCurrentDirectory: () => root, getNewLine: () => "\n" }));

const directory = await mkdtemp(join(tmpdir(), "protected-preparation-review-"));
try {
  const built = await Bun.build({
    entrypoints: [join(staged, "fleet/test/protected-change.test.ts")],
    target: "bun",
    plugins: [{ name: "proposed-controller", setup(build) {
      build.onResolve({ filter: /^\./ }, args => {
        const path = resolve(args.resolveDir, args.path);
        if (!path.startsWith(staged + "/") || existsSync(path)) return undefined;
        const original = join(root, relative(staged, path));
        return existsSync(original) ? { path: original } : undefined;
      });
    } }],
  });
  if (!built.success || built.outputs.length !== 1) throw new AggregateError(built.logs, "Cannot compile proposed controller tests");
  const testPath = join(directory, "protected-preparation.test.js");
  await writeFile(testPath, await built.outputs[0]!.text());
  const child = Bun.spawn([process.execPath, "test", testPath], {
    cwd: directory,
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
    stdout: "inherit", stderr: "inherit",
  });
  process.exitCode = await child.exited;
} finally { await rm(directory, { recursive: true, force: true }); }
