import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import type { ProtectedSurfaceManifest } from "../src/model.ts";
import {
  canonicalCandidateDigest,
  freezeProtectedChange,
  loadProtectedChangeManifest,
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
  const root = mkdtempSync(join(tmpdir(), "soverain-protected-change-"));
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
    requiredKeyType: "sk-ssh-ed25519@openssh.com",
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
    requiredKeyType: "sk-ssh-ed25519@openssh.com",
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
