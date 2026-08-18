import { spawnSync } from "node:child_process";
import { dirname, isAbsolute, resolve } from "node:path";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PRODUCT = fileURLToPath(new URL("..", import.meta.url));
const requestedOutput = process.argv[2];

if (requestedOutput === undefined || requestedOutput.length === 0) {
  throw new Error("usage: bun run scripts/package-vsix.ts <output.vsix>");
}

const output = isAbsolute(requestedOutput) ? requestedOutput : resolve(PRODUCT, requestedOutput);
mkdirSync(dirname(output), { recursive: true });

function run(args: readonly string[]): void {
  const result = spawnSync(process.execPath, args, {
    cwd: PRODUCT,
    stdio: "inherit",
    env: process.env,
  });
  if (result.error !== undefined) throw result.error;
  if (result.status !== 0) {
    throw new Error(`packaging command failed (${result.status ?? "signal"}): ${process.execPath} ${args.join(" ")}`);
  }
}

run(["run", "build"]);
run([
  "x",
  "vsce",
  "package",
  "--no-dependencies",
  "--allow-missing-repository",
  "--skip-license",
  "-o",
  output,
]);
