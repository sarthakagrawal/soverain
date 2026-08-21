/**
 * RED contract: census absorption of Rough Harbors, RSG, and Press (O7 ruling, PLAN v2 / ADR-0023 program).
 *
 * The ruling, verbatim (Sarthak, O7, 2026-08-20): "move Rough Harbors, RSG, Press to census
 * consumers, make them same priority as others that were listed". Adopted reading: the three
 * join CONSUMER_PRIORITY and the census as first-class consumers with real priority slots,
 * appended in his named order — rough-harbors=9, rsg=10, press=11.
 *
 * Pinned design:
 *
 * (a) First-class rows. CONSUMER_PRIORITY appends "rough-harbors", "rsg", "press" after the
 *     existing eight (priorities derive from position: 9, 10, 11). The census carries one
 *     fleet/consumer-outcome@1 record per new consumer, loadable through the same RND path,
 *     and `nativeization check <id>` works per-consumer for each (existing per-consumer scope,
 *     ADR-0023 amendment). The arktype consumerId union widens to match.
 *
 * (b) Honest uncharacterized records. No census characterization pass has run over these
 *     repos, so the records must not pretend otherwise. Goals are the superseded plan's own
 *     words (dev_plan.rn, "M15 — Rough Harbors" / "M16 — RSG" / "M17 — Press"; light
 *     record-format editing only). Repositories are the observed git remotes, read 2026-08-20:
 *       rough_harbors  origin git@github.com:sarthakagrawal/rough_harbors.git -> github:sarthakagrawal/rough_harbors
 *       feedmind (rsg) NO remote configured -> fallback github:sarthakagrawal/feedmind
 *       spectastic (press) origin git@github.com:theyankeetiger/spectastic.git -> github:theyankeetiger/spectastic
 *
 * (c) The uncharacterized form is the `none` pair, and only the pair. splitList already maps
 *     the literal `none` to []; today parseOutcome then rejects the empty lists. The pinned
 *     widening: a consumer outcome may declare `acceptanceCommands: none` AND
 *     `requiredCandidates: none` together — the honest statement that neither candidates nor
 *     mechanized acceptance exist before characterization (rough_harbors/README-AI.md §20 is
 *     prose criteria, not commands; feedmind is the artifact being rebuilt; the Press outcome
 *     extends spectastic beyond its current pipeline). One-sided `none` is rejected loudly
 *     (error contains "must pair acceptanceCommands: none with requiredCandidates: none") so a
 *     half-specified record cannot parse. A fabricated candidate id — or a candidate with
 *     invented sourcePaths/characterizationTests — is NOT an acceptable alternative.
 *     Census cross-checks: an outcome with empty requiredCandidates is exempt from the
 *     "must have at least one nativeization candidate" rule; the existing "owned candidate
 *     must be required" rule stays, which forces such a consumer to own zero candidates.
 *     Status honesty: an uncharacterized consumer is NEVER featureReady; its blockers are
 *     exactly ["census:uncharacterized"], and assertConsumerFeatureMayDevelop throws for it.
 *     Lifecycle: nextNativeizationWork surfaces a new work-item variant for it —
 *       { kind: "consumer-census", phase: "characterize-consumer", mutates: "consumer",
 *         consumerId, outcomeId }
 *     — after all higher-priority consumers are active, in priority order. mutates "consumer"
 *     because characterization is work in that consumer's repo (freeze/scan/characterize),
 *     matching the existing characterize-consumer phase; the variant has no candidateId
 *     because none exists yet.
 *
 * (d) The census digest changes by construction (three new outcome records enter the digest
 *     preimage). The governance demand's censusDigest field
 *     (fleet/nativeization/consumer-led-governance-demand.rn) is a census-AT-FILING historical
 *     pin — it recorded the 8-consumer census digest and is NOT asserted equal to the new
 *     digest; this suite asserts the recorded literal is preserved and that the absorbed
 *     digest departs from it. parseCapabilityDemandRn re-verification is unchanged: the
 *     darksight capability demand binds darksight's outcome BYTES, which absorption must not
 *     touch.
 *
 * (e) Container integrity. Each new consumer lands as one part file under
 *     fleet/nativeization/nativeization-census.rnd.parts/, bound the way the RndEngine binds
 *     every member: .renown/sequences.json maps its sequenceId to the part path with
 *     currentBlob = git blob hash of the part bytes (sha1 of "blob <len>\0<bytes>", byte-equal
 *     to `git hash-object`, computed in-process here per the standing no-git-against-dev-repo
 *     rule), and the census .rnd manifest pins the same blob (pinnedBlob = currentBlob, i.e.
 *     looseState "current"). Candidate count stays 29 — absorption adds outcomes only.
 *
 * Sibling author-path amendments in fleet/test/nativeization.test.ts (standing
 * inverted-assertion rule, DECISIONS.rn R1-close instances): the [1..8] priority pin inverts
 * to [1..11] and the 37-record census-shape pin inverts to 40. Candidate-count 29 and the
 * schedule-front pins survive by construction. nativeization-check-scope.test.ts needs no
 * amendment: its fixtures derive from CONSUMER_PRIORITY and its literal lines name priorities
 * 1-8, which appending preserves.
 *
 * Standalone file so number_of_tests gates exactly this suite. Every test is RED against
 * current main for want of the three consumers; none is vacuous.
 */
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { RndEngine } from "../../packages/renown-rnd/src/index.ts";
import {
  CONSUMER_PRIORITY,
  assertConsumerFeatureMayDevelop,
  canonicalJson,
  consumerOutcomeDigest,
  loadNativeizationCensus,
  nativeizationStatus,
  nextNativeizationWork,
  parseCapabilityDemandRn,
  parseNativeizationCensus,
  runNativeizationCommand,
  sha256,
  type ConsumerId,
} from "../src/nativeization.ts";

