import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deploymentArtifactDigest, loadDeploymentEntrypoint } from "../src/artifacts.ts";
import { stableJson } from "../src/util.ts";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("coordinated deployment artifacts", () => {
  test("binds executable bytes, consumer identity, and stack tree", () => {
    const containmentRoot = mkdtempSync(join(tmpdir(), "soverain-fleet-artifact-"));
    roots.push(containmentRoot);
    const artifactRoot = join(containmentRoot, "epoch", "mita");
    mkdirSync(artifactRoot, { recursive: true });
    const executable = join(artifactRoot, "run");
    writeFileSync(executable, "#!/bin/sh\nexit 0\n", "utf8");
    chmodSync(executable, 0o755);
    const artifactDigest = deploymentArtifactDigest(artifactRoot);
    writeFileSync(join(artifactRoot, "fleet-entrypoint.json"), stableJson({
      schemaVersion: 1,
      consumerId: "mita",
      consumerDigest: "a".repeat(64),
      stackTreeDigest: "b".repeat(64),
      artifactDigest,
      command: ["run"],
    }), "utf8");
    expect(loadDeploymentEntrypoint({
      artifactRoot,
      containmentRoot,
      expectedConsumerId: "mita",
      expectedConsumerDigest: "a".repeat(64),
      expectedStackTreeDigest: "b".repeat(64),
    }).artifactDigest).toBe(artifactDigest);
    writeFileSync(executable, "#!/bin/sh\nexit 1\n", "utf8");
    expect(() => loadDeploymentEntrypoint({ artifactRoot, containmentRoot })).toThrow("artifact digest mismatch");
  });
});
