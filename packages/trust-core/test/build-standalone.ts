import { mkdir, chmod, writeFile, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { ROOT, standalonePlugin } from "./standalone-environment.ts";

const destination = resolve(ROOT, ".soverain-dev/standalone-trust/artifact"); await mkdir(destination, { recursive: true });
const entries = ["standalone-protocol", "standalone-service", "standalone-ipc", "standalone-renown", "standalone-cli", "standalone-linux", "standalone-client", "standalone-wholenest"];
const built = await Bun.build({ entrypoints: entries.map(name => resolve(ROOT, `packages/trust-core/src/${name}.ts`)), outdir: destination, target: "node", naming: "[name].mjs", plugins: [standalonePlugin] });
if (!built.success) throw new AggregateError(built.logs, "Standalone artifact build failed");
await writeFile(resolve(destination, "package.json"), JSON.stringify({ private: true, type: "module", exports: { "./protocol": "./standalone-protocol.mjs", "./service": "./standalone-service.mjs", "./ipc": "./standalone-ipc.mjs", "./renown": "./standalone-renown.mjs", "./linux": "./standalone-linux.mjs", "./client": "./standalone-client.mjs", "./wholenest": "./standalone-wholenest.mjs" } }, null, 2));
await chmod(resolve(destination, "standalone-cli.mjs"), 0o755);
process.stdout.write(`${destination}\n`);