const ROOT = join(import.meta.dir, "../..");
const CLI = join(import.meta.dir, "../src/cli.ts");
const PARTS_DIR = join(ROOT, "fleet/nativeization/nativeization-census.rnd.parts");
const PARTS_PREFIX = "fleet/nativeization/nativeization-census.rnd.parts";
const GOVERNANCE_DEMAND = join(ROOT, "fleet/nativeization/consumer-led-governance-demand.rn");
const CAPABILITY_DEMAND = join(ROOT, "fleet/nativeization/demands/darksight-renown-workbench.rn");

/** The census digest the governance demand recorded at filing time (8-consumer census). */
const PRE_ABSORPTION_CENSUS_DIGEST = "22a3c6f2d5119c4232c885d4b411e26bb202901e49ddcf607510b33b66986253";

const PRIOR_CONSUMERS = [
  "darksight",
  "wholenest-studio-browser",
  "shore",
  "shellvibes",
  "breel",
  "athena",
  "salt-anglers",
  "bshown",
] as const;

const cid = (value: string): ConsumerId => value as ConsumerId;

/** Exact expected records for the three absorbed consumers (design pins (a)+(b)). */
const ABSORBED = [
  {
    schema: "fleet/consumer-outcome@1",
    outcomeId: "rough-harbors.reknown-base-app",
    consumerId: "rough-harbors",
    priority: 9,
    repository: "github:sarthakagrawal/rough_harbors",
    goal: "Reknown as the base app; Ship's-Log saves to Mesmer atomization as spectacles; Written as per-user search; acceptance per rough_harbors README-AI section 20.",
    acceptanceCommands: [],
    requiredCandidates: [],
  },
  {
    schema: "fleet/consumer-outcome@1",
    outcomeId: "rsg.feedmind-rebuild",
    consumerId: "rsg",
    priority: 10,
    repository: "github:sarthakagrawal/feedmind",
    goal: "Feedmind rebuild, TS-local-first: feeds as desks; per-source verbatim/summarize/analyze grants; preferences as spectacles.",
    acceptanceCommands: [],
    requiredCandidates: [],
  },
  {
    schema: "fleet/consumer-outcome@1",
    outcomeId: "press.spectastic-extension",
    consumerId: "press",
    priority: 11,
    repository: "github:theyankeetiger/spectastic",
    goal: "Extend the spectastic pipeline: memore-backed tooling knowledge; sprint decomposition of buildable ideas; simulated users as shareable persona spectacles; debates under harkness knowledge boundaries.",
    acceptanceCommands: [],
    requiredCandidates: [],
  },
] as const;

