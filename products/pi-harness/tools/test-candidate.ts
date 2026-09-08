import { resolve } from "node:path";
import { candidatePlugin } from "../test/candidate-preload.js";

/** {<Staged export assembly is test evidence only. The output cannot supply Fleet activation or compatibility receipts. ^constraint ^candidate>} */
const root = resolve(import.meta.dir, "../../..");
const tests = [...new Bun.Glob("products/pi-harness/test/*.test.ts").scanSync({ cwd: root })];
const output = resolve(root, ".soverain-dev/pi-candidate-tests");
const built = await Bun.build({ entrypoints: tests.map(path => resolve(root, path)), target: "bun", outdir: output, plugins: [candidatePlugin], sourcemap: "external" });
if (!built.success) { for (const log of built.logs) process.stderr.write(`${log}\n`); process.exit(1); }
const child = Bun.spawn([process.execPath, "test", ...built.outputs.filter(file => file.path.endsWith(".js")).map(file => file.path)], { cwd: root, stdout: "inherit", stderr: "inherit" });
const status = await child.exited;
if (status !== 0) process.exit(status);
const applications = await Bun.build({ entrypoints: ["cli", "server", "worker", "probe"].map(name => resolve(root, `products/pi-harness/src/${name}.ts`)), target: "bun", outdir: resolve(output, "lib"), plugins: [candidatePlugin], sourcemap: "external" });
if (!applications.success) { applications.logs.forEach(log => process.stderr.write(`${log}\n`)); process.exit(1); }
const smoke = Bun.spawn([process.execPath, resolve(output, "lib/cli.js"), "--help"], { stdout: "inherit", stderr: "inherit" });
process.exit(await smoke.exited);
