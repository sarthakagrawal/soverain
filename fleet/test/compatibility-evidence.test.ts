import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { Ajv2020 } from "ajv/dist/2020.js";
import { authorityPackageSet } from "../src/authority-packages.ts";
import type { CandidateCompatibilityReceipt, CompatibilityReceipt } from "../src/model.ts";
import { validateCandidateReceipt, validateReceipt, writeCandidateReceipt } from "../src/receipts.ts";
import { cleanAuthoritySourceDigest } from "../src/verify.ts";
import { REPO_ROOT, sha256 } from "../src/util.ts";

const roots: string[] = [];
const digest = "1".repeat(64);
const commit = "2".repeat(40);

function candidateReceipt(): CandidateCompatibilityReceipt {
  return {
    schema: "fleet-candidate-compatibility@1",
    candidate: {
      changeId: "demo",
      baseCommit: commit,
      manifestDigest: digest,
      candidateDigest: digest,
      authoritySourceDigest: digest,
      expiresAt: "2099-01-01T00:00:00.000Z",
    },
    consumerId: "wholenest",
    consumerDigest: digest,
    consumerCommit: commit,
    consumerTreeDigest: digest,
    protectedManifestDigest: digest,
    dependencyBundle: {
      path: "fleet/.local/dependency-bundles/demo/wholenest",
      manifestSha256: digest,
      archiveSha256: digest,
      authorityPackagesDigest: digest,
    },
    environment: {
      platform: "linux",
      architecture: "x64",
      runtime: "bun-1.3.10",
      sandbox: "linux-rootless-podman",
      network: "none",
      sourceMount: "read-only",
      dependencyMount: "read-only",
      lifecycleScripts: "disabled",
      packageAuthority: "SOVERAIN2_ROOT-read-only-links",
      verifierImage: `registry.example/verifier@sha256:${digest}`,
    },
    command: ["/bin/sh", "-ceu", "npm run verify:soverain"],
    result: "pass",
    observedAt: "2026-09-14T20:00:00.000Z",
    evidence: {
      exitCode: 0,
      outputDigest: digest,
      excerpt: "pass",
      log: { path: "fleet/.local/verification-logs/demo/wholenest/log.json", sha256: digest },
    },
  };
}

