import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";

/** {<Validate the static packet without executing consumer code. ^contract>} */

type Check = { name: string; pass: boolean; actual: unknown; expected: unknown };
type Run = { status: number; stdout: string; stderr: string };

const repository = resolve(import.meta.dir, "../../../../..");
const publicRoot = resolve(repository, "reviews/clean-main/completion/resume-20260914/consumer-preparation");
const privateRoot = resolve(repository, ".soverain-dev/clean-main-completion/resume-20260914/consumer-preparation");
const inventoryPath = resolve(publicRoot, "consumer-preparation-inventory.json");
const externalPath = resolve(privateRoot, "external-state.json");
const outputPath = resolve(publicRoot, "consumer-preparation-validation.json");
const reportPath = resolve(publicRoot, "consumer-preparation-report.rn");
const briefPath = resolve(publicRoot, "source-migration-brief.rn");
const observationPath = resolve(repository, "portraits/observations/2026-09-14-1720-gpt-5-6-sol-consumer-preparation-r03c.rn");
const logPath = resolve(repository, "renown-agent-logs/2026-09-14-1720-gpt-5-6-sol-consumer-preparation-r03c.rn");
const aiRoot = "/Users/atlantic-01/dev/ai-skill-creation";
const mitaRoot = "/Users/atlantic-01/dev/mita";
const expectedHead = "52ad6ed060b60b123833e344356b45c25b39c578";
const checks: Check[] = [];

