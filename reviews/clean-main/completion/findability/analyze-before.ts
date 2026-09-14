#!/usr/bin/env bun
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, posix, resolve } from "node:path";
import {
  FINDABILITY_KINDS,
  loadBank,
  type FindabilityItem,
  type FindabilityKind,
} from "../../../../fleet/findability/bank.ts";

type JsonObject = Record<string, unknown>;

interface StoredItem {
  readonly id: string;
  readonly kind: FindabilityKind;
  readonly question: string;
  readonly answerPath: string;
  readonly answerAnchor: string;
  readonly returnedPath: string;
  readonly returnedAnchor: string;
  readonly exactHit: boolean;
  readonly nearHit: boolean;
  readonly anchorHit: boolean;
  readonly seconds: number;
  readonly stdoutBytes: number;
  readonly exitCode: number | null;
  readonly stderr: string;
  readonly [key: string]: unknown;
}

interface StoredResult {
  readonly schema: string;
  readonly model: string;
  readonly finder: string;
  readonly bank: string;
  readonly bankDigest: string;
  readonly worktree: string;
  readonly worktreeCommit: string;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly items: readonly StoredItem[];
  readonly totals: JsonObject;
  readonly [key: string]: unknown;
}

const repository = resolve(import.meta.dir, "../../../..");
const resultsDirectory = resolve(repository, "fleet/findability/results");
const haikuPath = resolve(resultsDirectory, "2026-09-13-0400-before-haiku.json");
const sonnetPath = resolve(resultsDirectory, "2026-09-13-0400-before-sonnet.json");
const bankPath = resolve(repository, "fleet/findability/questions.rn");
const baselineCommit = "574a5ee7a44a0e8cd1e96cee9dcb83b8186f56b9";
const scopeCommit = "94a2aa7a6e4dfb95d0e2b82e552b642e25904c14";
const reconstructionCommit = "8bc46038d3c0b6cdb7b1d63e95f63f80b53d743e";
const scopePath = "scopes/clean-main/cleanup-repairs-20260914.rn";

