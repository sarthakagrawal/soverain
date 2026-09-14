import { createHash } from "node:crypto";
import { readFile, writeFile, stat, realpath } from "node:fs/promises";
import { resolve } from "node:path";
const root = await realpath(process.cwd()), stage = "fleet/type-change-candidates/staging/standalone-trust";
const revision = process.argv[2] ?? "1"; if (!/^[1-9][0-9]*$/.test(revision)) throw new Error("Invalid review revision");
const base = Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd: root }); if (base.exitCode !== 0) throw new Error("Cannot pin base");
const sha = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const names = new Set(["packages/trust-core/src/broker.ts", "packages/trust-core/protocol.rn", "packages/trust-core/integration.rn", "plans/PLAN_standalone-trust_20260910.rn", "fleet/type-change-proposals/standalone-trust.rn", `${stage}/packages/trust-core/package.json`, `${stage}/packages/trust-core/tsconfig.json`, `${stage}/specs/contracts/trust-standalone.rn`, `${stage}/third-party-lock.json`]);
for (const pattern of ["packages/trust-core/src/protocol-*.ts", "packages/trust-core/src/standalone-*.ts", "packages/trust-core/test/*standalone*.ts", "packages/trust-core/test/standalone*.py", "packages/trust-core/test/fixtures/standalone/*.json", "packages/trust-core/native/standalone*.py", "packages/trust-core/clients/python/*.py"]) for (const name of new Bun.Glob(pattern).scanSync({ cwd: root })) names.add(name);
const files = [];
for (const source of [...names].sort()) {
  const absolute = resolve(root, source); if (await realpath(absolute) !== absolute || !absolute.startsWith(root + "/")) throw new Error(`Escaped source: ${source}`);
  const info = await stat(absolute); if (!info.isFile()) throw new Error(`Not a regular file: ${source}`);
  const target = source.startsWith(`${stage}/packages/`) || source.startsWith(`${stage}/specs/`) ? source.slice(stage.length + 1) : source;
  files.push({ path: target, source, mode: info.mode & 0o111 ? "100755" : "100644", sha256: sha(await readFile(absolute)) });
}
const inputs = [];
for (const source of ["packages/trust-core/src/projection.ts", "packages/trust-core/src/address.ts", "packages/trust-core/src/validation.ts", "fleet/type-change-candidates/staging/sovereign-mesh/packages/trust-core/src/index.ts", "fleet/config/protected-surface.manifest.json"]) inputs.push({ source, sha256: sha(await readFile(resolve(root, source))) });
const prepared = { schema: "trust-prepared-review@1", revision: Number(revision), baseCommit: base.stdout.toString().trim(), files, inputs, protectedApplied: false, controllerReceipt: null };
const digest = sha(JSON.stringify(prepared)), inventory = { ...prepared, preparedDigest: digest };
await writeFile(resolve(root, stage, `inventory-${revision}.json`), JSON.stringify(inventory, null, 2) + "\n", { flag: "wx" }); process.stdout.write(JSON.stringify({ revision: Number(revision), files: files.length, preparedDigest: digest }) + "\n");
