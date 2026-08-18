import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import type { CompatibilityReceipt, ProtectedSurfaceManifest } from "../src/model.ts";
import { checkProtectedSurface, isProtectedPath } from "../src/protected.ts";
import { validateReceipt } from "../src/receipts.ts";
import { stableJson } from "../src/util.ts";

const roots: string[] = [];
setDefaultTimeout(30_000);

function run(root: string, command: string, args: string[]) {
  const result = spawnSync(command, args, { cwd: root, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed: ${result.stderr || result.stdout}`);
  return result.stdout.trim();
}

function repository() {
  const root = mkdtempSync(join(tmpdir(), "soverain-fleet-protected-"));
  roots.push(root);
  mkdirSync(join(root, "fleet", "config"), { recursive: true });
  const allowed = join(root, "allowed_signers");
  writeFileSync(allowed, "soverain-human sk-ssh-ed25519@openssh.com AAAATEST\n", "utf8");
  const manifest: ProtectedSurfaceManifest = {
    schemaVersion: 2,
    humanRatified: true,
    authorityRoot: root,
    allowedSignersFile: allowed,
    requiredKeyType: "sk-ssh-ed25519@openssh.com",
    protectedGlobs: ["README.md", "packages/*/src/types.ts", "fleet/config/protected-surface.manifest.json"],
    proposalRoot: "fleet/type-change-proposals",
    renownAuthorityRecord: "specs/normative/renown-authority.json",
    defaultReceiptGatedPaths: ["README.md", "specs/normative/renown-authority.json"],
    governancePaths: ["fleet/config/protected-surface.manifest.json", "fleet/src/protected.ts"],
    governanceGlobs: ["fleet/config/**"],
    allowedGateIds: ["full-bun"],
    explanation: "test",
  };
  writeFileSync(join(root, "fleet/config/protected-surface.manifest.json"), stableJson(manifest), "utf8");
  writeFileSync(join(root, "README.md"), "canonical\n", "utf8");
  run(root, "git", ["init"]);
  run(root, "git", ["config", "user.name", "Fleet Test"]);
  run(root, "git", ["config", "user.email", "fleet@example.invalid"]);
  run(root, "git", ["add", "."]);
  run(root, "git", ["commit", "-m", "initial"]);
  return { root, base: run(root, "git", ["rev-parse", "HEAD"]), manifest };
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    chmodSync(root, 0o700);
    rmSync(root, { recursive: true, force: true });
  }
});

describe("protected surface", () => {
  test("matches declarations, export surfaces, and the gate manifest", () => {
    const manifest: ProtectedSurfaceManifest = {
      schemaVersion: 2,
      humanRatified: false,
      authorityRoot: "/srv/soverain2",
      allowedSignersFile: "/etc/allowed",
      requiredKeyType: "sk-ssh-ed25519@openssh.com",
      protectedGlobs: ["README.md", "packages/*/src/types.ts", "specs/normative/**"],
      proposalRoot: "fleet/type-change-proposals",
      renownAuthorityRecord: "specs/normative/renown-authority.json",
      defaultReceiptGatedPaths: ["README.md", "specs/normative/renown-authority.json"],
      governancePaths: ["fleet/config/protected-surface.manifest.json", "fleet/src/protected.ts"],
      governanceGlobs: ["fleet/config/**"],
      allowedGateIds: ["full-bun"],
      explanation: "test",
    };
    expect(isProtectedPath("README.md", manifest)).toBe(true);
    expect(isProtectedPath("packages/renown-core/src/types.ts", manifest)).toBe(true);
    expect(isProtectedPath("specs/normative/renown.md", manifest)).toBe(true);
    expect(isProtectedPath("fleet/reports/adoption.md", manifest)).toBe(false);
    expect(isProtectedPath("fleet/config/protected-surface.manifest.json", { ...manifest, protectedGlobs: [] })).toBe(true);
    expect(isProtectedPath("fleet/src/promotion.ts", { ...manifest, protectedGlobs: [] })).toBe(true);
  });

  test("rejects any agent-submitted protected tree change", () => {
    const { root, base } = repository();
    writeFileSync(join(root, "README.md"), "agent changed canonical text\n", "utf8");
    run(root, "git", ["add", "README.md"]);
    run(root, "git", ["commit", "-m", "protected change"]);
    const result = checkProtectedSurface({ root, base, submitter: "agent" });
    expect(result.ok).toBe(false);
    expect(result.protectedFiles).toEqual(["README.md"]);
    expect(result.errors.join(" ")).toContain("without a validated protected-change receipt");
  });

  test("allows a receipt-validated agent path but never a governance path", () => {
    const { root, base, manifest } = repository();
    writeFileSync(join(root, "README.md"), "receipt-bound canonical text\n", "utf8");
    run(root, "git", ["add", "README.md"]);
    run(root, "git", ["commit", "-m", "protected change"]);
    expect(checkProtectedSurface({ root, base, submitter: "agent", receiptValidated: true }).ok).toBe(true);

    writeFileSync(join(root, "fleet/config/protected-surface.manifest.json"), stableJson({ ...manifest, explanation: "changed governance" }), "utf8");
    run(root, "git", ["add", "fleet/config/protected-surface.manifest.json"]);
    run(root, "git", ["commit", "-m", "governance change"]);
    const result = checkProtectedSurface({ root, base, submitter: "agent", receiptValidated: true });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("direct-human governance paths");
  });

  test("rejects a human-path protected change without a valid allowlisted signature", () => {
    const { root, base } = repository();
    writeFileSync(join(root, "README.md"), "human-path but unsigned\n", "utf8");
    run(root, "git", ["add", "README.md"]);
    run(root, "git", ["commit", "-m", "unsigned protected change"]);
    const result = checkProtectedSurface({ root, base, submitter: "human" });
    expect(result.ok).toBe(false);
    expect(result.errors.some((error) => error.includes("failed SSH signature verification"))).toBe(true);
  });

  test("validates complete compatibility receipts and rejects malformed digests", () => {
    const receipt: CompatibilityReceipt = {
      schemaVersion: 1,
      activationEpoch: "epoch-1",
      consumerId: "mita",
      consumerDigest: "a".repeat(64),
      stackTreeDigest: "b".repeat(64),
      protectedManifestDigest: "c".repeat(64),
      environment: { platform: "linux", architecture: "x64", runtime: "bun", sandbox: "linux-rootless-podman" },
      command: ["bun", "test"],
      result: "pass",
      observedAt: "2026-08-18T12:00:00Z",
      evidence: ["exit 0"],
    };
    expect(validateReceipt(receipt).ok).toBe(true);
    expect(validateReceipt({ ...receipt, stackTreeDigest: "not-a-digest" }).ok).toBe(false);
  });
});