function sha256(bytes: string | Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function readJson(path: string): StoredResult {
  return JSON.parse(readFileSync(path, "utf8")) as StoredResult;
}

function gitBytes(commit: string, path: string): Uint8Array {
  const result = Bun.spawnSync(["git", "show", `${commit}:${path}`], {
    cwd: repository,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (result.exitCode !== 0) {
    throw new Error(`git-show-failed:${commit}:${path}:${result.stderr.toString().trim()}`);
  }
  return result.stdout;
}

function assert(value: unknown, code: string): asserts value {
  if (!value) throw new Error(`validation-failed:${code}`);
}

function rounded(value: number, places = 6): number {
  return Number(value.toFixed(places));
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? rounded((sorted[middle - 1]! + sorted[middle]!) / 2)
    : sorted[middle]!;
}

function storedCounts(items: readonly StoredItem[]) {
  const count = items.length;
  const exactHits = items.filter((item) => item.exactHit).length;
  const nearHits = items.filter((item) => item.nearHit).length;
  const anchorHits = items.filter((item) => item.anchorHit).length;
  return {
    items: count,
    exactHits,
    nearHits,
    anchorHits,
    exactRate: count === 0 ? 0 : exactHits / count,
    nearRate: count === 0 ? 0 : nearHits / count,
    anchorRate: count === 0 ? 0 : anchorHits / count,
  };
}

function assertStoredTotals(result: StoredResult): void {
  const overall = storedCounts(result.items);
  for (const key of ["items", "exactHits", "nearHits", "anchorHits", "exactRate", "nearRate", "anchorRate"] as const) {
    assert(result.totals[key] === overall[key], `${result.model}:totals:${key}`);
  }
  const seconds = Number(result.items.reduce((sum, item) => sum + item.seconds, 0).toFixed(3));
  const stdoutBytes = result.items.reduce((sum, item) => sum + item.stdoutBytes, 0);
  assert(result.totals.seconds === seconds, `${result.model}:totals:seconds`);
  assert(result.totals.stdoutBytes === stdoutBytes, `${result.model}:totals:stdoutBytes`);
  const byKind = result.totals.byKind as Record<FindabilityKind, JsonObject>;
  for (const kind of FINDABILITY_KINDS) {
    const expected = storedCounts(result.items.filter((item) => item.kind === kind));
    for (const key of ["items", "exactHits", "nearHits", "anchorHits", "exactRate", "nearRate", "anchorRate"] as const) {
      assert(byKind[kind]?.[key] === expected[key], `${result.model}:byKind:${kind}:${key}`);
    }
  }
}

function assertAligned(result: StoredResult, bankItems: readonly FindabilityItem[], expectedModel: string): void {
  assert(result.schema === "soverain/findability-result@1", `${expectedModel}:schema`);
  assert(result.model === expectedModel, `${expectedModel}:model`);
  assert(result.finder === `claude -p --model ${expectedModel} --permission-mode plan`, `${expectedModel}:finder`);
  assert(result.worktreeCommit === baselineCommit, `${expectedModel}:commit`);
  assert(result.items.length === bankItems.length, `${expectedModel}:item-count`);
  result.items.forEach((item, index) => {
    const bankItem = bankItems[index]!;
    assert(item.id === bankItem.id, `${expectedModel}:item:${index}:id`);
    assert(item.kind === bankItem.kind, `${expectedModel}:item:${item.id}:kind`);
    assert(item.question === bankItem.question, `${expectedModel}:item:${item.id}:question`);
    assert(item.answerPath === bankItem.answerPath, `${expectedModel}:item:${item.id}:answerPath`);
    assert(item.answerAnchor === bankItem.answerAnchor, `${expectedModel}:item:${item.id}:answerAnchor`);
    assert(typeof item.exactHit === "boolean", `${expectedModel}:item:${item.id}:exact-type`);
    assert(typeof item.nearHit === "boolean", `${expectedModel}:item:${item.id}:near-type`);
    assert(typeof item.anchorHit === "boolean", `${expectedModel}:item:${item.id}:anchor-type`);
    assert(!(item.exactHit && item.nearHit), `${expectedModel}:item:${item.id}:near-exclusive`);
    assert(!Object.hasOwn(item, "stdout"), `${expectedModel}:item:${item.id}:raw-stdout-absent`);
    assert(!Object.hasOwn(item, "tokens"), `${expectedModel}:item:${item.id}:tokens-absent`);
  });
  assertStoredTotals(result);
}

function byKind(result: StoredResult): Record<FindabilityKind, ReturnType<typeof storedCounts>> {
  return Object.fromEntries(
    FINDABILITY_KINDS.map((kind) => [kind, storedCounts(result.items.filter((item) => item.kind === kind))]),
  ) as Record<FindabilityKind, ReturnType<typeof storedCounts>>;
}

function armMetrics(result: StoredResult) {
  const times = result.items.map((item) => item.seconds);
  const storedFieldBytes = result.items.reduce(
    (sum, item) => sum + Buffer.byteLength(item.returnedPath) + Buffer.byteLength(item.returnedAnchor),
    0,
  );
  const stderrDigests = [...new Set(result.items.map((item) => sha256(item.stderr)))];
  return {
    model: result.model,
    finder: result.finder,
    startedAt: result.startedAt,
    finishedAt: result.finishedAt,
    worktree: result.worktree,
    worktreeCommit: result.worktreeCommit,
    storedScores: {
      overall: storedCounts(result.items),
      byKind: byKind(result),
      exactAndAnchor: result.items.filter((item) => item.exactHit && item.anchorHit).length,
      exactWithoutAnchor: result.items.filter((item) => item.exactHit && !item.anchorHit).length,
      anchorWithoutExact: result.items.filter((item) => !item.exactHit && item.anchorHit).length,
      neitherExactNorAnchor: result.items.filter((item) => !item.exactHit && !item.anchorHit).length,
    },
    timing: {
      aggregateSeconds: Number(result.totals.seconds),
      meanSeconds: rounded(times.reduce((sum, value) => sum + value, 0) / times.length),
      medianSeconds: median(times),
      minimumSeconds: Math.min(...times),
      maximumSeconds: Math.max(...times),
    },
    retainedOutput: {
      stdoutBytes: Number(result.totals.stdoutBytes),
      storedParsedFieldBytes: storedFieldBytes,
      nonFieldByteDelta: Number(result.totals.stdoutBytes) - storedFieldBytes,
      blankReturnedAnchors: result.items.filter((item) => item.returnedAnchor.length === 0).length,
      absoluteReturnedPaths: result.items.filter((item) => isAbsolute(item.returnedPath)).length,
      rawStdoutFields: result.items.filter((item) => Object.hasOwn(item, "stdout")).length,
      tokenCountFields: result.items.filter((item) => Object.hasOwn(item, "tokens")).length,
    },
    execution: {
      zeroExitCodes: result.items.filter((item) => item.exitCode === 0).length,
      nullExitCodes: result.items.filter((item) => item.exitCode === null).length,
      nonemptyStderrItems: result.items.filter((item) => item.stderr.length > 0).length,
      uniqueStderrDigests: stderrDigests,
      uniqueStderrByteLengths: [...new Set(result.items.map((item) => Buffer.byteLength(item.stderr)))],
    },
  };
}

function verifyCommitGroundTruth(items: readonly FindabilityItem[]): number {
  let verified = 0;
  for (const item of items) {
    const bytes = gitBytes(baselineCommit, item.answerPath);
    assert(new TextDecoder().decode(bytes).includes(item.answerAnchor), `ground-truth:${item.id}:anchor`);
    verified += 1;
  }
  return verified;
}

const bank = loadBank(bankPath);
const haiku = readJson(haikuPath);
const sonnet = readJson(sonnetPath);

assert(bank.digest === "05968d2b92b1fea6d621a1e075fc08388eb7dd388040c95bbffa210602e4f4d3", "bank:digest");
assert(sha256(gitBytes(baselineCommit, "fleet/findability/questions.rn")) === bank.digest, "bank:baseline-equals-current");
assert(haiku.bankDigest === bank.digest, "haiku:bank-digest");
assert(sonnet.bankDigest === bank.digest, "sonnet:bank-digest");
assertAligned(haiku, bank.items, "haiku");
assertAligned(sonnet, bank.items, "sonnet");
assert(haiku.worktreeCommit === sonnet.worktreeCommit, "arms:commit-alignment");
assert(haiku.bankDigest === sonnet.bankDigest, "arms:bank-alignment");

const verifiedGroundTruthItems = verifyCommitGroundTruth(bank.items);
const pathCounts = new Map<string, number>();
for (const item of bank.items) pathCounts.set(item.answerPath, (pathCounts.get(item.answerPath) ?? 0) + 1);
const pathWeights = [...pathCounts.entries()]
  .map(([path, items]) => ({ path, items, rate: items / bank.items.length }))
  .sort((a, b) => b.items - a.items || a.path.localeCompare(b.path));
const topFourItems = pathWeights.slice(0, 4).reduce((sum, value) => sum + value.items, 0);

const haikuById = new Map(haiku.items.map((item) => [item.id, item]));
const sonnetById = new Map(sonnet.items.map((item) => [item.id, item]));
const paired = {
  exactBoth: bank.items.filter((item) => haikuById.get(item.id)!.exactHit && sonnetById.get(item.id)!.exactHit).length,
  exactHaikuOnly: bank.items.filter((item) => haikuById.get(item.id)!.exactHit && !sonnetById.get(item.id)!.exactHit).length,
  exactSonnetOnly: bank.items.filter((item) => !haikuById.get(item.id)!.exactHit && sonnetById.get(item.id)!.exactHit).length,
  exactNeither: bank.items.filter((item) => !haikuById.get(item.id)!.exactHit && !sonnetById.get(item.id)!.exactHit).length,
};

const storedResultFiles = readdirSync(resultsDirectory).filter((name) => name.endsWith(".json")).sort();
assert(
  JSON.stringify(storedResultFiles) === JSON.stringify([
    "2026-09-13-0400-before-haiku.json",
    "2026-09-13-0400-before-sonnet.json",
  ]),
  "result-files:expected-before-pair",
);
const afterResultFiles = storedResultFiles.filter((name) => /after/i.test(name));
assert(afterResultFiles.length === 0, "after-results:absent");

const stderrDigests = [...new Set([...haiku.items, ...sonnet.items].map((item) => sha256(item.stderr)))];
assert(stderrDigests.length === 1, "stderr:one-shared-digest");
const allItems = [...haiku.items, ...sonnet.items];
assert(allItems.every((item) => item.exitCode === 0), "execution:all-zero-exit");
assert(allItems.every((item) => item.stderr.length > 0), "execution:all-stderr-nonempty");
assert(allItems.every((item) => item.stderr === allItems[0]!.stderr), "stderr:shared-bytes");
assert(allItems[0]!.stderr.includes("Permission allow rule"), "stderr:permission-rule-warning");
assert(allItems[0]!.stderr.includes("Write("), "stderr:write-pattern-warning");

const sourcePaths = [
  "fleet/findability/questions.rn",
  "fleet/findability/run.ts",
  "fleet/findability/report.ts",
  "fleet/findability/bank.ts",
] as const;
const sourceDigests = Object.fromEntries(
  sourcePaths.map((path) => [path, sha256(readFileSync(resolve(repository, path)))]),
);
const baselineSourceDigests = Object.fromEntries(
  sourcePaths.slice(0, 4).map((path) => [path, sha256(gitBytes(baselineCommit, path))]),
);
assert(sourceDigests["fleet/findability/run.ts"] === baselineSourceDigests["fleet/findability/run.ts"], "runner:baseline-equals-current");
assert(sourceDigests["fleet/findability/report.ts"] === baselineSourceDigests["fleet/findability/report.ts"], "report:baseline-equals-current");
assert(sourceDigests["fleet/findability/bank.ts"] === baselineSourceDigests["fleet/findability/bank.ts"], "bank-parser:baseline-equals-current");
const acceptancePlanPath = "plans/PLAN_clean-main-agent-experience_20260912.rn";
const acceptancePlanDigest = sha256(gitBytes(reconstructionCommit, acceptancePlanPath));
assert(sha256(readFileSync(resolve(repository, acceptancePlanPath))) === acceptancePlanDigest, "acceptance-plan:reconstruction-equals-current");

const reading = {
  schema: "soverain/findability-baseline-reading@1",
  status: "before-only",
  authority: {
    scopeCommit,
    scopePath,
    scopeDigest: sha256(gitBytes(scopeCommit, scopePath)),
  },
  evidence: {
    resultFiles: {
      haiku: {
        path: posix.relative(repository, haikuPath),
        sha256: sha256(readFileSync(haikuPath)),
      },
      sonnet: {
        path: posix.relative(repository, sonnetPath),
        sha256: sha256(readFileSync(sonnetPath)),
      },
    },
    sourceDigests,
    baselineSourceDigests,
    acceptancePlan: {
      path: acceptancePlanPath,
      reconstructionCommit,
      sha256: acceptancePlanDigest,
    },
    readmeBeforeInterpretation: {
      path: "fleet/findability/README.rn",
      reconstructionCommit,
      sha256: sha256(gitBytes(reconstructionCommit, "fleet/findability/README.rn")),
    },
    verifiedGroundTruthItems,
  },
  denominator: {
    questionItems: bank.items.length,
    uniqueQuestionIds: new Set(bank.items.map((item) => item.id)).size,
    uniqueGroundTruthPaths: pathCounts.size,
    uniqueGroundTruthAnchors: new Set(bank.items.map((item) => item.answerAnchor)).size,
    byKind: Object.fromEntries(FINDABILITY_KINDS.map((kind) => [kind, bank.items.filter((item) => item.kind === kind).length])),
    pathWeights,
    topFourPaths: pathWeights.slice(0, 4).map((value) => value.path),
    topFourItems,
    topFourRate: topFourItems / bank.items.length,
  },
  arms: {
    haiku: armMetrics(haiku),
    sonnet: armMetrics(sonnet),
  },
  pairedStoredExactFlags: {
    ...paired,
    disagreements: paired.exactHaikuOnly + paired.exactSonnetOnly,
    disagreementRate: (paired.exactHaikuOnly + paired.exactSonnetOnly) / bank.items.length,
  },
  descriptiveContrast: {
    haikuMinusSonnetExactHits: storedCounts(haiku.items).exactHits - storedCounts(sonnet.items).exactHits,
    haikuMinusSonnetExactRate: rounded(storedCounts(haiku.items).exactRate - storedCounts(sonnet.items).exactRate),
    sonnetMinusHaikuAnchorHits: storedCounts(sonnet.items).anchorHits - storedCounts(haiku.items).anchorHits,
    sonnetMinusHaikuAnchorRate: rounded(storedCounts(sonnet.items).anchorRate - storedCounts(haiku.items).anchorRate),
  },
  sharedExecutionWarning: {
    class: "claude-settings-write-permission-rule-warning",
    affectedItems: allItems.filter((item) => item.stderr.length > 0).length,
    digest: stderrDigests[0],
    byteLength: Buffer.byteLength(haiku.items[0]!.stderr),
    nonemptyLines: allItems[0]!.stderr.split("\n").filter((line) => line.length > 0).length,
    exitCodeZeroItems: allItems.filter((item) => item.exitCode === 0).length,
  },
  absentEvidence: {
    afterResultFiles,
    rawStdoutFields: [...haiku.items, ...sonnet.items].filter((item) => Object.hasOwn(item, "stdout")).length,
    tokenCountFields: [...haiku.items, ...sonnet.items].filter((item) => Object.hasOwn(item, "tokens")).length,
    storedResultFilesPerArm: {
      haiku: storedResultFiles.filter((name) => /haiku/.test(name)).length,
      sonnet: storedResultFiles.filter((name) => /sonnet/.test(name)).length,
    },
  },
  interpretationLimits: [
    "stored-flags-not-rescored",
    "two-parsed-lines-with-later-lines-ignored",
    "raw-stdout-absent",
    "token-counts-absent",
    "single-trial-per-model",
    "model-alias-not-model-revision",
    "cli-version-absent",
    "environment-digest-absent",
    "prompt-digest-absent",
    "runner-digest-not-stored-in-results",
    "bank-ground-truth-presence-not-uniqueness",
    "question-weighted-not-file-weighted",
    "near-measures-path-neighborhood",
    "anchor-is-independent-literal-second-line",
    "report-does-not-enforce-paired-provenance",
  ],
  deferred: {
    afterComparison: true,
    improvementClaim: true,
    finderSelection: true,
    sprintRegistration: true,
  },
};

const publicPath = resolve(import.meta.dir, "baseline-metrics.json");
const privatePath = resolve(repository, ".soverain-dev/clean-main-completion/findability/validation.json");
mkdirSync(dirname(publicPath), { recursive: true });
mkdirSync(dirname(privatePath), { recursive: true });
writeFileSync(publicPath, `${JSON.stringify(reading, null, 2)}\n`, "utf8");
writeFileSync(
  privatePath,
  `${JSON.stringify({
    schema: "soverain/findability-baseline-validation@1",
    validatedAt: new Date().toISOString(),
    checks: {
      resultSchemas: "pass",
      sourceAlignment: "pass",
      bankAlignment: "pass",
      itemAlignment: "pass",
      storedTotals: "pass",
      baselineGroundTruth: "pass",
      sharedStderrDigest: "pass",
      executionRecords: "pass",
      expectedBeforePair: "pass",
      afterResultsAbsent: "pass",
    },
    publicPath: posix.relative(repository, publicPath),
    publicSha256: sha256(readFileSync(publicPath)),
  }, null, 2)}\n`,
  "utf8",
);

process.stdout.write(`${posix.relative(repository, publicPath)}\n${posix.relative(repository, privatePath)}\n`);
