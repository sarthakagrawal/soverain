import { expect, test } from "bun:test";
import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  assertPostCommitState,
  captureValidatedTaskState,
  inspectGeneratedTaskStatus,
  predictPostCommitState,
} from "../approved-20260914/signing/governance-phase-one.ts";

const LIVE_ROOT = "/Users/atlantic-01/dev/soverain2/.worktrees/clean-main";
const CAPTURE_ROOT = join(LIVE_ROOT, ".soverain-dev/clean-main-completion/signing-task-state-repair-20260915/root/failure-capture");
const OWNER_ROOT = process.env.SOVERAIN_TASK_STATE_FIXTURE_OWNER ?? "";
const FIXTURE_ROOT = join(OWNER_ROOT, "repo");
const TEMPORARY_ROOT = join(OWNER_ROOT, "tmp");
const RECEIPT_PATH = join(OWNER_ROOT, "task-state-fixture-receipt.json");

function invariant(value: unknown, code: string): asserts value {
  if (!value) throw new Error(code);
}

function sha256(value: Uint8Array | string): string {
  return createHash("sha256").update(value).digest("hex");
}

function fileSha256(path: string): string {
  return sha256(readFileSync(path));
}

function gitEnvironment(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = { ...process.env };
  for (const key of Object.keys(environment)) {
    if (["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_COMMON_DIR", "GIT_PREFIX", "GIT_CONFIG_COUNT", "GIT_CONFIG_PARAMETERS", "GIT_REPLACE_REF_BASE"].includes(key) || /^GIT_CONFIG_(KEY|VALUE)_\d+$/.test(key)) delete environment[key];
  }
  return {
    ...environment,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_OPTIONAL_LOCKS: "0",
    GIT_NO_REPLACE_OBJECTS: "1",
    GIT_CEILING_DIRECTORIES: OWNER_ROOT,
    TMPDIR: TEMPORARY_ROOT,
    TMP: TEMPORARY_ROOT,
    TEMP: TEMPORARY_ROOT,
    LC_ALL: "C",
    ...extra,
  };
}

