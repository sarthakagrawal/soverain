import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import type { ProtectedSurfaceManifest } from "../src/model.ts";
import { authorityPackageSet } from "../src/authority-packages.ts";
import {
  canonicalCandidateDigest,
  canonicalCandidateSourceDigest,
  buildExternalCandidateGate,
  finalizeProtectedChange,
  freezeProtectedChange,
  loadProtectedChangeManifest,
  prepareProtectedChange,
  verifyProtectedChange,
  type ProtectedChangeManifest,
} from "../src/protected-change.ts";
import { sha256, stableJson } from "../src/util.ts";

const roots: string[] = [];
setDefaultTimeout(30_000);

function run(root: string, command: string, args: readonly string[]): string {
  const result = spawnSync(command, [...args], { cwd: root, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed: ${result.stderr || result.stdout}`);
  return result.stdout.trim();
}

function fixture() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "soverain-protected-change-")));
  roots.push(root);
  mkdirSync(join(root, "fleet/config"), { recursive: true });
  mkdirSync(join(root, "fleet/type-change-proposals"), { recursive: true });
  mkdirSync(join(root, "packages/demo"), { recursive: true });
  mkdirSync(join(root, "specs/normative"), { recursive: true });
  writeFileSync(join(root, "README.md"), "before\n");
  writeFileSync(join(root, ".gitignore"), "fleet/.local/\n");
  writeFileSync(join(root, "fleet/type-change-proposals/demo.md"), "# Demo\n");
  writeFileSync(join(root, "specs/normative/renown-authority.json"), "{}\n");
  writeFileSync(join(root, "packages/demo/package.json"), stableJson({ name: "@soverain/demo", version: "1.0.0", exports: "./index.ts" }));
  writeFileSync(join(root, "packages/demo/index.ts"), "export const demo = true;\n");
  const protectedManifest: ProtectedSurfaceManifest = {
    schemaVersion: 2,
    humanRatified: true,
    authorityRoot: root,
    allowedSignersFile: "allowed_signers",
    requiredKeyType: "ssh-ed25519",
    protectedGlobs: ["README.md", "fleet/config/**", "fleet/protected-changes/**"],
    proposalRoot: "fleet/type-change-proposals",
    renownAuthorityRecord: "specs/normative/renown-authority.json",
    defaultReceiptGatedPaths: ["README.md", "specs/normative/renown-authority.json"],
    governancePaths: ["fleet/config/protected-surface.manifest.json", "fleet/src/protected-change.ts"],
    governanceGlobs: ["fleet/config/**", "fleet/src/protected-change.ts"],
    allowedGateIds: ["full-bun", "shore-linux", "impacted-consumers-linux"],
    explanation: "test",
  };
  writeFileSync(join(root, "fleet/config/protected-surface.manifest.json"), stableJson(protectedManifest));
  writeFileSync(join(root, "fleet/config/signer-policy.json"), stableJson({
    schemaVersion: 2,
    humanRatified: true,
    requiredKeyType: "ssh-ed25519",
    allowedSignersFile: "allowed_signers",
    allowedPrincipal: "soverain-human",
    agentSubmissionMayTouchProtectedSurface: true,
    agentProtectedRoute: "receipt-gated-exact-bytes",
    requireExactTreeReview: true,
    signatureNamespace: "soverain-protected-change",
    approvalMaxAgeSeconds: 604800,
    replayLedger: "fleet/.local/protected-changes/replay-ledger.json",
    governanceChangesRequireDirectHumanApproval: true,
    note: "test",
  }));
  run(root, "git", ["init"]);
  run(root, "git", ["config", "user.name", "Fleet Test"]);
  run(root, "git", ["config", "user.email", "fleet@example.invalid"]);
  run(root, "git", ["add", "."]);
  run(root, "git", ["commit", "-m", "base"]);
  const baseCommit = run(root, "git", ["rev-parse", "HEAD"]);
  writeFileSync(join(root, "README.md"), "after\n");
  mkdirSync(join(root, "fleet/protected-changes/demo"), { recursive: true });
  const seed = {
    schema: "protected-change-manifest@1" as const,
    changeId: "demo",
    repository: { root, baseCommit },
    proposal: { path: "fleet/type-change-proposals/demo.md", sha256: sha256(readFileSync(join(root, "fleet/type-change-proposals/demo.md"))) },
    payloadPaths: [{ path: "README.md", operation: "modify" as const, mode: "100644" as const, sha256: sha256("after\n") }],
    controllerArtifacts: {
      manifest: "fleet/protected-changes/demo/manifest.json",
      audit: "fleet/protected-changes/demo/audit.json",
      evidence: "fleet/protected-changes/demo/evidence.json",
      approval: "fleet/protected-changes/demo/approval.json",
      approvalSignature: "fleet/protected-changes/demo/approval.sig",
    },
    implementerId: "agent/implementer",
    auditorId: "agent/auditor",
    requiredGateIds: ["full-bun"],
    guarantees: ["G1"],
    candidateDigest: "",
    nonce: "0123456789abcdef",
    expiresAt: "2099-01-01T00:00:00.000Z",
    commitSubject: "docs: protected demo",
  };
  const manifest: ProtectedChangeManifest = { ...seed, candidateDigest: canonicalCandidateDigest(seed) };
  const manifestPath = join(root, manifest.controllerArtifacts.manifest);
  writeFileSync(manifestPath, stableJson(manifest));
  return { root, manifest, manifestPath };
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    chmodSync(root, 0o700);
    rmSync(root, { recursive: true, force: true });
  }
});

function preparationFixture() {
  const { root, manifest } = fixture();
  rmSync(join(root, "fleet/protected-changes/demo"), { recursive: true });
  writeFileSync(join(root, "README.md"), "before\n");
  writeFileSync(join(root, "removed.rn"), "{<Old fixture ^fixture>}\n");
  run(root, "git", ["add", "README.md", "removed.rn"]);
  run(root, "git", ["commit", "-m", "preparation fixture"]);
  const baseCommit = run(root, "git", ["rev-parse", "HEAD"]);
  const candidateRoot = join(root, ".worktrees/protected-demo");
  mkdirSync(join(root, "staging"));
  const readme = "{<Prepared fixture ^fixture>}\n", added = "{<New fixture ^fixture>}\n";
  writeFileSync(join(root, "staging/readme.rn"), readme);
  writeFileSync(join(root, "staging/added.rn"), added, { mode: 0o755 });
  chmodSync(join(root, "staging/added.rn"), 0o755);
  const seed = {
    ...manifest,
    repository: { root: candidateRoot, baseCommit },
    payloadPaths: [
      { path: "README.md", operation: "modify" as const, mode: "100644" as const, sha256: sha256(readme) },
      { path: "added.rn", operation: "add" as const, mode: "100755" as const, sha256: sha256(added) },
      { path: "removed.rn", operation: "delete" as const, mode: null, sha256: null },
    ],
  };
  const prepared: ProtectedChangeManifest = { ...seed, candidateDigest: canonicalCandidateDigest(seed) };
  const manifestPath = join(root, "staging/manifest.json");
  const inputPath = "staging/preparation.json";
  const input = {
    schema: "protected-change-preparation@1",
    manifest: { path: "staging/manifest.json", sha256: "" },
    sources: [{ path: "README.md", source: "staging/readme.rn" }, { path: "added.rn", source: "staging/added.rn" }],
  };
  function save(value: ProtectedChangeManifest = prepared) {
    writeFileSync(manifestPath, stableJson(value));
    input.manifest.sha256 = sha256(readFileSync(manifestPath));
    writeFileSync(join(root, inputPath), stableJson(input));
  }
  save();
  writeFileSync(join(root, "README.md"), "{<User working change ^fixture>}\n");
  run(root, "git", ["add", "README.md"]);
  writeFileSync(join(root, "user-note.rn"), "{<Unrelated note ^fixture>}\n");
  return { root, prepared, candidateRoot, inputPath, input, save };
}

function externalEvidenceFixture(expiresAt = "2099-01-01T00:00:00.000Z") {
  const { root, manifest, manifestPath } = fixture();
  const candidate = { ...manifest, requiredGateIds: ["impacted-consumers-linux"], expiresAt };
  writeFileSync(manifestPath, stableJson(candidate));
  const manifestDigest = sha256(readFileSync(manifestPath));
  const observedAt = new Date().toISOString();
  mkdirSync(join(root, "fleet/.local/receipts"), { recursive: true });
  const protectedDigest = sha256(stableJson(JSON.parse(readFileSync(join(root, "fleet/config/protected-surface.manifest.json"), "utf8"))));
  const candidateBinding = {
    changeId: candidate.changeId,
    baseCommit: candidate.repository.baseCommit,
    manifestDigest,
    candidateDigest: candidate.candidateDigest,
    authoritySourceDigest: canonicalCandidateSourceDigest(root, candidate),
    expiresAt: candidate.expiresAt,
  };
  const authorityPackagesDigest = authorityPackageSet(root).digest;
  const specs = [
    { id: "ai-skill-creation", command: ["/bin/sh", "-ceu", "bun test"], manager: "npm", lock: "package-lock.json" },
    { id: "mita", command: ["/bin/sh", "-ceu", "bun test"], manager: "bun", lock: "bun.lock" },
    { id: "wholenest", command: ["/bin/sh", "-ceu", "npm run verify:soverain"], manager: "npm", lock: "package-lock.json" },
  ] as const;
  const receiptPaths: string[] = [];
  const receipts: Record<string, any> = {};
  const bundlePaths: Record<string, string> = {};
  for (const spec of specs) {
    const receiptPath = `fleet/.local/receipts/demo-${spec.id}.candidate.json`;
    const bundlePath = `fleet/.local/dependency-bundles/demo/${spec.id}`;
    mkdirSync(join(root, bundlePath), { recursive: true });
    writeFileSync(join(root, bundlePath, "dependencies.tar"), `fixture dependencies ${spec.id}`);
    const consumerBinding = {
      id: spec.id,
      digest: sha256(`consumer ${spec.id}`),
      commit: candidate.repository.baseCommit,
      treeDigest: sha256(`tree ${spec.id}`),
    };
    const archiveSha256 = sha256(readFileSync(join(root, bundlePath, "dependencies.tar")));
    const bundle = {
      schema: "fleet-dependency-bundle@1",
      consumer: consumerBinding,
      authority: { kind: "protected-candidate", ...candidateBinding },
      authorityPackages: {
        digest: authorityPackagesDigest,
        resolution: "canonical-read-only-links",
        dependencyArchive: "excluded",
      },
      protectedManifestDigest: protectedDigest,
      packageManager: spec.manager,
      packageJsonDigest: "6".repeat(64),
      lockfile: { path: spec.lock, sha256: "7".repeat(64) },
      verifierImage: `registry.example/verifier@sha256:${"4".repeat(64)}`,
      archive: { path: "dependencies.tar", sha256: archiveSha256 },
      lifecycleScripts: "disabled",
      preparedAt: observedAt,
    };
    writeFileSync(join(root, bundlePath, "manifest.json"), stableJson(bundle));
    const stdout = `FLEET_EXECUTION_METADATA\t${"a".repeat(32)}\tlinux\tx64\t1.3.10\tv24.0.0\npass ${spec.id}\n`;
    const stderr = "";
    const outputDigest = sha256(`${stdout}\0${stderr}`);
    const log = {
      schema: "fleet-candidate-verification-log@1",
      changeId: candidate.changeId,
      authoritySourceDigest: candidateBinding.authoritySourceDigest,
      consumerId: spec.id,
      consumerDigest: consumerBinding.digest,
      consumerCommit: consumerBinding.commit,
      command: spec.command,
      dependencyBundle: {
        manifestSha256: sha256(readFileSync(join(root, bundlePath, "manifest.json"))),
        archiveSha256,
        authorityPackagesDigest,
      },
      verifierImage: `registry.example/verifier@sha256:${"4".repeat(64)}`,
      executionNonce: "a".repeat(32),
      exitCode: 0,
      signal: null,
      outputDigest,
      observedAt,
      stdout,
      stderr,
    };
    const logBytes = stableJson(log);
    const logDigest = sha256(logBytes);
    const logPath = `fleet/.local/verification-logs/demo/${spec.id}/${logDigest}.json`;
    mkdirSync(join(root, `fleet/.local/verification-logs/demo/${spec.id}`), { recursive: true });
    writeFileSync(join(root, logPath), logBytes);
    const receipt = {
      schema: "fleet-candidate-compatibility@1",
      candidate: candidateBinding,
      consumerId: spec.id,
      consumerDigest: consumerBinding.digest,
      consumerCommit: consumerBinding.commit,
      consumerTreeDigest: consumerBinding.treeDigest,
      protectedManifestDigest: protectedDigest,
      dependencyBundle: {
        path: bundlePath,
        manifestSha256: sha256(readFileSync(join(root, bundlePath, "manifest.json"))),
        archiveSha256,
        authorityPackagesDigest,
      },
      environment: {
        platform: "linux",
        architecture: "x64",
        runtime: "bun-1.3.10;node-v24.0.0;shell-/bin/sh-ceu",
        sandbox: "linux-rootless-podman",
        network: "none",
        sourceMount: "read-only",
        dependencyMount: "read-only",
        lifecycleScripts: "disabled",
        packageAuthority: "SOVERAIN2_ROOT-read-only-links",
        verifierImage: `registry.example/verifier@sha256:${"4".repeat(64)}`,
      },
      command: spec.command,
      result: "pass",
      observedAt,
      evidence: { exitCode: 0, outputDigest, excerpt: `${stdout}${stderr}`.slice(-4_000), log: { path: logPath, sha256: logDigest } },
    };
    writeFileSync(join(root, receiptPath), stableJson(receipt));
    receiptPaths.push(receiptPath);
    receipts[spec.id] = receipt;
    bundlePaths[spec.id] = bundlePath;
  }
  return {
    root,
    candidate,
    manifestDigest,
    observedAt,
    receiptPaths,
    receipts,
    bundlePaths,
    receiptPath: receiptPaths[2]!,
    receipt: receipts.wholenest,
    bundlePath: bundlePaths.wholenest!,
  };
}

function writeExternalArtifacts(
  root: string,
  candidate: ProtectedChangeManifest,
  manifestDigest: string,
  observedAt: string,
  gate: ReturnType<typeof buildExternalCandidateGate>,
): void {
  writeFileSync(join(root, candidate.controllerArtifacts.audit), stableJson({
    schema: "protected-change-audit@1",
    changeId: candidate.changeId,
    manifestDigest,
    candidateDigest: candidate.candidateDigest,
    auditorId: candidate.auditorId,
    implementerId: candidate.implementerId,
    baseCommit: candidate.repository.baseCommit,
    exactPaths: ["README.md"],
    structuralChecks: { pathEquality: true, noUnrelatedHunks: true, noMerges: true, noSymlinks: true, noSubmodules: true, noIgnoredEscapes: true },
    dispositions: [{ id: "G1", status: "preserved", evidence: ["fixture"], note: "fixture" }],
    findings: [],
    clarificationProposal: { path: candidate.proposal.path, sha256: candidate.proposal.sha256, applied: false },
    outcome: "pass",
    observedAt,
  }));
  writeFileSync(join(root, candidate.controllerArtifacts.evidence), stableJson({
    schema: "protected-change-evidence@2",
    changeId: candidate.changeId,
    manifestDigest,
    candidateDigest: candidate.candidateDigest,
    baseCommit: candidate.repository.baseCommit,
    environment: { platform: "test", architecture: "test", runtime: "test", isolation: "disposable" },
    gates: [gate],
    observedAt: gate.observedAt,
  }));
}

describe("protected candidate preparation", () => {
  test("previews without mutation and freezes only explicit files while preserving source work", () => {
    const { root, candidateRoot, inputPath, prepared } = preparationFixture();
    const indexBefore = run(root, "git", ["diff", "--cached", "--binary"]);
    const preview = prepareProtectedChange({ root, changeId: "demo", inputPath });
    expect(preview.status).toBe("ready");
    expect(existsSync(candidateRoot)).toBe(false);
    const result = prepareProtectedChange({ root, changeId: "demo", inputPath, execute: true });
    expect(result.status).toBe("frozen");
    expect(result.frozen?.patchDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(readFileSync(join(candidateRoot, "README.md"), "utf8")).toContain("Prepared fixture");
    expect(readFileSync(join(root, "README.md"), "utf8")).toContain("User working change");
    expect(existsSync(join(candidateRoot, "removed.rn"))).toBe(false);
    expect(existsSync(join(candidateRoot, "user-note.rn"))).toBe(false);
    expect(run(root, "git", ["diff", "--cached", "--binary"])).toBe(indexBefore);
    expect(run(candidateRoot, "git", ["rev-parse", "HEAD"])).toBe(prepared.repository.baseCommit);
    expect(run(candidateRoot, "git", ["diff", "--cached", "--name-only"])).toBe("");
    expect(verifyProtectedChange({ root: candidateRoot, changeId: "demo", requireArtifacts: false }).ok).toBe(true);
    expect(verifyProtectedChange({ root: candidateRoot, changeId: "demo", requireArtifacts: true }).ok).toBe(false);
  });

  test("rejects source drift before creating a worktree", () => {
    const { root, candidateRoot, inputPath } = preparationFixture();
    writeFileSync(join(root, "staging/readme.rn"), "{<Changed fixture ^fixture>}\n");
    expect(() => prepareProtectedChange({ root, changeId: "demo", inputPath, execute: true })).toThrow("source bytes or mode changed");
    expect(existsSync(candidateRoot)).toBe(false);
  });

  test("rejects source symlinks including dangling links", () => {
    const { root, candidateRoot, inputPath } = preparationFixture();
    rmSync(join(root, "staging/readme.rn"));
    symlinkSync(join(root, "missing.rn"), join(root, "staging/readme.rn"));
    expect(() => prepareProtectedChange({ root, changeId: "demo", inputPath, execute: true })).toThrow("symlink");
    expect(existsSync(candidateRoot)).toBe(false);
  });

  test("rejects hard-linked sources before creating a worktree", () => {
    const { root, candidateRoot, inputPath } = preparationFixture();
    linkSync(join(root, "staging/readme.rn"), join(root, "staging/readme-link.rn"));
    expect(() => prepareProtectedChange({ root, changeId: "demo", inputPath, execute: true })).toThrow("multiple hard links");
    expect(existsSync(candidateRoot)).toBe(false);
  });

  test("rejects a repository subdirectory as the preparation root", () => {
    const { root, candidateRoot, inputPath } = preparationFixture();
    expect(() => prepareProtectedChange({ root: join(root, "fleet"), changeId: "demo", inputPath, execute: true })).toThrow("worktree root");
    expect(existsSync(candidateRoot)).toBe(false);
  });

  test("rejects an occupied candidate without changing its files", () => {
    const { root, candidateRoot, inputPath } = preparationFixture();
    mkdirSync(candidateRoot, { recursive: true });
    writeFileSync(join(candidateRoot, "user.rn"), "{<Preserve fixture ^fixture>}\n");
    expect(() => prepareProtectedChange({ root, changeId: "demo", inputPath, execute: true })).toThrow("candidate already exists");
    expect(readFileSync(join(candidateRoot, "user.rn"), "utf8")).toContain("Preserve fixture");
  });

  test("does not run checkout hooks while preparing the candidate", () => {
    const { root, inputPath } = preparationFixture();
    const hook = join(root, ".git/hooks/post-checkout");
    writeFileSync(hook, "#!/bin/sh\nexit 87\n", { mode: 0o755 });
    chmodSync(hook, 0o755);
    expect(prepareProtectedChange({ root, changeId: "demo", inputPath, execute: true }).status).toBe("frozen");
  });

  test("rejects Git content filters before creating the candidate", () => {
    const { root, inputPath, candidateRoot } = preparationFixture();
    run(root, "git", ["config", "filter.fixture.clean", "exit 87"]);
    expect(() => prepareProtectedChange({ root, changeId: "demo", inputPath, execute: true })).toThrow("unfiltered Git checkout");
    expect(existsSync(candidateRoot)).toBe(false);
  });

  test("freezes an allowlisted external gate without recording a pass", () => {
    const { root, candidateRoot, inputPath, prepared, save } = preparationFixture();
    const next = { ...prepared, requiredGateIds: ["shore-linux"] };
    save({ ...next, candidateDigest: canonicalCandidateDigest(next) });
    expect(prepareProtectedChange({ root, changeId: "demo", inputPath, execute: true }).status).toBe("frozen");
    expect(existsSync(join(candidateRoot, "fleet/protected-changes/demo/evidence.json"))).toBe(false);
  });

  test("rejects a target beneath a base-tree symlink before creating the candidate", () => {
    const { root, inputPath, candidateRoot, prepared, input, save } = preparationFixture();
    symlinkSync(join(root, "missing-directory"), join(root, "linked"));
    run(root, "git", ["add", "linked"]);
    run(root, "git", ["commit", "-m", "symlink fixture"]);
    input.sources[0]!.path = "linked/note.rn";
    const next = { ...prepared, repository: { ...prepared.repository, baseCommit: run(root, "git", ["rev-parse", "HEAD"]) }, payloadPaths: [{ ...prepared.payloadPaths[0]!, path: "linked/note.rn", operation: "add" as const }, ...prepared.payloadPaths.slice(1)] };
    save({ ...next, candidateDigest: canonicalCandidateDigest(next) });
    expect(() => prepareProtectedChange({ root, changeId: "demo", inputPath, execute: true })).toThrow("target parent is not a directory");
    expect(existsSync(candidateRoot)).toBe(false);
  });

  test("rejects a changed governance policy in the source checkout", () => {
    const { root, inputPath, candidateRoot } = preparationFixture();
    const path = join(root, "fleet/config/protected-surface.manifest.json");
    const policy = JSON.parse(readFileSync(path, "utf8"));
    writeFileSync(path, stableJson({ ...policy, explanation: "modified-fixture" }));
    expect(() => prepareProtectedChange({ root, changeId: "demo", inputPath, execute: true })).toThrow("policy differs from the pinned base");
    expect(existsSync(candidateRoot)).toBe(false);
  });

  for (const mutation of ["governance", "gate", "empty-gates", "empty-guarantees", "proposal-path", "artifact-path", "expiry", "base", "manifest-digest", "duplicate-source", "reserved-path", "attributes-target", "unknown-field"] as const) {
    test(`rejects ${mutation} before any candidate write`, () => {
      const { root, candidateRoot, inputPath, prepared, input, save } = preparationFixture();
      let next: ProtectedChangeManifest = prepared;
      if (mutation === "governance") next = { ...prepared, payloadPaths: [{ ...prepared.payloadPaths[0]!, path: "fleet/src/protected-change.ts", operation: "add" }] };
      if (mutation === "gate") next = { ...prepared, requiredGateIds: ["invented-gate"] };
      if (mutation === "empty-gates") next = { ...prepared, requiredGateIds: [] };
      if (mutation === "empty-guarantees") next = { ...prepared, guarantees: [] };
      if (mutation === "proposal-path") next = { ...prepared, proposal: { path: "README.md", sha256: "0".repeat(64) } };
      if (mutation === "artifact-path") next = { ...prepared, controllerArtifacts: { ...prepared.controllerArtifacts, audit: "fleet/schemas/escape.json" } };
      if (mutation === "expiry") next = { ...prepared, expiresAt: "2000-01-01T00:00:00.000Z" };
      if (mutation === "base") next = { ...prepared, repository: { ...prepared.repository, baseCommit: "0".repeat(40) } };
      if (mutation === "reserved-path") next = { ...prepared, payloadPaths: [{ ...prepared.payloadPaths[0]!, path: ".git/config" }] };
      if (mutation === "attributes-target") {
        input.sources[0]!.path = ".GITATTRIBUTES";
        next = { ...prepared, payloadPaths: [{ ...prepared.payloadPaths[0]!, path: ".GITATTRIBUTES", operation: "add" }, ...prepared.payloadPaths.slice(1)] };
      }
      save({ ...next, candidateDigest: canonicalCandidateDigest(next) });
      if (mutation === "manifest-digest") input.manifest.sha256 = "0".repeat(64);
      if (mutation === "duplicate-source") input.sources.push(input.sources[0]!);
      writeFileSync(join(root, inputPath), stableJson(mutation === "unknown-field" ? { ...input, execute: "arbitrary-command" } : input));
      expect(() => prepareProtectedChange({ root, changeId: "demo", inputPath, execute: true })).toThrow();
      expect(existsSync(candidateRoot)).toBe(false);
    });
  }
});

describe("protected change controller", () => {
  test("accepts only the exact manifest-bound candidate and writes a fixed finalize script", () => {
    const { root } = fixture();
    const check = verifyProtectedChange({ root, changeId: "demo", requireArtifacts: false });
    expect(check.ok).toBe(true);
    const frozen = freezeProtectedChange({ root, changeId: "demo" });
    const script = readFileSync(frozen.script, "utf8");
    expect(script).toContain("protected-change finalize --change demo");
    expect(script).not.toContain("git add -A");
    expect(frozen.patchDigest).toMatch(/^[0-9a-f]{64}$/);
  });

  test("rejects a changed byte and an extra path", () => {
    const { root } = fixture();
    writeFileSync(join(root, "README.md"), "tampered\n");
    expect(verifyProtectedChange({ root, changeId: "demo", requireArtifacts: false }).errors.join(" ")).toContain("byte digest differs");
    writeFileSync(join(root, "extra.txt"), "escape\n");
    expect(verifyProtectedChange({ root, changeId: "demo", requireArtifacts: false }).errors.join(" ")).toContain("Candidate path set differs");
  });

  test("rejects unknown manifest fields and identity reuse", () => {
    const { manifest, manifestPath } = fixture();
    writeFileSync(manifestPath, stableJson({ ...manifest, unexpected: true }));
    expect(() => loadProtectedChangeManifest(manifestPath)).toThrow("unexpected or missing fields");
    writeFileSync(manifestPath, stableJson({ ...manifest, auditorId: manifest.implementerId }));
    expect(() => loadProtectedChangeManifest(manifestPath)).toThrow("must differ");
  });

  test("rejects controller artifacts outside the fixed change directory", () => {
    const { root, manifest, manifestPath } = fixture();
    writeFileSync(manifestPath, stableJson({
      ...manifest,
      controllerArtifacts: { ...manifest.controllerArtifacts, audit: "fleet/schemas/escape.json" },
    }));
    expect(verifyProtectedChange({ root, changeId: "demo", requireArtifacts: false }).errors.join(" ")).toContain("fixed change directory");
  });

  test("rejects proposals outside the configured proposal root", () => {
    const { root, manifest, manifestPath } = fixture();
    writeFileSync(manifestPath, stableJson({
      ...manifest,
      proposal: { path: "README.md", sha256: sha256(readFileSync(join(root, "README.md"))) },
    }));
    expect(verifyProtectedChange({ root, changeId: "demo", requireArtifacts: false }).errors.join(" ")).toContain("configured proposal root");
  });

  test("{<External gate construction binds exact passing candidate receipts. ^contract ^external-gate>}", () => {
    const { root, receiptPath, receiptPaths, receipt } = externalEvidenceFixture();
    const gate = buildExternalCandidateGate({ root, changeId: "demo", receiptPaths });
    expect(gate.verification).toBe("external-candidate-receipts");
    expect(gate.consumers.map((consumer) => consumer.id)).toEqual(["ai-skill-creation", "mita", "wholenest"]);
    expect(() => buildExternalCandidateGate({ root, changeId: "demo", receiptPaths: receiptPaths.slice(1) })).toThrow("exact required consumer commands");
    writeFileSync(join(root, receiptPath), stableJson({
      ...receipt,
      candidate: { ...receipt.candidate, candidateDigest: "9".repeat(64) },
    }));
    expect(() => buildExternalCandidateGate({ root, changeId: "demo", receiptPaths })).toThrow("receipt candidate binding differs");
  });

  test("{<Interrupted external validation fails when a bound receipt disappears. ^invariant ^interruption>}", () => {
    const { root, candidate, manifestDigest, observedAt, receiptPath, receiptPaths } = externalEvidenceFixture();
    const gate = buildExternalCandidateGate({ root, changeId: "demo", receiptPaths });
    writeExternalArtifacts(root, candidate, manifestDigest, observedAt, gate);
    rmSync(join(root, receiptPath));
    const check = verifyProtectedChange({ root, changeId: "demo", requireArtifacts: true });
    expect(check.ok).toBe(false);
    expect(check.errors.join(" ")).toContain("External gate impacted-consumers-linux consumer wholenest is invalid");
  });

  test("{<Full logs remain required after evidence restarts. ^invariant ^replay>}", () => {
    const { root, candidate, manifestDigest, observedAt, receiptPaths, receipt } = externalEvidenceFixture();
    const gate = buildExternalCandidateGate({ root, changeId: "demo", receiptPaths });
    writeExternalArtifacts(root, candidate, manifestDigest, observedAt, gate);
    writeFileSync(join(root, receipt.evidence.log.path), "changed log\n");
    const check = verifyProtectedChange({ root, changeId: "demo", requireArtifacts: true });
    expect(check.ok).toBe(false);
    expect(check.errors.join(" ")).toContain("verification log bytes changed");
  });

  test("{<Bound receipt fields cannot change after external evidence freezes. ^invariant ^freshness>}", () => {
    const mutations = [
      (receipt: any) => ({ ...receipt, command: ["sh", "-lc", "npm test"] }),
      (receipt: any) => ({ ...receipt, consumerCommit: "8".repeat(40) }),
      (receipt: any) => ({ ...receipt, dependencyBundle: { ...receipt.dependencyBundle, manifestSha256: "8".repeat(64) } }),
      (receipt: any) => ({ ...receipt, environment: { ...receipt.environment, verifierImage: `registry.example/alternate@sha256:${"8".repeat(64)}` } }),
      (receipt: any) => ({ ...receipt, result: "fail", evidence: { ...receipt.evidence, exitCode: 1 } }),
      (receipt: any) => ({ ...receipt, evidence: { ...receipt.evidence, outputDigest: "8".repeat(64) } }),
    ];
    for (const mutate of mutations) {
      const { root, candidate, manifestDigest, observedAt, receiptPath, receiptPaths, receipt } = externalEvidenceFixture();
      const gate = buildExternalCandidateGate({ root, changeId: "demo", receiptPaths });
      writeExternalArtifacts(root, candidate, manifestDigest, observedAt, gate);
      writeFileSync(join(root, receiptPath), stableJson(mutate(receipt)));
      const check = verifyProtectedChange({ root, changeId: "demo", requireArtifacts: true });
      expect(check.errors.join(" ")).toContain("referenced receipt bytes changed");
    }
  });

  test("{<Candidate and dependency byte drift invalidate external evidence. ^invariant ^freshness>}", () => {
    const candidateDrift = externalEvidenceFixture();
    const candidateGate = buildExternalCandidateGate({ root: candidateDrift.root, changeId: "demo", receiptPaths: candidateDrift.receiptPaths });
    writeExternalArtifacts(candidateDrift.root, candidateDrift.candidate, candidateDrift.manifestDigest, candidateDrift.observedAt, candidateGate);
    writeFileSync(join(candidateDrift.root, "README.md"), "drift\n");
    expect(verifyProtectedChange({ root: candidateDrift.root, changeId: "demo", requireArtifacts: true }).errors.join(" ")).toContain("byte digest differs");

    const dependencyDrift = externalEvidenceFixture();
    const dependencyGate = buildExternalCandidateGate({ root: dependencyDrift.root, changeId: "demo", receiptPaths: dependencyDrift.receiptPaths });
    writeExternalArtifacts(dependencyDrift.root, dependencyDrift.candidate, dependencyDrift.manifestDigest, dependencyDrift.observedAt, dependencyGate);
    writeFileSync(join(dependencyDrift.root, dependencyDrift.bundlePath, "dependencies.tar"), "changed dependencies");
    expect(verifyProtectedChange({ root: dependencyDrift.root, changeId: "demo", requireArtifacts: true }).errors.join(" ")).toContain("dependency archive bytes changed");
  });

  test("{<Rebound dependency or image records cannot reuse an earlier execution log. ^invariant ^provenance>}", () => {
    for (const changed of ["archive", "image"] as const) {
      const { root, receiptPath, receiptPaths, receipt, bundlePath } = externalEvidenceFixture();
      const bundleManifestPath = join(root, bundlePath, "manifest.json");
      const bundle = JSON.parse(readFileSync(bundleManifestPath, "utf8"));
      if (changed === "archive") {
        writeFileSync(join(root, bundlePath, "dependencies.tar"), "replacement dependencies");
        const archiveSha256 = sha256(readFileSync(join(root, bundlePath, "dependencies.tar")));
        bundle.archive.sha256 = archiveSha256;
        receipt.dependencyBundle.archiveSha256 = archiveSha256;
      } else {
        const verifierImage = `registry.example/alternate@sha256:${"8".repeat(64)}`;
        bundle.verifierImage = verifierImage;
        receipt.environment.verifierImage = verifierImage;
      }
      writeFileSync(bundleManifestPath, stableJson(bundle));
      receipt.dependencyBundle.manifestSha256 = sha256(readFileSync(bundleManifestPath));
      writeFileSync(join(root, receiptPath), stableJson(receipt));
      expect(() => buildExternalCandidateGate({ root, changeId: "demo", receiptPaths })).toThrow("verification log dependency binding differs");
    }
  });

  test("{<Future observations cannot become passing external evidence. ^invariant ^expiry>}", () => {
    const { root, receiptPath, receiptPaths, receipt } = externalEvidenceFixture();
    writeFileSync(join(root, receiptPath), stableJson({ ...receipt, observedAt: "2099-01-01T00:00:00.000Z" }));
    expect(() => buildExternalCandidateGate({ root, changeId: "demo", receiptPaths })).toThrow("invalid observation order");
  });

  test("{<Expired candidates cannot retain passing external evidence. ^invariant ^expiry>}", () => {
    const { root, receiptPaths } = externalEvidenceFixture("2000-01-01T00:00:00.000Z");
    expect(() => buildExternalCandidateGate({ root, changeId: "demo", receiptPaths })).toThrow("receipt candidate is expired");
  });

  test("never converts attested-only external evidence into a controller gate pass", () => {
    const { root, manifest, manifestPath } = fixture();
    const key = join(root, "human-key");
    run(root, "ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", key]);
    const publicKey = readFileSync(`${key}.pub`, "utf8").trim();
    writeFileSync(join(root, "allowed_signers"), `soverain-human namespaces="soverain-protected-change" ${publicKey}\n`);
    run(root, "git", ["add", "allowed_signers"]);
    run(root, "git", ["commit", "-m", "signer fixture"]);
    const baseCommit = run(root, "git", ["rev-parse", "HEAD"]);
    const seed = { ...manifest, repository: { root, baseCommit }, requiredGateIds: ["shore-linux"] };
    const candidate = { ...seed, candidateDigest: canonicalCandidateDigest(seed) };
    writeFileSync(manifestPath, stableJson(candidate));
    const manifestDigest = sha256(readFileSync(manifestPath));
    const now = new Date();
    const observedAt = now.toISOString();
    const auditPath = join(root, candidate.controllerArtifacts.audit);
    const evidencePath = join(root, candidate.controllerArtifacts.evidence);
    const approvalPath = join(root, candidate.controllerArtifacts.approval);
    writeFileSync(auditPath, stableJson({
      schema: "protected-change-audit@1",
      changeId: candidate.changeId,
      manifestDigest,
      candidateDigest: candidate.candidateDigest,
      auditorId: candidate.auditorId,
      implementerId: candidate.implementerId,
      baseCommit,
      exactPaths: ["README.md"],
      structuralChecks: { pathEquality: true, noUnrelatedHunks: true, noMerges: true, noSymlinks: true, noSubmodules: true, noIgnoredEscapes: true },
      dispositions: [{ id: "G1", status: "preserved", evidence: ["fixture"], note: "fixture" }],
      findings: [],
      clarificationProposal: { path: candidate.proposal.path, sha256: candidate.proposal.sha256, applied: false },
      outcome: "pass",
      observedAt,
    }));
    writeFileSync(evidencePath, stableJson({
      schema: "protected-change-evidence@1",
      changeId: candidate.changeId,
      manifestDigest,
      candidateDigest: candidate.candidateDigest,
      baseCommit,
      environment: { platform: "test", architecture: "test", runtime: "test", isolation: "disposable" },
      gates: [{ id: "shore-linux", status: "pass", evidenceDigest: "0".repeat(64), observedAt }],
      observedAt,
    }));
    const auditDigest = sha256(readFileSync(auditPath));
    const evidenceDigest = sha256(readFileSync(evidencePath));
    writeFileSync(approvalPath, stableJson({
      schema: "protected-change-approval@1",
      receiptId: "fixture-approval",
      changeId: candidate.changeId,
      repositoryRoot: root,
      baseCommit,
      proposalDigest: candidate.proposal.sha256,
      manifestDigest,
      candidateDigest: candidate.candidateDigest,
      auditDigest,
      evidenceDigest,
      exactPaths: ["README.md"],
      nonce: candidate.nonce,
      approvedAt: observedAt,
      expiresAt: new Date(now.getTime() + 300_000).toISOString(),
      principal: "soverain-human",
      statement: "I reviewed and approve the exact bytes identified by this receipt for commit.",
      signatureFile: candidate.controllerArtifacts.approvalSignature,
    }));
    run(root, "ssh-keygen", ["-Y", "sign", "-f", key, "-n", "soverain-protected-change", approvalPath]);
    renameSync(`${approvalPath}.sig`, join(root, candidate.controllerArtifacts.approvalSignature));
    rmSync(key);
    rmSync(`${key}.pub`);
    expect(() => finalizeProtectedChange({ root, changeId: "demo" })).toThrow("no completion contract");
    expect(run(root, "git", ["diff", "--cached", "--name-only"])).toBe("");
    expect(run(root, "git", ["rev-parse", "HEAD"])).toBe(baseCommit);
  });

  test("never permits the receipt route to change governance controls", () => {
    const { root, manifest, manifestPath } = fixture();
    const configPath = join(root, "fleet/config/protected-surface.manifest.json");
    const config = JSON.parse(readFileSync(configPath, "utf8")) as Record<string, unknown>;
    writeFileSync(configPath, stableJson({ ...config, explanation: "changed" }));
    const payloadPaths = [{ path: "fleet/config/protected-surface.manifest.json", operation: "modify" as const, mode: "100644" as const, sha256: sha256(readFileSync(configPath)) }];
    const changed = { ...manifest, payloadPaths, candidateDigest: canonicalCandidateDigest({ repository: manifest.repository, payloadPaths }) };
    writeFileSync(manifestPath, stableJson(changed));
    const result = verifyProtectedChange({ root, changeId: "demo", requireArtifacts: false });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("cannot modify governance paths");
  });
});