function sha256(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function inside(root: string, candidate: string): boolean {
  return candidate === root || candidate.startsWith(`${root}${sep}`);
}

function run(command: string, args: readonly string[], cwd = repository): Run {
  const result = spawnSync(command, [...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
    maxBuffer: 64 * 1024 * 1024,
  });
  return { status: result.status ?? 128, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

function git(root: string, args: readonly string[]): Run {
  return run("git", [
    "--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.external=", "-c", "diff.textconv=", "-C", root, ...args,
  ]);
}

function check(name: string, pass: boolean, actual: unknown, expected: unknown): void {
  checks.push({ name, pass, actual, expected });
}

function json(path: string): any {
  return JSON.parse(readFileSync(path, "utf8"));
}

function gitState(root: string): unknown {
  return {
    root,
    realRoot: realpathSync(root),
    head: git(root, ["rev-parse", "HEAD"]).stdout.trim(),
    branch: git(root, ["symbolic-ref", "--short", "HEAD"]).stdout.trim(),
    status: git(root, ["status", "--porcelain=v1", "--untracked-files=all"]).stdout.split("\n").filter(Boolean),
  };
}

function fileDependencyCount(root: string, paths: readonly string[]): { count: number; peers: number } {
  let count = 0;
  let peers = 0;
  function walk(value: unknown): void {
    if (typeof value === "string") {
      if (/^file:.*soverain2/u.test(value)) count++;
      return;
    }
    if (Array.isArray(value)) {
      for (const entry of value) walk(entry);
      return;
    }
    if (value === null || typeof value !== "object") return;
    for (const entry of Object.values(value)) walk(entry);
  }
  for (const path of paths) {
    const value = json(resolve(root, path));
    walk(value);
    peers += Object.keys(value.peerDependencies ?? {}).filter((name) => name.startsWith("@soverain/") && value.peerDependencies[name] === "*").length;
  }
  return { count, peers };
}

function copy(root: string, target: string, paths: readonly string[]): void {
  for (const path of paths) {
    const destination = resolve(target, path);
    if (!inside(target, destination)) throw new Error(`fixture-escape:${destination}`);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(resolve(root, path), destination);
  }
}

function apply(root: string, patchPath: string): Run {
  return run("patch", ["-E", "-p1", "-i", patchPath], root);
}

const inventoryBytes = readFileSync(inventoryPath);
const inventory = JSON.parse(inventoryBytes.toString("utf8"));
const externalBytes = readFileSync(externalPath);
const external = JSON.parse(externalBytes.toString("utf8"));
check("repository", realpathSync(repository) === "/Users/atlantic-01/dev/soverain2/.worktrees/clean-main", realpathSync(repository), "/Users/atlantic-01/dev/soverain2/.worktrees/clean-main");
check("head", git(repository, ["rev-parse", "HEAD"]).stdout.trim() === expectedHead, git(repository, ["rev-parse", "HEAD"]).stdout.trim(), expectedHead);
check("inventory-schema", inventory.schema === "soverain/consumer-preparation-inventory@1", inventory.schema, "soverain/consumer-preparation-inventory@1");
check("external-schema", external.schema === "soverain/consumer-preparation-external-state@1", external.schema, "soverain/consumer-preparation-external-state@1");
check("external-binding", sha256(externalBytes) === inventory.sources.externalState.sha256, sha256(externalBytes), inventory.sources.externalState.sha256);

const scope = git(repository, ["show", `${expectedHead}:scopes/clean-main/consumer-compatibility-preparation-20260914.rn`]);
check("scope-read", scope.status === 0, scope.status, 0);
check("scope-digest", sha256(scope.stdout) === inventory.sources.scope.sha256, sha256(scope.stdout), inventory.sources.scope.sha256);
for (const key of ["compatibilitySnapshot", "linuxRoute"] as const) {
  const source = inventory.sources[key];
  check(`${key}-digest`, sha256(readFileSync(resolve(repository, source.path))) === source.sha256, sha256(readFileSync(resolve(repository, source.path))), source.sha256);
}

check("ai-state", JSON.stringify(gitState(aiRoot)) === JSON.stringify(inventory.consumers.aiSkillCreation.state), gitState(aiRoot), inventory.consumers.aiSkillCreation.state);
check("mita-state", JSON.stringify(gitState(mitaRoot)) === JSON.stringify(inventory.consumers.mita.state), gitState(mitaRoot), inventory.consumers.mita.state);

for (const [consumer, root] of [["aiSkillCreation", aiRoot], ["mita", mitaRoot]] as const) {
  for (const file of inventory.consumers[consumer].preimages) {
    const bytes = readFileSync(resolve(root, file.path));
    const index = git(root, ["ls-files", "-s", "--", file.path]).stdout.trim();
    const head = git(root, ["show", `HEAD:${file.path}`]).stdout;
    check(`${consumer}:${file.path}:sha256`, sha256(bytes) === file.sha256, sha256(bytes), file.sha256);
    check(`${consumer}:${file.path}:index`, index.startsWith(`${file.mode} ${file.blobOid} 0\t`), index, `${file.mode} ${file.blobOid} 0`);
    check(`${consumer}:${file.path}:head`, Buffer.from(head).equals(bytes), sha256(head), file.sha256);
    const copied = resolve(privateRoot, "preimages", consumer === "aiSkillCreation" ? "ai-skill-creation" : "mita", file.path);
    check(`${consumer}:${file.path}:copy`, sha256(readFileSync(copied)) === file.sha256, sha256(readFileSync(copied)), file.sha256);
  }
}

check("ai-pin-count", inventory.consumers.aiSkillCreation.findings.pinnedExportCount === 7, inventory.consumers.aiSkillCreation.findings.pinnedExportCount, 7);
check("ai-drift-count", inventory.consumers.aiSkillCreation.findings.currentExportDigestMismatchCount === 7, inventory.consumers.aiSkillCreation.findings.currentExportDigestMismatchCount, 7);
check("mita-file-dependencies", inventory.consumers.mita.findings.fileDependencyCount === 25, inventory.consumers.mita.findings.fileDependencyCount, 25);
check("mita-lock-references", inventory.consumers.mita.findings.lockReferenceLineCount === 66, inventory.consumers.mita.findings.lockReferenceLineCount, 66);
check("mita-product-references", inventory.consumers.mita.findings.productReferenceLineCount === 21 && inventory.consumers.mita.findings.productReferencePathCount === 10, [inventory.consumers.mita.findings.productReferenceLineCount, inventory.consumers.mita.findings.productReferencePathCount], [21, 10]);
check("mita-materialized-modules", inventory.consumers.mita.materializedModules.length === 8 && inventory.consumers.mita.materializedModules.every((row: any) => row.resolvedInsideMita && !row.resolvedInsideSoverain2Root && !row.sameDirectoryIdentity && row.manifestBytesMatch), inventory.consumers.mita.materializedModules, "8-copied-package-roots");
check("mita-local-type-replica", inventory.consumers.mita.findings.localCanonicalTypeReplicaStatus === "not-demonstrated" && inventory.consumers.mita.findings.localTypeBoundaryEvidence.canonicalSearchStatus === 1 && inventory.consumers.mita.findings.localTypeBoundaryEvidence.canonicalSearchRows.length === 0, inventory.consumers.mita.findings.localTypeBoundaryEvidence, "complete-canonical-package-search-no-match");

const aiPatchPath = resolve(repository, inventory.consumers.aiSkillCreation.candidate.patch.path);
const mitaPatchPath = resolve(repository, inventory.consumers.mita.candidate.patch.path);
check("ai-patch-digest", sha256(readFileSync(aiPatchPath)) === inventory.consumers.aiSkillCreation.candidate.patch.sha256, sha256(readFileSync(aiPatchPath)), inventory.consumers.aiSkillCreation.candidate.patch.sha256);
check("mita-patch-digest", sha256(readFileSync(mitaPatchPath)) === inventory.consumers.mita.candidate.patch.sha256, sha256(readFileSync(mitaPatchPath)), inventory.consumers.mita.candidate.patch.sha256);
check("fragment-applicability", !inventory.repairBrief.aiSkillCreation.fragmentApplicable && !inventory.repairBrief.mita.fragmentApplicable, [inventory.repairBrief.aiSkillCreation.fragmentApplicable, inventory.repairBrief.mita.fragmentApplicable], [false, false]);

const validationFixture = mkdtempSync(resolve(privateRoot, "validation-"));
const aiFixture = resolve(validationFixture, "ai-skill-creation");
const mitaFixture = resolve(validationFixture, "mita");
mkdirSync(aiFixture, { recursive: true });
mkdirSync(mitaFixture, { recursive: true });
copy(aiRoot, aiFixture, ["soverain.lock.json"]);
copy(mitaRoot, mitaFixture, ["bun.lock", "package.json", "packages/memore-prototype/package.json", "packages/renown-bridge/package.json"]);
const aiApply = apply(aiFixture, aiPatchPath);
const mitaApply = apply(mitaFixture, mitaPatchPath);
check("ai-fixture-apply", aiApply.status === 0 && !existsSync(resolve(aiFixture, "soverain.lock.json")), { status: aiApply.status, stderr: aiApply.stderr }, "applied-lock-absent");
const candidateDependencies = fileDependencyCount(mitaFixture, ["package.json", "packages/memore-prototype/package.json", "packages/renown-bridge/package.json"]);
check("mita-fixture-apply", mitaApply.status === 0 && !existsSync(resolve(mitaFixture, "bun.lock")), { status: mitaApply.status, stderr: mitaApply.stderr }, "applied-lock-absent");
check("mita-candidate-declarations", candidateDependencies.count === 0 && candidateDependencies.peers === 18, candidateDependencies, { count: 0, peers: 18 });

const dependencyPreparer = readFileSync(resolve(repository, "fleet/linux/podman/prepare-dependencies.sh"), "utf8");
check("fleet-resolver-prerequisite", dependencyPreparer.includes("bun install --ignore-scripts --frozen-lockfile") && !dependencyPreparer.includes("SOVERAIN2_ROOT"), sha256(dependencyPreparer), "frozen-install-without-SOVERAIN2_ROOT-binding");
check("renown-rnd-boundary", readFileSync(resolve(repository, "packages/renown-rnd/src/index.ts"), "utf8").includes('from "../../renown-core/src/index.ts"'), true, true);
check("renown-lsp-root-export", readFileSync(resolve(repository, "packages/renown-lsp/src/index.ts"), "utf8").includes("startLspServer,"), true, true);

const prose = [reportPath, briefPath, observationPath, logPath];
const units = run("bun", ["run", "packages/dialectic-core/src/cli.ts", "units", ...prose, "--json"]);
const unitRows = units.status === 0 ? JSON.parse(units.stdout) : [];
check("renown-units", units.status === 0 && unitRows.length === 4 && unitRows.every((row: any) => row.ok && row.maxUnits <= 15), unitRows.map((row: any) => ({ file: row.file, ok: row.ok, maxUnits: row.maxUnits })), "4-files-ok-max-15");
const syntax = prose.map((path) => {
  const result = run("bun", ["run", "packages/renown-core/src/cli.ts", "check", path, "--json"]);
  return { path, status: result.status, result: result.status === 0 ? JSON.parse(result.stdout) : { stderr: result.stderr } };
});
check("renown-syntax", syntax.every((row) => row.status === 0 && row.result.ok), syntax, "4-files-clean");
const attestation = run("bun", ["run", "fleet/src/cli.ts", "attest", observationPath, "--sources", resolve(repository, "scopes/clean-main/consumer-compatibility-preparation-20260914.rn"), "--json"]);
const attestationValue = attestation.status === 0 ? JSON.parse(attestation.stdout) : { stderr: attestation.stderr };
check("quotation-attestation", attestation.status === 0 && attestationValue.ok && attestationValue.counts.attested === 1, attestationValue, "1-of-1-attested");

check("ai-state-stable", JSON.stringify(gitState(aiRoot)) === JSON.stringify(inventory.consumers.aiSkillCreation.state), gitState(aiRoot), inventory.consumers.aiSkillCreation.state);
check("mita-state-stable", JSON.stringify(gitState(mitaRoot)) === JSON.stringify(inventory.consumers.mita.state), gitState(mitaRoot), inventory.consumers.mita.state);
const failed = checks.filter((row) => !row.pass);
const artifacts = [
  "consumer-preparation-inventory.json",
  "consumer-preparation-report.rn",
  "source-migration-brief.rn",
  "ai-skill-creation-remove-authority-lock.patch",
  "mita-remove-file-authority.patch",
  "capture-consumer-preparation.ts",
  "validate-consumer-preparation.ts",
].map((path) => {
  const bytes = readFileSync(resolve(publicRoot, path));
  return { path: `reviews/clean-main/completion/resume-20260914/consumer-preparation/${path}`, sha256: sha256(bytes), bytes: bytes.byteLength, mode: (lstatSync(resolve(publicRoot, path)).mode & 0o111) === 0 ? "100644" : "100755" };
});
for (const path of [observationPath, logPath]) {
  const bytes = readFileSync(path);
  artifacts.push({ path: path.slice(repository.length + 1), sha256: sha256(bytes), bytes: bytes.byteLength, mode: "100644" });
}
const output = {
  schema: "soverain/consumer-preparation-validation@1",
  validatedAt: new Date().toISOString(),
  scopeCommit: expectedHead,
  ok: failed.length === 0,
  counts: { checks: checks.length, passed: checks.length - failed.length, failed: failed.length },
  checks,
  prose: {
    units: unitRows.map((row: any) => ({ file: row.file, ok: row.ok, maxUnits: row.maxUnits, limit: row.limit })),
    syntax,
    quotationAttestation: attestationValue,
  },
  artifacts,
  ignoredEvidence: { path: externalPath.slice(repository.length + 1), sha256: sha256(externalBytes), bytes: externalBytes.byteLength },
  execution: { consumerCommands: 0, consumerWrites: 0, externalGitMutations: 0, fixtureApplications: 2, compatibilityReceipt: false },
};
writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`, "utf8");
process.stdout.write(`${JSON.stringify({ ok: output.ok, counts: output.counts, output: outputPath.slice(repository.length + 1) }, null, 2)}\n`);
if (!output.ok) process.exitCode = 1;
