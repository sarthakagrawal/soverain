import { execFileSync } from "node:child_process";
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import type { ControllerConfig, HarnessConfig } from "../src/config.js";
import { readConfiguration } from "../src/config.js";
import { renown, sha256 } from "../src/renown.js";
import type { RuntimeFile } from "../src/native.js";

interface DeploymentRequest {
  readonly model: string;
  readonly signer: string;
  readonly mac: HarnessConfig["admission"];
  readonly linux: HarnessConfig["admission"];
}

/** {<Run on the canonical Linux candidate after artifact construction. These unsigned configuration bytes inventory actual runtime inodes and library digests. They require separate host review and installation; this command never installs, activates or signs them. ^contract ^approval>} */
const root = realpathSync(process.env["SOVERAIN2_ROOT"] ?? "");
if (process.platform !== "linux") throw new Error("native deployment drafting requires Linux library inventory");
const request = readConfiguration<DeploymentRequest>(process.argv[2] ?? "");
const output = resolve(process.argv[3] ?? join(root, ".soverain-dev/pi-deployment-review"));
if (!output.startsWith(`${root}/.soverain-dev/`)) throw new Error("deployment drafts stay under canonical ignored staging");
let cursor = root;
for (const component of output.slice(root.length + 1).split("/")) {
  cursor = join(cursor, component);
  try { if (lstatSync(cursor).isSymbolicLink()) throw new Error("deployment staging symlink refused"); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; mkdirSync(cursor); }
}
const artifact = realpathSync(request.linux.artifact);
if (!artifact.startsWith(`${root}/`) || realpathSync(request.linux.root) !== root) throw new Error("artifact and Linux admission must use this canonical candidate");
const runtime = join(artifact, "bin/node");
const loaderOutput = execFileSync("/usr/bin/ldd", [runtime], { encoding: "utf8", timeout: 5000 });
if (loaderOutput.includes("not found")) throw new Error("runtime has unresolved shared libraries");
const libraries = [...new Set([...loaderOutput.matchAll(/(?:=>\s+)?(\/[^\s()]+)/g)].map(match => realpathSync(match[1]!)))];
const files: RuntimeFile[] = [
  [runtime, "runtime/bin/node"], [join(artifact, "lib/worker.js"), "runtime/worker.js"], [join(artifact, "lib/probe.js"), "runtime/probe.js"], [join(artifact, "lib/openssl.cnf"), "runtime/openssl.cnf"],
  ...libraries.map((path, index) => [path, `runtime/lib/${index}-${basename(path)}`]),
].map(([source, path]) => {
  const resolved = realpathSync(source!); const stat = lstatSync(resolved);
  if (!stat.isFile() || (stat.mode & 0o022)) throw new Error("runtime input must be an immutable regular file");
  return { source: resolved, path: path!, digest: sha256(readFileSync(resolved)) };
});
for (const binary of ["harkd", "launcher"]) if (!lstatSync(join(artifact, "bin", binary)).isFile()) throw new Error("native artifact binaries missing");
const controller: ControllerConfig = {
  candidateRoot: "/srv/soverain-candidates", stateRoot: "/var/lib/soverain-pi", scopeRoot: "/etc/soverain-pi/scopes", allowedSigners: join(root, "fleet/config/allowed_signers"), signer: request.signer, reversePort: 18734, admission: request.linux, modelApiKeyFile: "/etc/soverain-pi/lm-studio.key",
  native: { runtime: { harkd: join(artifact, "bin/harkd"), launcher: join(artifact, "bin/launcher"), unshare: "/usr/bin/unshare", user: "soverain-agent", temporaryDirectory: "/var/lib/soverain-pi-runtime" }, files,
    worker: ["runtime/bin/node", "--openssl-config=runtime/openssl.cnf", "runtime/worker.js"], checks: { "native-escape": ["runtime/bin/node", "--openssl-config=runtime/openssl.cnf", "runtime/probe.js"], fixture: ["runtime/bin/node", "--openssl-config=runtime/openssl.cnf", "source/products/pi-harness/fixtures/check.ts"] } },
};
const mac: HarnessConfig = { sshHost: "soverain-hetzner", localPort: 1234, reversePort: 18734, model: request.model, admission: request.mac,
  remoteCommand: [join(artifact, "bin/bun"), join(artifact, "lib/server.js"), "/etc/soverain-pi/controller.rn"] };
for (const [name, value] of [["controller", controller], ["mac", mac]] as const) writeFileSync(join(output, `${name}.rn`), renown("Review these exact deployment settings before privileged installation. Admission still requires real paired Fleet receipts.", ["configuration", "draft", "approval"], value), { mode: 0o600, flag: "wx" });
const fixture = { name: "qwen-smoke", prompt: readFileSync(join(root, "products/pi-harness/fixtures/request.rn"), "utf8"), model: request.model,
  mac: { scope: "pi-smoke-mac", run: "pi-smoke-mac" }, hetzner: { scope: "pi-smoke-hetzner", run: "pi-smoke-hetzner" }, report: { scope: "pi-smoke-report", run: "pi-smoke-report" } };
writeFileSync(join(output, "experiment.rn"), renown("Execute the same local-model fixture in both placements and publish the report through Writ.", ["experiment", "draft"], fixture), { flag: "wx" });
process.stdout.write(renown("Unsigned deployment review files were prepared.", ["evidence", "draft"], { output, files }));
