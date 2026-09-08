import { lstatSync, realpathSync } from "node:fs";
import { resolve } from "node:path";

/** {<Artifact verification executes its bundled acceptance tests and CLI. It supplies compatibility evidence; native escape acceptance is a distinct mandatory controller gate. ^contract ^evidence>} */
const artifact = realpathSync(process.argv[2] ?? "");
const runtime = resolve(artifact, "bin/bun");
if (!lstatSync(runtime).isFile()) throw new Error("artifact Bun runtime missing");
const tests = [...new Bun.Glob("test/*.test.js").scanSync({ cwd: artifact })];
if (tests.length === 0) throw new Error("artifact acceptance tests missing");
for (const args of [["test", ...tests.map(path => resolve(artifact, path))], [resolve(artifact, "lib/cli.js"), "--help"]]) {
  const child = Bun.spawn([runtime, ...args], { stdout: "inherit", stderr: "inherit", env: { PATH: process.env["PATH"] ?? "/usr/bin:/bin" } });
  if (await child.exited !== 0) process.exit(1);
}
