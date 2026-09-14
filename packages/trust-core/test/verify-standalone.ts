import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { ROOT, standalonePlugin } from "./standalone-environment.ts";

const output = resolve(ROOT, ".soverain-dev/standalone-trust/build"); await mkdir(output, { recursive: true });
const legacy = process.argv.includes("--legacy"), names = process.argv.slice(2).filter(name => name !== "--legacy"), selected = [...new Bun.Glob(legacy ? "packages/trust-core/test/*.test.ts" : "packages/trust-core/test/standalone*.test.ts").scanSync({ cwd: ROOT })].filter(file => (!legacy || !file.includes("/standalone")) && (!names.length || names.some(name => file.endsWith(name))));
if (!selected.length) throw new Error("No standalone tests matched");
if (selected.some(file => file.endsWith("standalone-cli.test.ts"))) await import("./build-standalone.ts");
const built = await Bun.build({ entrypoints: selected.map(file => resolve(ROOT, file)), outdir: output, root: ROOT, target: "bun", external: ["bun:test", "bun:sqlite"], plugins: [standalonePlugin] });
if (!built.success) throw new AggregateError(built.logs, "Standalone candidate build failed");
const result = Bun.spawn([process.execPath, "test", ...built.outputs.map(file => file.path)], { cwd: ROOT, stdout: "inherit", stderr: "inherit" }); process.exitCode = await result.exited;
