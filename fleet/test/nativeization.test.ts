import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freezeRepositoryState, repositoryFreezeRn } from "../src/nativeization-freeze.ts";
import { nativeizationScanRn, scanNativeizationReplicas } from "../src/nativeization-scan.ts";
import { markdownProfile, parseDocument } from "../../packages/renown-core/src/index.ts";
import {
  CONSUMER_PRIORITY,
  assertCommitDemandTrailers,
  assertConsumerFeatureMayDevelop,
  canonicalJson,
  consumerOutcomeDigest,
  createCapabilityDemand,
  loadNativeizationCensus,
  loadNativeizationCensusSource,
  nativeizationStatus,
  nextNativeizationWork,
  parseNativeizationCensus,
  parseCapabilityDemandRn,
  scheduleNativeizationWork,
  sha256,
  validateCapabilityDemand,
  validateCompatibilityReceiptV2,
  validateMigrationParityReceipt,
} from "../src/nativeization.ts";

const ROOT = join(import.meta.dir, "../..");
function censusSource(): string {
  return loadNativeizationCensusSource(ROOT);
}

describe("consumer-led nativeization census", () => {
  // Author-path amendment under the standing inverted-assertion rule (DECISIONS.md, R1-close
  // instances): Sarthak's O7 ruling (2026-08-20, ADR-0023 program) absorbs Rough Harbors, RSG,
  // and Press as census consumers appended at priorities 9/10/11, inverting the [1..8] priority
  // pin to [1..11] and the 37-record census-shape pin to 40 (three consumer-outcome records
  // added; candidate count 29 is unchanged — the three are honestly uncharacterized). Full
  // contract: fleet/test/nativeization-census-absorption.test.ts.
  test("pins all eleven consumers in the required tie-breaking order", () => {
    const census = loadNativeizationCensus(ROOT);
    expect(census.outcomes.map((outcome) => outcome.consumerId)).toEqual([...CONSUMER_PRIORITY]);
    expect(census.outcomes.map((outcome) => outcome.priority)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(census.candidates.length).toBe(29);
    expect(censusSource().match(/record: (?:consumer-outcome|nativeization-candidate)/gu)?.length).toBe(40);
    expect(census.digest).toMatch(/^[0-9a-f]{64}$/);
  });

  test("blocks every product feature while nativeization candidates remain", () => {
    const census = loadNativeizationCensus(ROOT);
    const status = nativeizationStatus(census);
    expect(status.every((item) => !item.featureReady)).toBe(true);
    expect(status[0]?.blockers).toEqual([
      "darksight.renown-workbench:identified",
      "darksight.rnd-authoring:identified",
      "darksight.lsp-settings:identified",
    ]);
    expect(() => assertConsumerFeatureMayDevelop(census, "darksight")).toThrow("feature development is blocked");
  });

  test("schedules Darksight first and Wholenest when Darksight is already active", () => {
    const census = loadNativeizationCensus(ROOT);
    expect(nextNativeizationWork(census)).toEqual({
      kind: "nativeization",
      phase: "characterize-consumer",
      mutates: "consumer",
      consumerId: "darksight",
      outcomeId: "darksight.standalone-authoring",
      candidateId: "darksight.renown-workbench",
      owner: "renown",
    });
    expect(nextNativeizationWork(census, { activeConsumers: ["darksight"] })?.consumerId).toBe("wholenest-studio-browser");
    expect(nextNativeizationWork(census, { nativeWriterActive: true })?.phase).toBe("characterize-consumer");
    expect(scheduleNativeizationWork(census).map((item) => [item.consumerId, item.phase, item.mutates])).toEqual([
      ["darksight", "characterize-consumer", "consumer"],
      ["wholenest-studio-browser", "characterize-consumer", "consumer"],
      ["shellvibes", "governance-approval", "none"],
    ]);
  });

  test("rejects census drift, extra fields, and the wrong priority", () => {
    const source = censusSource();
    expect(() => parseNativeizationCensus(source.replace("priority: 1", "priority: 2"))).toThrow("darksight priority must be 1");
    expect(() => parseNativeizationCensus(source.replace("repository: github:sarthakagrawal/darksight", "repository: github:sarthakagrawal/darksight\nextra: forbidden"))).toThrow("unknown field extra");
    expect(() => parseNativeizationCensus(source.replace("dependencies: none\nstate: identified", "dependencies: missing.candidate\nstate: identified"))).toThrow("depends on missing candidate");
    expect(() => parseNativeizationCensus(source.replace("dependencies: none\nstate: identified", "dependencies: darksight.lsp-settings\nstate: identified"))).toThrow("dependency cycle");
  });

  test("keeps nativeization authority in Renown and RND files", () => {
    const nativeizationRoot = join(ROOT, "fleet/nativeization");
    const files: string[] = [];
    const visit = (directory: string): void => {
      for (const name of readdirSync(directory)) {
        const path = join(directory, name);
        if (statSync(path).isDirectory()) visit(path);
        else files.push(path);
      }
    };
    visit(nativeizationRoot);
    expect(files.filter((path) => path.endsWith(".md") || path.endsWith(".json"))).toEqual([]);
    const governance = readFileSync(join(nativeizationRoot, "consumer-led-governance-demand.rn"), "utf8");
    expect(parseDocument(governance, { documentId: "consumer-led-governance-demand.rn" as never, profile: markdownProfile }).ok).toBe(true);
  });
});

describe("nativeization demands and receipts", () => {
  test("binds capability demand bytes to the consumer outcome", () => {
    const census = loadNativeizationCensus(ROOT);
    const outcome = census.outcomes[0];
    expect(outcome).toBeDefined();
    const demand = createCapabilityDemand({
      demandId: "darksight.renown-workbench-demand",
      outcomeId: outcome?.outcomeId as string,
      candidateId: "darksight.renown-workbench",
      consumerId: "darksight",
      owner: "renown",
      nativeBoundary: "public Renown workbench and authoring exports",
      failingFixture: "products/darksight/test/rnd-workbench.test.ts",
      prohibition: "No product-local workbench authority or product-to-product import",
      acceptanceCommand: "bun test products/darksight/test/rnd-workbench.test.ts products/darksight/test/editor-language.test.ts",
      consumerOutcomeDigest: consumerOutcomeDigest(outcome as NonNullable<typeof outcome>),
    });
    expect(validateCapabilityDemand(demand)).toEqual(demand);
    expect(() => validateCapabilityDemand({ ...demand, prohibition: "tampered" })).toThrow("does not match its content");
    const recorded = parseCapabilityDemandRn(readFileSync(join(ROOT, "fleet/nativeization/demands/darksight-renown-workbench.rn"), "utf8"));
    expect(recorded).toEqual(demand);
    const commitMessage = `renown: native workbench\n\nConsumer-Outcome-Digest: ${demand.consumerOutcomeDigest}\nCapability-Demand-Digest: ${demand.capabilityDemandDigest}\n`;
    expect(() => assertCommitDemandTrailers(commitMessage, demand)).not.toThrow();
    expect(() => assertCommitDemandTrailers(`${commitMessage}Capability-Demand-Digest: ${demand.capabilityDemandDigest}\n`, demand)).toThrow("exactly one");
  });

  test("requires parity, duplicate deletion evidence, and a negative scan", () => {
    const oldResultDigest = sha256("same result");
    const base = {
      schema: "fleet/migration-parity-receipt@1",
      receiptId: "darksight.workbench-parity",
      candidateId: "darksight.renown-workbench",
      consumerId: "darksight",
      consumerOutcomeDigest: sha256("outcome"),
      capabilityDemandDigest: sha256("demand"),
      stackTreeDigest: sha256("stack"),
      consumerTreeDigest: sha256("consumer"),
      oldImplementationDigest: sha256("old"),
      nativeImplementationDigest: sha256("native"),
      fixtureDigests: [sha256("fixture")],
      oldResultDigest,
      nativeResultDigest: oldResultDigest,
      removedPaths: ["products/darksight/web/rnd-workbench.js"],
      negativeScanPassed: true,
      observedAt: "2026-08-19T12:00:00Z",
      result: "pass",
    } as const;
    expect(validateMigrationParityReceipt(base)).toEqual(base);
    expect(() => validateMigrationParityReceipt({ ...base, nativeResultDigest: sha256("different") })).toThrow("byte-identical");
    expect(() => validateMigrationParityReceipt({ ...base, negativeScanPassed: false })).toThrow("negative scan");
    expect(() => validateMigrationParityReceipt({ ...base, removedPaths: [] })).toThrow("must not be empty");
  });

  test("closes CompatibilityReceiptV2 and requires every digest class", () => {
    const digest = sha256("evidence");
    const receipt = {
      schema: "fleet/compatibility-receipt@2",
      receiptId: "darksight.compatibility",
      outcomeId: "darksight.standalone-authoring",
      consumerId: "darksight",
      consumerOutcomeDigest: digest,
      capabilityDemandDigests: [digest],
      consumerCommitDigest: digest,
      consumerTreeDigest: digest,
      stackCommitDigest: digest,
      stackTreeDigest: digest,
      projectionDigests: [digest],
      commandDigests: [digest],
      artifactDigests: [digest],
      migrationParityReceiptDigests: [digest],
      observedAt: "2026-08-19T12:00:00.000Z",
      result: "pass",
    } as const;
    expect(validateCompatibilityReceiptV2(receipt)).toEqual(receipt);
    expect(() => validateCompatibilityReceiptV2({ ...receipt, extra: true })).toThrow("must be removed");
    expect(() => validateCompatibilityReceiptV2({ ...receipt, projectionDigests: [] })).toThrow("must not be empty");
    expect(canonicalJson(receipt)).toEndWith("\n");
  });
});

describe("consumer source freeze", () => {
  test("captures committed, staged, unstaged, and untracked bytes without contents", () => {
    const source = mkdtempSync(join(tmpdir(), "soverain-nativeization-freeze-"));
    mkdirSync(join(source, "nested"));
    writeFileSync(join(source, "tracked.txt"), "committed\n");
    execFileSync("git", ["-C", source, "init", "-q"]);
    execFileSync("git", ["-C", source, "config", "user.name", "Fleet Test"]);
    execFileSync("git", ["-C", source, "config", "user.email", "fleet-test@example.invalid"]);
    execFileSync("git", ["-C", source, "add", "tracked.txt"]);
    execFileSync("git", ["-C", source, "commit", "-qm", "base"]);
    writeFileSync(join(source, "tracked.txt"), "unstaged secret marker\n");
    writeFileSync(join(source, "staged.txt"), "staged secret marker\n");
    execFileSync("git", ["-C", source, "add", "staged.txt"]);
    writeFileSync(join(source, "nested/untracked.txt"), "untracked secret marker\n");

    const freeze = freezeRepositoryState({
      consumerId: "darksight",
      source,
      authorityRoot: ROOT,
      devRoot: join(ROOT, ".."),
      now: "2026-08-19T12:00:00Z",
    });
    expect(freeze.headCommit).toMatch(/^[0-9a-f]{40,64}$/);
    expect(freeze.paths.map((path) => [path.path, path.gitState])).toEqual([
      ["nested/untracked.txt", "??"],
      ["staged.txt", "A "],
      ["tracked.txt", " M"],
    ]);
    expect(freeze.stagedPatchDigest).not.toBe(sha256(""));
    expect(freeze.unstagedPatchDigest).not.toBe(sha256(""));
    expect(freeze.freezeDigest).toMatch(/^[0-9a-f]{64}$/);
    const rn = repositoryFreezeRn(freeze);
    expect(rn).toContain("record: repository-freeze");
    expect(rn).toContain("record: frozen-git-status");
    expect(rn).not.toContain("secret marker");
  });
});

describe("replica discovery", () => {
  test("classifies known source paths and blocks newly discovered stack replicas", () => {
    const source = mkdtempSync(join(tmpdir(), "soverain-nativeization-scan-"));
    mkdirSync(join(source, "src"));
    writeFileSync(join(source, "src/catalog.ts"), "export function canonicalJson(value: unknown) { return JSON.stringify(value); }\n");
    writeFileSync(join(source, "package.json"), '{"dependencies":{"@soverain/canonical":"file:../soverain/packages/canonical"}}\n');
    const scan = scanNativeizationReplicas({
      consumerId: "darksight",
      source,
      pathPrefix: "products/darksight",
      census: loadNativeizationCensus(ROOT),
      sourceLabel: "test:darksight",
      now: "2026-08-19T12:00:00Z",
    });
    expect(scan.findings).toHaveLength(2);
    expect(scan.findings.find((item) => item.path.endsWith("src/catalog.ts"))?.classifiedBy).toContain("darksight.renown-workbench");
    expect(scan.unclassified).toEqual([
      expect.objectContaining({ ruleId: "legacy-soverain-authority", path: "products/darksight/package.json" }),
    ]);
    expect(scan.result).toBe("blocked");
    expect(nativeizationScanRn(scan)).not.toContain("packages/canonical\"}");
  });
});
