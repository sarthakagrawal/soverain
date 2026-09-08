import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyPiReceiptPair } from "../src/pi-admission.ts";
import { packagePiArtifact, piArtifactIdentity, PI_CONSUMERS } from "../src/pi-package.ts";
import { loadDeploymentEntrypoint } from "../src/artifacts.ts";
import type { ActiveFleetEpoch, CompatibilityReceipt } from "../src/model.ts";

test("paired admission rejects unrelated consumers, stale artifacts and wrong placement", () => {
  /** {<These objects are in-memory predicate fixtures only. No signed receipt or active epoch is created, installed or used to start a harness. ^constraint ^test-evidence>} */
  const epoch: ActiveFleetEpoch = { schemaVersion: 1, activationEpoch: "fixture", candidateRef: "a".repeat(40), stackTreeDigest: "b".repeat(64), receiptDigests: [], activatedAt: "2026-09-08T00:00:00Z",
    deployments: ["darwin", "linux"].map(platform => ({ consumerId: PI_CONSUMERS[platform as keyof typeof PI_CONSUMERS], consumerDigest: "c".repeat(64), artifactDigest: (platform === "darwin" ? "d" : "e").repeat(64) })) };
  const receipts: CompatibilityReceipt[] = (["darwin", "linux"] as const).map((platform, index) => ({ schemaVersion: 1, activationEpoch: "fixture", consumerId: PI_CONSUMERS[platform], consumerDigest: "c".repeat(64), stackTreeDigest: "b".repeat(64), protectedManifestDigest: "f".repeat(64),
    environment: { platform, architecture: "fixture", runtime: "fixture", sandbox: "static-only" }, command: ["fixture"], result: "pass", observedAt: "2026-09-08T00:00:00Z", evidence: [`artifact-sha256:${epoch.deployments[index]!.artifactDigest}`] }));
  expect(() => verifyPiReceiptPair(receipts, epoch, "darwin", PI_CONSUMERS.darwin)).not.toThrow();
  expect(() => verifyPiReceiptPair([receipts[0]!, { ...receipts[1]!, consumerId: "unrelated" }], epoch, "darwin", PI_CONSUMERS.darwin)).toThrow();
  expect(() => verifyPiReceiptPair([receipts[0]!, { ...receipts[1]!, evidence: ["artifact-sha256:stale"] }], epoch, "darwin", PI_CONSUMERS.darwin)).toThrow();
  expect(() => verifyPiReceiptPair([receipts[0]!, receipts[0]!], epoch, "darwin", PI_CONSUMERS.darwin)).toThrow();
  expect(() => verifyPiReceiptPair(receipts.slice(0, 1), epoch, "darwin", PI_CONSUMERS.darwin)).toThrow();
  expect(() => verifyPiReceiptPair(receipts, epoch, "linux", PI_CONSUMERS.darwin)).toThrow();
});
test("fresh canonical artifact construction produces a loadable Fleet entrypoint", () => {
  const root = mkdtempSync(join(tmpdir(), "pi-artifact-test-"));
  try {
    const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" });
    git("init", "-q"); git("config", "user.name", "Test"); git("config", "user.email", "test@invalid");
    mkdirSync(join(root, "products/pi-harness"), { recursive: true }); writeFileSync(join(root, "products/pi-harness/source.ts"), "export const fixture = true;\n");
    writeFileSync(join(root, ".gitignore"), ".soverain-dev/\n"); git("add", "."); git("commit", "-qm", "fixture");
    const artifact = join(root, ".soverain-dev/artifact"); mkdirSync(join(artifact, "bin"), { recursive: true }); mkdirSync(join(artifact, "lib"));
    writeFileSync(join(artifact, "bin/bun"), "fixture executable", { mode: 0o755 }); writeFileSync(join(artifact, "lib/cli.js"), "fixture bundle");
    const packaged = packagePiArtifact({ root, artifact, platform: "darwin" });
    const identity = piArtifactIdentity(root, "darwin");
    expect(packaged.consumerDigest).toBe(identity.consumerDigest);
    expect(loadDeploymentEntrypoint({ artifactRoot: artifact, containmentRoot: join(root, ".soverain-dev"), expectedConsumerId: identity.consumerId, expectedConsumerDigest: identity.consumerDigest, expectedStackTreeDigest: identity.stackTreeDigest })).toEqual(packaged);
    writeFileSync(join(artifact, "lib/cli.js"), "changed fixture");
    expect(() => loadDeploymentEntrypoint({ artifactRoot: artifact, containmentRoot: join(root, ".soverain-dev") })).toThrow("digest mismatch");
  } finally { rmSync(root, { recursive: true, force: true }); }
});
