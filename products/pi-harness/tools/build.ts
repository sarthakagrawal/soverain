import { cpSync, mkdirSync, realpathSync, lstatSync, writeFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import type { BunPlugin } from "bun";

/** {<Fleet supplies the only Soverain source root. The build resolves package exports from that root and emits one coordinated artifact; no consumer-local stack revision is selectable. ^contract ^authority>} */
const root = realpathSync(process.env["SOVERAIN2_ROOT"] ?? "");
const product = resolve(root, "products/pi-harness");
const output = resolve(process.argv[2] ?? resolve(root, ".soverain-dev/pi-artifact"));
if (!output.startsWith(`${root}/.soverain-dev/`) && !output.startsWith(`${root}/fleet/.local/`)) throw new Error("build output must remain in canonical ignored artifact staging");
let cursor = root;
for (const part of output.slice(root.length + 1).split("/")) {
  cursor = resolve(cursor, part);
  try { if (lstatSync(cursor).isSymbolicLink()) throw new Error("artifact staging symlink refused"); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; mkdirSync(cursor); }
}
if (readdirSync(output).length) throw new Error("artifact output must be a new empty directory");
const canonical: BunPlugin = { name: "fleet-canonical-exports", setup(build) {
  build.onResolve({ filter: /^@soverain\// }, args => {
    const path = realpathSync(Bun.resolveSync(args.path, root));
    if (!path.startsWith(`${root}/packages/`)) throw new Error("Soverain export escaped canonical packages");
    return { path };
  });
} };
const result = await Bun.build({ entrypoints: ["cli", "server"].map(name => resolve(product, `src/${name}.ts`)), target: "bun", outdir: resolve(output, "lib"), plugins: [canonical], sourcemap: "external" });
if (!result.success) { result.logs.forEach(log => process.stderr.write(`${log}\n`)); process.exit(1); }
// {<The contained worker and canary use Node 24 with the same PiEngine source. Bun remains the trusted controller and terminal runtime; no additional host reads are granted to accommodate Bun startup. ^decision ^native-runtime>}
const worker = await Bun.build({ entrypoints: ["worker", "probe"].map(name => resolve(product, `src/${name}.ts`)), target: "node", naming: "[name].[ext]", outdir: resolve(output, "lib"), plugins: [canonical], sourcemap: "external" });
if (!worker.success) { worker.logs.forEach(log => process.stderr.write(`${log}\n`)); process.exit(1); }
cpSync(resolve(product, "runtime/openssl.cnf"), resolve(output, "lib/openssl.cnf"));
const tests = [...new Bun.Glob("test/*.test.ts").scanSync({ cwd: product })];
const acceptance = await Bun.build({ entrypoints: tests.map(path => resolve(product, path)), target: "bun", outdir: resolve(output, "test"), plugins: [canonical], sourcemap: "external" });
if (!acceptance.success) { acceptance.logs.forEach(log => process.stderr.write(`${log}\n`)); process.exit(1); }
mkdirSync(resolve(output, "bin"), { recursive: true }); cpSync(process.execPath, resolve(output, "bin/bun"));
writeFileSync(resolve(output, "bin/svrn-pi"), '#!/bin/sh\n# {<The terminal uses this coordinated artifact runtime. ^contract>}\nsvrn_pi_bin="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"\nexec "$svrn_pi_bin/bun" "$svrn_pi_bin/../lib/cli.js" "$@"\n', { mode: 0o755 });
if (process.platform === "linux") {
  const node = realpathSync(execFileSync("node", ["-p", "process.execPath"], { encoding: "utf8" }).trim());
  const version = execFileSync(node, ["--version"], { encoding: "utf8" }).trim();
  if (!/^v24\./.test(version)) throw new Error("native Pi worker requires the verified Node 24 runtime family");
  cpSync(node, resolve(output, "bin/node"));
  for (const crate of ["harkd", "launcher"]) {
    const target = resolve(root, `.soverain-dev/pi-native-build/${crate}`);
    execFileSync("cargo", ["build", "--locked", "--release", "--manifest-path", resolve(root, `packages/harkness-native/native/${crate}/Cargo.toml`), "--target-dir", target], { cwd: root, stdio: "inherit" });
    cpSync(resolve(target, "release", crate), resolve(output, "bin", crate));
  }
}
execFileSync(process.execPath, [resolve(root, "fleet/src/pi-package.ts")], { input: JSON.stringify({ root, artifact: output, platform: process.platform }), env: { ...process.env, SOVERAIN2_ROOT: root }, stdio: ["pipe", "pipe", "inherit"] });
process.stdout.write(`${output}\n`);
