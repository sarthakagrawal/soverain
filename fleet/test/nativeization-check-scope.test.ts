/**
 * RED contract: per-consumer `nativeization check` scope (PLAN v2 §1 amendment, ADR-0023).
 *
 * The ratified amendment, verbatim: "Unblock is per-consumer, not global: a consumer resumes
 * draft-ahead once its replicas are frozen and classified; each capability's activation still
 * gates on parity receipt. The global exit-2 of `nativeization check` is amended to
 * per-consumer scope."
 *
 * Pinned contract:
 * 1. `fleet nativeization check <consumerId>` is the per-consumer form: exit 0 when THAT
 *    consumer is featureReady in the census, exit 2 when that consumer is blocked. Another
 *    consumer's blockage never contributes — a ready consumer exits 0 even while a
 *    higher-priority consumer is blocked. That is the amendment's point: one consumer's
 *    draft-ahead is not blocked by another's state.
 * 2. Bare `fleet nativeization check` (no consumer) KEEPS today's global aggregate unchanged:
 *    exit 2 when ANY consumer is blocked, exit 0 when none are, full status table on stdout.
 *    The amendment adds per-consumer scope to the gate a consumer consults; nothing ratified
 *    removes the global report signal, so the bare form is preserved byte-for-byte.
 * 3. Human output of the per-consumer form is scoped to that consumer's own status line
 *    (`${priority}. ${consumerId}: READY` / `... BLOCKED ${blockers.join(", ")}`, the existing
 *    line format) and names no other consumer.
 * 4. `--json` for the per-consumer form emits canonicalJson({ censusDigest, status }) where
 *    `status` is that consumer's own ConsumerNativeizationStatus OBJECT (not the global array)
 *    — the same provenance envelope as the global form, scoped; canonicalJson conventions
 *    (sorted keys, trailing newline) apply.
 * 5. An unknown consumer id is a LOUD error, never exit 2: runNativeizationCommand throws
 *    `Unknown consumer <id>.` — the exact convention of assertConsumerFeatureMayDevelop in
 *    fleet/src/nativeization.ts — and at the CLI boundary the uncaught throw exits 1 with the
 *    message on stderr and no status table on stdout. Exit 1 (usage/validation) and exit 2
 *    (BLOCKED) therefore cannot alias — the program's recorded exit-code-collision defect
 *    class. Baseline main aliases them today: `check bogus-consumer` exits 2.
 * 6. Expected surface: runNativeizationCommand gains an optional `consumerId` option (a
 *    runtime-validated string, matching the freezeRepositoryState/scanNativeizationReplicas
 *    option name), and the fleet CLI forwards positionals[2] for the check action.
 *
 * Reading note: the amendment's "frozen and classified" clause governs workflow-level
 * draft-ahead resumption (freeze/scan already carry their own exit-2s); the sentence amending
 * `nativeization check` changes the gate's SCOPE, not its readiness criterion. The criterion
 * stays census-derived featureReady — the census carries no freeze/scan state, so no materially
 * better reading exists inside the ratified sentence. Inversion ruling: no existing test
 * exercises runNativeizationCommand or the bare-check exit code, so nothing is inverted; this
 * suite pins both scopes so neither can silently regress.
 *
 * Standalone file so number_of_tests gates exactly this suite (shared-suite threshold hole is
 * a recorded program defect). Every test is RED against current main for want of the feature.
 */
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CONSUMER_PRIORITY,
  canonicalJson,
  loadNativeizationCensus,
  runNativeizationCommand,
  type ConsumerId,
} from "../src/nativeization.ts";

const ROOT = join(import.meta.dir, "../..");
const CLI = join(import.meta.dir, "../src/cli.ts");