/** git blob identity of file bytes, byte-equal to `git hash-object <file>`. */
function gitBlobSha1(bytes: Buffer): string {
  return createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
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

/**
 * Synthetic 11-consumer census: eight characterized fixture consumers (one identified
 * fixture capability each, mirroring nativeization-check-scope.test.ts) plus the three
 * absorbed consumers in the honest none/none uncharacterized form.
 */
function absorptionFixture(options: { readonly omitCandidateOf?: string; readonly addCandidateOf?: string } = {}): string {
  const candidateBlock = (consumerId: string): string => [
    "{<record: nativeization-candidate",
    "schema: fleet/nativeization-candidate@1",
    `candidateId: ${consumerId}.fixture-capability`,
    `consumerId: ${consumerId}`,
    "behavior: Fixture replica behavior pending nativeization.",
    `sourcePaths: fixtures/${consumerId}/replica.ts`,
    `characterizationTests: fixtures/${consumerId}/replica.test.ts`,
    "owner: fleet",
    "disposition: native-soverain-capability",
    "nativeBoundary: fixture boundary",
    "retainedBehavior: fixture retained behavior",
    "migrationCriterion: fixture migration criterion",
    "deletionCriterion: fixture deletion criterion",
    "dependencies: none",
    "state: identified",
    "^fleet-nativeization>}",
  ].join("\n");
  const characterized = PRIOR_CONSUMERS.map((consumerId, index) => {
    const outcome = [
      "{<record: consumer-outcome",
      "schema: fleet/consumer-outcome@1",
      `outcomeId: ${consumerId}.fixture-outcome`,
      `consumerId: ${consumerId}`,
      `priority: ${index + 1}`,
      `repository: github:example/${consumerId}`,
      "goal: Fixture outcome for census absorption.",
      `acceptanceCommands: bun test fixtures/${consumerId}.test.ts`,
      `requiredCandidates: ${consumerId}.fixture-capability`,
      "^fleet-nativeization>}",
    ].join("\n");
    return options.omitCandidateOf === consumerId ? outcome : `${outcome}\n\n${candidateBlock(consumerId)}`;
  });
  const uncharacterized = ["rough-harbors", "rsg", "press"].map((consumerId, index) => {
    const outcome = [
      "{<record: consumer-outcome",
      "schema: fleet/consumer-outcome@1",
      `outcomeId: ${consumerId}.fixture-outcome`,
      `consumerId: ${consumerId}`,
      `priority: ${index + 9}`,
      `repository: github:example/${consumerId}`,
      "goal: Fixture uncharacterized outcome awaiting a census characterization pass.",
      "acceptanceCommands: none",
      "requiredCandidates: none",
      "^fleet-nativeization>}",
    ].join("\n");
    return options.addCandidateOf === consumerId ? `${outcome}\n\n${candidateBlock(consumerId)}` : outcome;
  });
  return `# Fixture census for absorption of the three uncharacterized consumers\n\n${[...characterized, ...uncharacterized].join("\n\n")}\n`;
}

describe("census absorption: priority ladder and honest records", () => {
  test("CONSUMER_PRIORITY appends rough-harbors, rsg, press at 9, 10, 11", () => {
    expect(CONSUMER_PRIORITY.length as number).toBe(11);
    expect([...CONSUMER_PRIORITY] as unknown).toEqual([...PRIOR_CONSUMERS, "rough-harbors", "rsg", "press"]);
  });

  test("the absorbed census loads eleven consumers with the pinned honest records and no fabricated candidates", () => {
    const census = loadNativeizationCensus(ROOT);
    expect(census.outcomes.length).toBe(11);
    expect(census.candidates.length).toBe(29);
    expect(census.outcomes.slice(8) as unknown).toEqual(ABSORBED);
  });

  test("the census digest self-derives and departs the pre-absorption pin held by the governance demand", () => {
    const census = loadNativeizationCensus(ROOT);
    expect(census.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(census.digest).toBe(sha256(canonicalJson({
      schema: "fleet/nativeization-census@1",
      outcomes: census.outcomes,
      candidates: census.candidates,
    })));
    const recorded = /censusDigest: ([0-9a-f]{64})/u.exec(readFileSync(GOVERNANCE_DEMAND, "utf8"))?.[1];
    // Historical census-at-filing pin: preserved verbatim, and NOT equal to the new digest.
    expect(recorded).toBe(PRE_ABSORPTION_CENSUS_DIGEST);
    expect(census.digest).not.toBe(PRE_ABSORPTION_CENSUS_DIGEST);
  });

  test("absorption preserves darksight's outcome bytes bound by the standing capability demand", () => {
    const census = loadNativeizationCensus(ROOT);
    expect(census.outcomes.length).toBe(11);
    const darksight = census.outcomes[0];
    expect(darksight?.consumerId).toBe(cid("darksight"));
    const demand = parseCapabilityDemandRn(readFileSync(CAPABILITY_DEMAND, "utf8"));
    expect(demand.consumerOutcomeDigest).toBe(consumerOutcomeDigest(darksight as NonNullable<typeof darksight>));
  });
});

describe("census absorption: uncharacterized lifecycle honesty", () => {
  test("uncharacterized consumers are never featureReady and feature development stays blocked", () => {
    const status = nativeizationStatus(loadNativeizationCensus(ROOT));
    for (const expected of ABSORBED) {
      const entry = status.find((item) => item.consumerId === cid(expected.consumerId));
      expect(entry as unknown).toEqual({
        consumerId: expected.consumerId,
        priority: expected.priority,
        outcomeId: expected.outcomeId,
        featureReady: false,
        blockers: ["census:uncharacterized"],
      });
      expect(() => assertConsumerFeatureMayDevelop(loadNativeizationCensus(ROOT), cid(expected.consumerId)))
        .toThrow("feature development is blocked by census:uncharacterized");
    }
  });

  test("characterize-consumer work surfaces for the three in priority order via nextNativeizationWork", () => {
    const census = loadNativeizationCensus(ROOT);
    const prior = PRIOR_CONSUMERS.map(cid);
    expect(nextNativeizationWork(census, { activeConsumers: prior }) as unknown).toEqual({
      kind: "consumer-census",
      phase: "characterize-consumer",
      mutates: "consumer",
      consumerId: "rough-harbors",
      outcomeId: "rough-harbors.reknown-base-app",
    });
    expect(nextNativeizationWork(census, { activeConsumers: [...prior, cid("rough-harbors")] }) as unknown).toEqual({
      kind: "consumer-census",
      phase: "characterize-consumer",
      mutates: "consumer",
      consumerId: "rsg",
      outcomeId: "rsg.feedmind-rebuild",
    });
    expect(nextNativeizationWork(census, { activeConsumers: [...prior, cid("rough-harbors"), cid("rsg")] })?.consumerId)
      .toBe(cid("press"));
    expect(nextNativeizationWork(census, { activeConsumers: [...prior, cid("rough-harbors"), cid("rsg"), cid("press")] }))
      .toBeNull();
  });

  test("the parser admits the uncharacterized none/none form only as a pair", () => {
    const census = parseNativeizationCensus(absorptionFixture());
    expect(census.outcomes.length).toBe(11);
    expect(census.candidates.length).toBe(8);
    const uncharacterized = census.outcomes.slice(8);
    for (const outcome of uncharacterized) {
      expect(outcome?.acceptanceCommands).toEqual([]);
      expect(outcome?.requiredCandidates).toEqual([]);
    }
    // One-sided `none` is a half-specified record and must be rejected loudly.
    expect(() => parseNativeizationCensus(
      absorptionFixture().replace("acceptanceCommands: none", "acceptanceCommands: bun test fixtures/rough-harbors.test.ts"),
    )).toThrow("must pair acceptanceCommands: none with requiredCandidates: none");
    expect(() => parseNativeizationCensus(
      absorptionFixture().replace("requiredCandidates: none", "requiredCandidates: rough-harbors.fixture-capability"),
    )).toThrow("must pair acceptanceCommands: none with requiredCandidates: none");
  });

  test("the zero-candidate exemption is scoped exactly to empty requiredCandidates", () => {
    // A characterized consumer still cannot lose its candidates.
    expect(() => parseNativeizationCensus(absorptionFixture({ omitCandidateOf: "bshown" })))
      .toThrow("bshown must have at least one nativeization candidate");
    // An uncharacterized consumer cannot own a candidate it does not require.
    expect(() => parseNativeizationCensus(absorptionFixture({ addCandidateOf: "press" })))
      .toThrow("press.fixture-outcome does not require owned candidate press.fixture-capability");
  });
});

describe("census absorption: container and command surfaces", () => {
  test("each new consumer's part file binds into sequences.json and the .rnd manifest by git blob", () => {
    const partNames = readdirSync(PARTS_DIR).filter((name) => name.endsWith(".rn"));
    const index = JSON.parse(readFileSync(join(ROOT, ".renown/sequences.json"), "utf8")) as {
      readonly sequences: Record<string, { readonly path: string | null; readonly currentBlob: string }>;
    };
    const manifest = JSON.parse(readFileSync(join(ROOT, "fleet/nativeization/nativeization-census.rnd"), "utf8")) as {
      readonly members: readonly { readonly sequenceId: string; readonly pinnedBlob: string }[];
    };
    for (const expected of ABSORBED) {
      const matches = partNames.filter((name) => {
        const text = readFileSync(join(PARTS_DIR, name), "utf8");
        return text.includes("record: consumer-outcome") && text.includes(`\nconsumerId: ${expected.consumerId}\n`);
      });
      expect(matches).toHaveLength(1);
      const name = matches[0] as string;
      expect(name).toMatch(/^renown-1-1-record-consumer--[0-9a-f]{8}(?:-[0-9a-f]{4})?\.rn$/);
      const entry = Object.entries(index.sequences).find(([, value]) => value.path === `${PARTS_PREFIX}/${name}`);
      expect(entry).toBeDefined();
      const [sequenceId, binding] = entry as NonNullable<typeof entry>;
      expect(name).toContain(`--${sequenceId.slice(0, 8)}`);
      expect(binding.currentBlob).toBe(gitBlobSha1(readFileSync(join(PARTS_DIR, name))));
      const member = manifest.members.find((item) => item.sequenceId === sequenceId);
      expect(member?.pinnedBlob).toBe(binding.currentBlob);
    }
  });

  test("the census container opens with every member current and eleven consumer-outcome members", () => {
    const engine = new RndEngine();
    const opened = engine.openRnd(join(ROOT, "fleet/nativeization/nativeization-census.rnd"));
    expect(opened.ok).toBe(true);
    if (!opened.ok) throw new Error(opened.message);
    const snapshot = opened.value;
    expect(snapshot.kind).toBe("v2");
    if (snapshot.kind !== "v2") throw new Error("census container must be a v2 RND document");
    for (const member of snapshot.members) expect(member.looseState).toBe("current");
    expect(snapshot.members.filter((member) => member.pinnedSource.includes("record: consumer-outcome"))).toHaveLength(11);
    expect(snapshot.members).toHaveLength(40);
  });

  test("per-consumer nativeization check reaches each absorbed consumer with an honest BLOCKED line", () => {
    for (const expected of ABSORBED) {
      const result = runCaptured({ action: "check", root: ROOT, json: false, consumerId: expected.consumerId });
      expect(result.code).toBe(2);
      expect(result.stdout).toBe(`${expected.priority}. ${expected.consumerId}: BLOCKED census:uncharacterized\n`);
    }
  });

  test("the fleet CLI census and per-consumer check operate end-to-end over the absorbed census", () => {
    const census = loadNativeizationCensus(ROOT);
    const censusResult = runCli(["census"]);
    expect(censusResult.status).toBe(0);
    expect(censusResult.stdout).toBe(`11 consumers; 29 candidates; sha256:${census.digest}\n`);
    const pressResult = runCli(["check", "press"]);
    expect(pressResult.status).toBe(2);
    expect(pressResult.stdout).toBe("11. press: BLOCKED census:uncharacterized\n");
    const rsgResult = runCli(["check", "rsg", "--json"]);
    expect(rsgResult.status).toBe(2);
    expect(rsgResult.stdout).toBe(canonicalJson({
      censusDigest: census.digest,
      status: {
        consumerId: "rsg",
        priority: 10,
        outcomeId: "rsg.feedmind-rebuild",
        featureReady: false,
        blockers: ["census:uncharacterized"],
      },
    }));
  });
});