function run(root: string, args: readonly string[]): string {
  const result = spawnSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" },
  });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
  return result.stdout.trim();
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("candidate compatibility evidence", () => {
  test("{<Canonical package mappings are deterministic and source-bound. ^invariant ^authority>}", () => {
    const packages = authorityPackageSet(REPO_ROOT);
    expect(packages.count).toBeGreaterThan(0);
    expect(packages.digest).toBe(sha256(packages.bytes));
    expect(packages.bytes).toContain("@soverain/renown-core\tpackages/renown-core\t");
  });

  test("{<Candidate receipt and evidence schemas remain closed. ^schema ^compatibility>}", () => {
    const ajv = new Ajv2020({ allErrors: true, strict: true });
    ajv.addFormat("date-time", { validate: (value: string) => Number.isFinite(Date.parse(value)) });
    const receiptSchema = JSON.parse(readFileSync(join(REPO_ROOT, "fleet/schemas/candidate-compatibility-receipt.schema.json"), "utf8"));
    const evidenceSchema = JSON.parse(readFileSync(join(REPO_ROOT, "fleet/schemas/protected-change-evidence-v2.schema.json"), "utf8"));
    expect(ajv.compile(receiptSchema)(candidateReceipt())).toBe(true);
    const consumers = [
      ["ai-skill-creation", "bun test"],
      ["mita", "bun test"],
      ["wholenest", "npm run verify:soverain"],
    ].map(([id, script]) => ({
      id,
      consumerDigest: digest,
      command: ["/bin/sh", "-ceu", script],
      receipt: { path: `fleet/.local/receipts/demo-${id}.candidate.json`, sha256: digest },
    }));
    const evidence = {
      schema: "protected-change-evidence@2",
      changeId: "demo",
      manifestDigest: digest,
      candidateDigest: digest,
      baseCommit: commit,
      environment: { platform: "linux", architecture: "x64", runtime: "bun", isolation: "rootless-podman" },
      gates: [{
        id: "impacted-consumers-linux",
        status: "pass",
        evidenceDigest: digest,
        observedAt: "2026-09-14T20:00:00.000Z",
        verification: "external-candidate-receipts",
        impactDigest: digest,
        consumers,
      }],
      observedAt: "2026-09-14T20:00:00.000Z",
    };
    const validate = ajv.compile(evidenceSchema);
    expect(validate(evidence), JSON.stringify(validate.errors)).toBe(true);
    expect(validate({ ...evidence, gates: [{ ...evidence.gates[0], consumers: consumers.slice(1) }] })).toBe(false);
  });

  test("{<Version one promotion receipts remain readable. ^compatibility ^receipt>}", () => {
    const receipt: CompatibilityReceipt = {
      schemaVersion: 1,
      activationEpoch: "epoch",
      consumerId: "wholenest",
      consumerDigest: digest,
      stackTreeDigest: digest,
      protectedManifestDigest: digest,
      environment: { platform: "linux", architecture: "x64", runtime: "bun", sandbox: "linux-rootless-podman" },
      command: ["sh", "-lc", "npm run verify:soverain"],
      result: "pass",
      observedAt: "2026-09-14T20:00:00.000Z",
      evidence: ["pass"],
    };
    expect(validateReceipt(receipt).ok).toBe(true);
    expect(validateReceipt(candidateReceipt()).ok).toBe(false);
    expect(validateCandidateReceipt(candidateReceipt()).ok).toBe(true);
  });

  test("{<Executed receipts require exact isolation and dependency bindings. ^invariant ^receipt>}", () => {
    const receipt = candidateReceipt();
    expect(validateCandidateReceipt({ ...receipt, dependencyBundle: null }).ok).toBe(false);
    expect(validateCandidateReceipt({
      ...receipt,
      dependencyBundle: { ...receipt.dependencyBundle, authorityPackagesDigest: undefined },
    }).ok).toBe(false);
    expect(validateCandidateReceipt({
      ...receipt,
      environment: { ...receipt.environment, network: "not-executed" },
    }).ok).toBe(false);
    expect(validateCandidateReceipt({
      ...receipt,
      result: "fail",
      evidence: { ...receipt.evidence, exitCode: 0 },
    }).ok).toBe(false);
    expect(validateCandidateReceipt({
      ...receipt,
      evidence: { ...receipt.evidence, log: null },
    }).ok).toBe(false);
  });

  test("{<Candidate receipt writes are digest-named and replay-idempotent. ^invariant ^replay>}", () => {
    const root = mkdtempSync(join(tmpdir(), "candidate-receipt-"));
    roots.push(root);
    const first = writeCandidateReceipt(candidateReceipt(), root);
    const second = writeCandidateReceipt(candidateReceipt(), root);
    expect(second).toBe(first);
    expect(first).toContain(sha256(readFileSync(first)));
  });

  test("{<Clean authority identity rejects untracked drift. ^invariant ^identity>}", () => {
    const root = mkdtempSync(join(tmpdir(), "authority-identity-"));
    roots.push(root);
    mkdirSync(join(root, "fleet"), { recursive: true });
    writeFileSync(join(root, "fleet/base.txt"), "base\n");
    run(root, ["init"]);
    run(root, ["add", "."]);
    run(root, ["-c", "user.name=Fleet Test", "-c", "user.email=fleet@example.invalid", "commit", "-m", "base"]);
    expect(cleanAuthoritySourceDigest(root)).toMatch(/^[0-9a-f]{64}$/);
    writeFileSync(join(root, "untracked.txt"), "drift\n");
    expect(() => cleanAuthoritySourceDigest(root)).toThrow("clean exact Git checkout");
  });
});