function censusFixture(ready: readonly ConsumerId[]): string {
  const readySet = new Set<ConsumerId>(ready);
  const records = CONSUMER_PRIORITY.map((consumerId, index) => {
    const satisfied = readySet.has(consumerId);
    const outcome = [
      "{<record: consumer-outcome",
      "schema: fleet/consumer-outcome@1",
      `outcomeId: ${consumerId}.fixture-outcome`,
      `consumerId: ${consumerId}`,
      `priority: ${index + 1}`,
      `repository: github:example/${consumerId}`,
      "goal: Fixture outcome for per-consumer check scope.",
      `acceptanceCommands: bun test fixtures/${consumerId}.test.ts`,
      `requiredCandidates: ${consumerId}.fixture-capability`,
      "^fleet-nativeization>}",
    ].join("\n");
    const candidate = [
      "{<record: nativeization-candidate",
      "schema: fleet/nativeization-candidate@1",
      `candidateId: ${consumerId}.fixture-capability`,
      `consumerId: ${consumerId}`,
      "behavior: Fixture replica behavior pending nativeization.",
      `sourcePaths: fixtures/${consumerId}/replica.ts`,
      `characterizationTests: fixtures/${consumerId}/replica.test.ts`,
      "owner: fleet",
      `disposition: ${satisfied ? "consumer-domain" : "native-soverain-capability"}`,
      "nativeBoundary: fixture boundary",
      "retainedBehavior: fixture retained behavior",
      "migrationCriterion: fixture migration criterion",
      "deletionCriterion: fixture deletion criterion",
      "dependencies: none",
      `state: ${satisfied ? "characterized" : "identified"}`,
      "^fleet-nativeization>}",
    ].join("\n");
    return `${outcome}\n\n${candidate}`;
  });
  return `# Fixture census for per-consumer check scope\n\n${records.join("\n\n")}\n`;
}

function stageCensus(ready: readonly ConsumerId[]): string {
  const directory = mkdtempSync(join(tmpdir(), "soverain-nativeization-check-"));
  const path = join(directory, "census.rn");
  writeFileSync(path, censusFixture(ready));
  return path;
}

function runCaptured(options: Parameters<typeof runNativeizationCommand>[0]): { code: number; stdout: string } {
  const original = process.stdout.write;
  let stdout = "";
  process.stdout.write = ((chunk: string | Uint8Array): boolean => {
    stdout += typeof chunk === "string" ? chunk : new TextDecoder().decode(chunk);
    return true;
  }) as typeof process.stdout.write;
  try {
    return { code: runNativeizationCommand(options), stdout };
  } finally {
    process.stdout.write = original;
  }
}

