import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { candidatePlugin } from "./candidate-environment.ts";

/** {<Build a disposable canonical candidate test artifact. Export augmentation and the pinned HPKE dependency exist only in this verification artifact; no protected roots or consumer authorities are rewritten. ^contract ^candidate-verification>} */
const root = resolve(import.meta.dir, "../../.."), output = await mkdtemp(join(tmpdir(), "trust-candidate-tests-"));
const files = [...new Bun.Glob("packages/trust-core/test/*.test.ts").scanSync({ cwd: root })];
files.push("packages/harkness-core/test/mesh-resource.test.ts", "packages/renown-index/test/document-input.test.ts");
const selected = process.argv.slice(2).length ? files.filter(file => process.argv.slice(2).some(name => file.endsWith(`/${name}`))) : files;
if (!selected.length) throw new Error("No matching candidate tests");
try {
  const result = await Bun.build({ entrypoints: selected.map(file => resolve(root, file)), outdir: output, root, target: "bun", external: ["bun:test", "bun:sqlite"], plugins: [candidatePlugin] });
  if (!result.success) throw new AggregateError(result.logs, "Candidate test build failed");
  const test = Bun.spawn([process.execPath, "test", ...result.outputs.map(file => file.path)], { cwd: root, stdout: "inherit", stderr: "inherit" });
  process.exitCode = await test.exited;
} finally { await rm(output, { recursive: true, force: true }); }
