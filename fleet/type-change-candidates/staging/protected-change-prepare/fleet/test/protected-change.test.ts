import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import type { ProtectedSurfaceManifest } from "../src/model.ts";
import {
  canonicalCandidateDigest,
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
  mkdirSync(join(root, "specs/normative"), { recursive: true });
  writeFileSync(join(root, "README.md"), "before\n");
  writeFileSync(join(root, "fleet/type-change-proposals/demo.md"), "# Demo\n");
  writeFileSync(join(root, "specs/normative/renown-authority.json"), "{}\n");
  const protectedManifest: ProtectedSurfaceManifest = {
    schemaVersion: 2,
    humanRatified: true,
    authorityRoot: root,
    allowedSignersFile: join(root, "allowed_signers"),
    requiredKeyType: "ssh-ed25519",
    protectedGlobs: ["README.md", "fleet/config/**", "fleet/protected-changes/**"],
    proposalRoot: "fleet/type-change-proposals",
    renownAuthorityRecord: "specs/normative/renown-authority.json",
    defaultReceiptGatedPaths: ["README.md", "specs/normative/renown-authority.json"],
    governancePaths: ["fleet/config/protected-surface.manifest.json", "fleet/src/protected-change.ts"],
    governanceGlobs: ["fleet/config/**", "fleet/src/protected-change.ts"],
    allowedGateIds: ["full-bun"],
    explanation: "test",
  };
  writeFileSync(join(root, "fleet/config/protected-surface.manifest.json"), stableJson(protectedManifest));
  writeFileSync(join(root, "fleet/config/signer-policy.json"), stableJson({
    schemaVersion: 2,
    humanRatified: true,
    requiredKeyType: "ssh-ed25519",
    allowedSignersFile: join(root, "allowed_signers"),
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

  for (const mutation of ["governance", "gate", "expiry", "base", "manifest-digest", "duplicate-source", "reserved-path", "unknown-field"] as const) {
    test(`rejects ${mutation} before any candidate write`, () => {
      const { root, candidateRoot, inputPath, prepared, input, save } = preparationFixture();
      let next: ProtectedChangeManifest = prepared;
      if (mutation === "governance") next = { ...prepared, payloadPaths: [{ ...prepared.payloadPaths[0]!, path: "fleet/src/protected-change.ts", operation: "add" }] };
      if (mutation === "gate") next = { ...prepared, requiredGateIds: ["invented-gate"] };
      if (mutation === "expiry") next = { ...prepared, expiresAt: "2000-01-01T00:00:00.000Z" };
      if (mutation === "base") next = { ...prepared, repository: { ...prepared.repository, baseCommit: "0".repeat(40) } };
      if (mutation === "reserved-path") next = { ...prepared, payloadPaths: [{ ...prepared.payloadPaths[0]!, path: ".git/config" }] };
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