function runCli(args: readonly string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync("bun", [CLI, "nativeization", ...args], { cwd: ROOT, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe("per-consumer nativeization check scope (runNativeizationCommand)", () => {
  test("scopes the check exit code to the named consumer and keeps the bare form global", () => {
    const input = stageCensus(["darksight", "shore"]);
    expect(runCaptured({ action: "check", root: ROOT, json: false, input }).code).toBe(2);
    expect(runCaptured({ action: "check", root: ROOT, json: false, input, consumerId: "darksight" }).code).toBe(0);
    expect(runCaptured({ action: "check", root: ROOT, json: false, input, consumerId: "shore" }).code).toBe(0);
    expect(runCaptured({ action: "check", root: ROOT, json: false, input, consumerId: "wholenest-studio-browser" }).code).toBe(2);
  });

  test("prints only the named consumer's own status line in human output", () => {
    const input = stageCensus(["darksight", "shore"]);
    const ready = runCaptured({ action: "check", root: ROOT, json: false, input, consumerId: "darksight" });
    expect(ready.stdout).toContain("1. darksight: READY");
    expect(ready.stdout).not.toContain("wholenest-studio-browser");
    expect(ready.stdout).not.toContain("shore");
    const blocked = runCaptured({ action: "check", root: ROOT, json: false, input, consumerId: "wholenest-studio-browser" });
    expect(blocked.stdout).toContain("2. wholenest-studio-browser: BLOCKED wholenest-studio-browser.fixture-capability:identified");
    expect(blocked.stdout).not.toContain("darksight");
  });

  test("throws Unknown consumer for an unknown consumer id instead of reporting it blocked", () => {
    const input = stageCensus(["darksight", "shore"]);
    expect(() => runCaptured({ action: "check", root: ROOT, json: false, input, consumerId: "bogus-consumer" as never }))
      .toThrow("Unknown consumer bogus-consumer.");
  });

  test("emits the consumer's own status object through canonical JSON", () => {
    const input = stageCensus(["darksight", "shore"]);
    const census = loadNativeizationCensus(ROOT, input);
    const ready = runCaptured({ action: "check", root: ROOT, json: true, input, consumerId: "darksight" });
    expect(ready.code).toBe(0);
    expect(ready.stdout).toBe(canonicalJson({
      censusDigest: census.digest,
      status: {
        consumerId: "darksight",
        priority: 1,
        outcomeId: "darksight.fixture-outcome",
        featureReady: true,
        blockers: [],
      },
    }));
    const blocked = runCaptured({ action: "check", root: ROOT, json: true, input, consumerId: "wholenest-studio-browser" });
    expect(blocked.code).toBe(2);
    expect(blocked.stdout).toBe(canonicalJson({
      censusDigest: census.digest,
      status: {
        consumerId: "wholenest-studio-browser",
        priority: 2,
        outcomeId: "wholenest-studio-browser.fixture-outcome",
        featureReady: false,
        blockers: ["wholenest-studio-browser.fixture-capability:identified"],
      },
    }));
  });
});

describe("per-consumer nativeization check scope (fleet CLI)", () => {
  test("exits 0 for a ready consumer even while a higher-priority consumer is blocked", () => {
    const input = stageCensus(["shore"]);
    const result = runCli(["check", "shore", "--input", input]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("3. shore: READY");
    expect(result.stdout).not.toContain("darksight");
  });

  test("exits 2 for a blocked consumer with its own blockers only", () => {
    const input = stageCensus(["darksight", "shore"]);
    const result = runCli(["check", "wholenest-studio-browser", "--input", input]);
    expect(result.status).toBe(2);
    expect(result.stdout).toContain("2. wholenest-studio-browser: BLOCKED wholenest-studio-browser.fixture-capability:identified");
    expect(result.stdout).not.toContain("darksight");
    expect(result.stderr).not.toContain("Unknown consumer");
  });

  test("rejects an unknown consumer with exit 1 and the error on stderr, never exit 2", () => {
    const input = stageCensus(["darksight", "shore"]);
    const result = runCli(["check", "bogus-consumer", "--input", input]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Unknown consumer bogus-consumer.");
    expect(result.stdout).not.toContain("BLOCKED");
  });

  test("keeps bare check as the unchanged global aggregate", () => {
    const input = stageCensus(["darksight", "shore"]);
    const bare = runCli(["check", "--input", input]);
    expect(bare.status).toBe(2);
    expect(bare.stdout).toContain("1. darksight: READY");
    expect(bare.stdout).toContain("2. wholenest-studio-browser: BLOCKED wholenest-studio-browser.fixture-capability:identified");
    expect(bare.stdout).toContain("8. bshown: BLOCKED bshown.fixture-capability:identified");
    const scoped = runCli(["check", "darksight", "--input", input]);
    expect(scoped.status).toBe(0);
  });

  test("exits 0 in both scopes once every consumer is ready", () => {
    const input = stageCensus([...CONSUMER_PRIORITY]);
    const bare = runCli(["check", "--input", input]);
    expect(bare.status).toBe(0);
    expect(bare.stdout).toContain("8. bshown: READY");
    const scoped = runCli(["check", "bshown", "--input", input]);
    expect(scoped.status).toBe(0);
    expect(scoped.stdout).toContain("8. bshown: READY");
    expect(scoped.stdout).not.toContain("darksight");
  });

  test("carries the consumer's own status object through --json at the CLI boundary", () => {
    const input = stageCensus(["darksight", "shore"]);
    const census = loadNativeizationCensus(ROOT, input);
    const result = runCli(["check", "shore", "--input", input, "--json"]);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(canonicalJson({
      censusDigest: census.digest,
      status: {
        consumerId: "shore",
        priority: 3,
        outcomeId: "shore.fixture-outcome",
        featureReady: true,
        blockers: [],
      },
    }));
  });
});