function command(executable: string, args: readonly string[], cwd: string, extra: NodeJS.ProcessEnv = {}) {
  const result = spawnSync(executable, [...args], { cwd, encoding: "utf8", env: gitEnvironment(extra), timeout: 600_000 });
  return { status: result.status ?? 255, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

function git(root: string, args: readonly string[]) {
  return command("git", ["-C", root, ...args], root);
}

function gitText(root: string, args: readonly string[]): string {
  const result = git(root, args);
  invariant(result.status === 0, `git:${args[0]}:${result.stderr.trim()}`);
  return result.stdout.trim();
}

function liveSnapshot() {
  const reported = gitText(LIVE_ROOT, ["rev-parse", "--git-path", "index"]);
  const indexPath = reported.startsWith("/") ? reported : join(LIVE_ROOT, reported);
  const status = git(LIVE_ROOT, ["status", "--porcelain=v1", "-z", "--untracked-files=no"]);
  invariant(status.status === 0, "live:status");
  return {
    head: gitText(LIVE_ROOT, ["rev-parse", "HEAD"]),
    indexPath,
    indexSha256: fileSha256(indexPath),
    trackedStatusSha256: sha256(status.stdout),
    trackedStatus: status.stdout.split("\0").filter(Boolean),
  };
}

function errorMessage(callback: () => unknown): string {
  try {
    callback();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error("expected-error");
}

test("task-state timestamp variance remains byte strict", async () => {
  invariant(/^\/private\/tmp\/soverain-task-state-repair-[0-9]+-[0-9]+-[0-9a-f]{16}$/.test(OWNER_ROOT), "boundary:owner-name");
  invariant(realpathSync(OWNER_ROOT) === OWNER_ROOT, "boundary:owner-realpath");
  invariant((lstatSync(OWNER_ROOT).mode & 0o777) === 0o700, "boundary:owner-mode");
  invariant(process.env.GIT_CEILING_DIRECTORIES === OWNER_ROOT, "boundary:ceiling");
  invariant(process.env.TMPDIR === TEMPORARY_ROOT && process.env.TMP === TEMPORARY_ROOT && process.env.TEMP === TEMPORARY_ROOT, "boundary:temporary-environment");
  invariant((lstatSync(TEMPORARY_ROOT).mode & 0o777) === 0o700, "boundary:temporary-mode");
  invariant(git(OWNER_ROOT, ["rev-parse", "--show-toplevel"]).status !== 0, "boundary:discovery-before");
  const liveBefore = liveSnapshot();

  const cloned = command("git", ["clone", "--no-local", LIVE_ROOT, FIXTURE_ROOT], OWNER_ROOT, { GIT_OPTIONAL_LOCKS: "1" });
  invariant(cloned.status === 0, `fixture:clone:${cloned.stderr.trim()}`);
  chmodSync(FIXTURE_ROOT, 0o700);
  invariant(realpathSync(FIXTURE_ROOT) === FIXTURE_ROOT, "fixture:realpath");
  invariant(realpathSync(join(FIXTURE_ROOT, ".git")).startsWith(`${FIXTURE_ROOT}/`), "fixture:git-boundary");
  invariant(git(OWNER_ROOT, ["rev-parse", "--show-toplevel"]).status !== 0, "boundary:discovery-after-clone");
  if (existsSync(join(LIVE_ROOT, "node_modules"))) symlinkSync(join(LIVE_ROOT, "node_modules"), join(FIXTURE_ROOT, "node_modules"), "dir");

  const databasePath = join(FIXTURE_ROOT, "subagent_tasks.sqlite");
  const statusPath = join(FIXTURE_ROOT, "TASK_STATUS.md");
  copyFileSync(join(CAPTURE_ROOT, "5-subagent_tasks.sqlite"), databasePath);
  copyFileSync(join(CAPTURE_ROOT, "4-TASK_STATUS.md"), statusPath);
  for (const suffix of ["-shm", "-wal"]) {
    copyFileSync(join(LIVE_ROOT, `subagent_tasks.sqlite${suffix}`), `${databasePath}${suffix}`);
    chmodSync(`${databasePath}${suffix}`, 0o644);
  }
  chmodSync(databasePath, 0o644);
  chmodSync(statusPath, 0o644);
  const state = await captureValidatedTaskState(FIXTURE_ROOT);
  invariant(state.taskStatus && state.taskDatabase && state.taskStatusCanonicalSha256, "fixture:captured-state");
  assertPostCommitState(FIXTURE_ROOT, state);
  const unchangedSuccess = true;

  const runRoot = join(OWNER_ROOT, `prediction-${randomBytes(8).toString("hex")}`);
  mkdirSync(runRoot, { mode: 0o700 });
  const predictionLog = predictPostCommitState(FIXTURE_ROOT, state, runRoot);
  invariant(predictionLog, "fixture:prediction-log");
  const predictedBytes = readFileSync(join(runRoot, "predicted-task-status.md"));
  const predicted = inspectGeneratedTaskStatus(predictedBytes);
  invariant(predicted.generatedAt !== state.taskStatusGeneratedAt, "fixture:prediction-time-not-distinct");
  await Bun.sleep(10);
  const hook = command("bash", [join(FIXTURE_ROOT, "subagent/hooks/post-commit")], FIXTURE_ROOT, { PATH: `/Users/atlantic-01/.bun/bin:${process.env.PATH ?? ""}` });
  invariant(hook.status === 0, `fixture:post-commit:${hook.stderr.trim()}`);
  const postHookBytes = readFileSync(statusPath);
  const postHook = inspectGeneratedTaskStatus(postHookBytes);
  invariant(postHook.generatedAt !== predicted.generatedAt && postHook.generatedAt !== state.taskStatusGeneratedAt, "fixture:hook-time-not-distinct");
  assertPostCommitState(FIXTURE_ROOT, state);
  invariant(fileSha256(databasePath) === state.taskDatabase.sha256, "fixture:hook-database");
  invariant((statSync(databasePath).mode & 0o777) === 0o644, "fixture:hook-database-mode");

  const databaseBytes = readFileSync(databasePath);
  writeFileSync(databasePath, Buffer.concat([databaseBytes, Buffer.from([0])])) ;
  const databaseContentRejection = errorMessage(() => predictPostCommitState(FIXTURE_ROOT, state, join(OWNER_ROOT, "db-content-rejection")));
  writeFileSync(databasePath, databaseBytes);
  chmodSync(databasePath, 0o755);
  const databaseModeRejection = errorMessage(() => predictPostCommitState(FIXTURE_ROOT, state, join(OWNER_ROOT, "db-mode-rejection")));
  chmodSync(databasePath, 0o644);

  const generatedBytes = readFileSync(statusPath);
  const bodyChanged = Buffer.from(generatedBytes);
  const bodyOffset = bodyChanged.indexOf(Buffer.from("Development Plan", "utf8"));
  invariant(bodyOffset >= 0, "fixture:body-offset");
  bodyChanged[bodyOffset] = bodyChanged[bodyOffset] === 0x44 ? 0x64 : 0x44;
  writeFileSync(statusPath, bodyChanged);
  const bodyRejection = errorMessage(() => assertPostCommitState(FIXTURE_ROOT, state));
  writeFileSync(statusPath, generatedBytes);
  chmodSync(statusPath, 0o755);
  const statusModeRejection = errorMessage(() => assertPostCommitState(FIXTURE_ROOT, state));
  chmodSync(statusPath, 0o644);

  const lines = generatedBytes.toString("utf8").split("\n");
  const missing = Buffer.from(lines.filter((_, index) => index !== 2).join("\n"), "utf8");
  const malformedLines = [...lines];
  malformedLines[2] = "> Generated: malformed-timestamp";
  const duplicated = Buffer.from(`${generatedBytes.toString("utf8")}\n${lines[2]}`, "utf8");
  const movedLines = [...lines];
  const generatedLine = movedLines.splice(2, 1)[0] ?? "";
  movedLines.splice(3, 0, generatedLine);
  const structureRejections = {
    missing: errorMessage(() => inspectGeneratedTaskStatus(missing)),
    malformed: errorMessage(() => inspectGeneratedTaskStatus(Buffer.from(malformedLines.join("\n"), "utf8"))),
    duplicated: errorMessage(() => inspectGeneratedTaskStatus(duplicated)),
    moved: errorMessage(() => inspectGeneratedTaskStatus(Buffer.from(movedLines.join("\n"), "utf8"))),
  };

  const malformedBodyA = Buffer.concat([generatedBytes, Buffer.from([0xff, 0x3e, 0x20, 0x47])]);
  const malformedBodyB = Buffer.concat([generatedBytes, Buffer.from([0xfe, 0x3e, 0x20, 0x47])]);
  const malformedBodyDigestA = inspectGeneratedTaskStatus(malformedBodyA).canonicalSha256;
  const malformedBodyDigestB = inspectGeneratedTaskStatus(malformedBodyB).canonicalSha256;
  invariant(malformedBodyDigestA !== malformedBodyDigestB, "fixture:malformed-body-byte-loss");
  const bodyMarker = Buffer.concat([generatedBytes, Buffer.from("body > Generated: 2001-01-01T00:00:00.000Z", "utf8")]);
  invariant(inspectGeneratedTaskStatus(bodyMarker).canonicalSha256 !== inspectGeneratedTaskStatus(generatedBytes).canonicalSha256, "fixture:body-marker-loss");

  expect(databaseContentRejection).toBe("task-state:database-changed");
  expect(databaseModeRejection).toBe("task-state:database-changed");
  expect(bodyRejection).toBe("postcommit:task-status:content");
  expect(statusModeRejection).toBe("postcommit:task-status:mode");
  expect(structureRejections).toEqual({
    missing: "task-status:generated-count",
    malformed: "task-status:generated-format",
    duplicated: "task-status:generated-count",
    moved: "task-status:generated-position",
  });

  const liveAfter = liveSnapshot();
  expect(liveAfter).toEqual(liveBefore);
  const receipt = {
    schema: "soverain/signing-task-state-fixture@1",
    status: "pass",
    ownerRoot: OWNER_ROOT,
    ownerMode: "0700",
    temporaryRoot: TEMPORARY_ROOT,
    temporaryMode: "0700",
    initialGitDiscoveryFailed: true,
    finalGitDiscoveryFailed: git(OWNER_ROOT, ["rev-parse", "--show-toplevel"]).status !== 0,
    liveBefore,
    liveAfter,
    fixtureHead: gitText(FIXTURE_ROOT, ["rev-parse", "HEAD"]),
    taskState: state,
    timestamps: {
      prepared: state.taskStatusGeneratedAt,
      prediction: predicted.generatedAt,
      postCommitHook: postHook.generatedAt,
      distinct: new Set([state.taskStatusGeneratedAt, predicted.generatedAt, postHook.generatedAt]).size === 3,
    },
    checks: {
      unchangedSuccess,
      realGeneratorPrediction: true,
      normalPostCommitHook: true,
      databaseContentRejection,
      databaseModeRejection,
      bodyRejection,
      statusModeRejection,
      structureRejections,
      malformedBodyBytesPreserved: malformedBodyDigestA !== malformedBodyDigestB,
      bodyMarkerPreserved: true,
    },
    sources: {
      helper: { path: join(LIVE_ROOT, "reviews/clean-main/completion/approved-20260914/signing/governance-phase-one.ts"), sha256: fileSha256(join(LIVE_ROOT, "reviews/clean-main/completion/approved-20260914/signing/governance-phase-one.ts")) },
      generator: { path: join(FIXTURE_ROOT, "subagent/generate-plan.ts"), sha256: fileSha256(join(FIXTURE_ROOT, "subagent/generate-plan.ts")) },
      postCommitHook: { path: join(FIXTURE_ROOT, "subagent/hooks/post-commit"), sha256: fileSha256(join(FIXTURE_ROOT, "subagent/hooks/post-commit")) },
      capturedDatabase: { path: join(CAPTURE_ROOT, "5-subagent_tasks.sqlite"), sha256: fileSha256(join(CAPTURE_ROOT, "5-subagent_tasks.sqlite")) },
      capturedStatus: { path: join(CAPTURE_ROOT, "4-TASK_STATUS.md"), sha256: fileSha256(join(CAPTURE_ROOT, "4-TASK_STATUS.md")) },
    },
    realPrivateKeyUsed: false,
    signatureAttempted: false,
    governedWrites: 0,
    pushed: false,
    activated: false,
  };
  invariant(receipt.timestamps.distinct && receipt.finalGitDiscoveryFailed, "fixture:receipt-invariant");
  writeFileSync(RECEIPT_PATH, `${JSON.stringify(receipt, null, 2)}\n`, { flag: "wx", mode: 0o444 });
  chmodSync(RECEIPT_PATH, 0o444);
});
