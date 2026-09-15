import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

const ZERO_BLOB = "0".repeat(40);
const OID = /^[0-9a-f]{40}$/;

export interface PromptHistory {
  readonly original: string;
  readonly current: string;
  readonly blobs: readonly string[];
}

export interface PromptCorrectionClaim {
  readonly path: string;
  readonly target: string;
  readonly originalBlob: string;
  readonly divergentBlob: string;
  readonly body: string;
}

export interface PromptArchiveBinding {
  readonly archiveRef: string;
  readonly archiveCommit: string;
  readonly initialPath: string;
  readonly targetPath: string;
  readonly correctionPath: string;
  readonly originalBlob: string;
  readonly divergentBlob: string;
  readonly captureCommit: string;
  readonly divergenceCommit: string;
  readonly restorationCommit: string;
}

export interface PromptArchiveTransition {
  readonly commit: string;
  readonly beforeMode: string;
  readonly afterMode: string;
  readonly before: string;
  readonly after: string;
  readonly status: string;
  readonly paths: readonly string[];
}

export interface PromptArchiveEvidence {
  readonly archiveRef: string;
  readonly archiveCommit: string;
  readonly initialPath: string;
  readonly targetPath: string;
  readonly correctionPath: string;
  readonly archivedCurrentBlob: string;
  readonly originalBlob: string;
  readonly originalSha256: string;
  readonly originalSize: number;
  readonly divergentBlob: string;
  readonly divergentSha256: string;
  readonly divergentSize: number;
  readonly historyStdoutSha256: string;
  readonly transitions: readonly PromptArchiveTransition[];
}

export type PromptArchiveVerification =
  | { readonly ok: true; readonly evidence: PromptArchiveEvidence }
  | { readonly ok: false; readonly error: string };

/** {<Only this exact binding repairs the reconstructed prompt history. ^contract ^archive-provenance>} */
export const PRESERVED_PROMPT_ARCHIVE: PromptArchiveBinding = {
  archiveRef: "refs/tags/archive/clean-main-20260914",
  archiveCommit: "6739f5284f4e3f69e505565432de12f970e2fa69",
  initialPath: "prompts/2026-09-08-open-rulings-review-relayed.md",
  targetPath: "prompts/2026-09-08-1330-open-rulings-review-relayed.md",
  correctionPath: "prompts/2026-09-08-1330-open-rulings-review-relayed-correction-2026-09-13.md",
  originalBlob: "9cc710a45570693bc6548396ca6fabceb2b53fb1",
  divergentBlob: "ec53095442048badc58651504e0e35fbc0c49897",
  captureCommit: "681373dea81e0dfff4db18738554b99e471c96da",
  divergenceCommit: "3452a3e0a11c8c3bf07078fd4c015a73025e537f",
  restorationCommit: "74758b321be8951cc11830de7eec4cbd71804687",
};

function sha256(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function gitText(root: string, args: readonly string[]): { readonly ok: boolean; readonly stdout: string; readonly error: string } {
  const result = spawnSync("git", ["--no-replace-objects", "--literal-pathspecs", "-C", root, ...args], {
    encoding: "utf8",
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
    timeout: 60_000,
  });
  return {
    ok: result.status === 0,
    stdout: result.stdout ?? "",
    error: (result.stderr || result.stdout || result.error?.message || "git failed").trim(),
  };
}

function gitBytes(root: string, args: readonly string[]): { readonly ok: boolean; readonly stdout: Buffer; readonly error: string } {
  const result = spawnSync("git", ["--no-replace-objects", "--literal-pathspecs", "-C", root, ...args], {
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
    timeout: 60_000,
  });
  const stdout = Buffer.isBuffer(result.stdout) ? result.stdout : Buffer.alloc(0);
  const stderr = Buffer.isBuffer(result.stderr) ? result.stderr.toString("utf8") : "";
  return {
    ok: result.status === 0,
    stdout,
    error: (stderr || stdout.toString("utf8") || result.error?.message || "git failed").trim(),
  };
}

function promptPath(path: string): boolean {
  const parts = path.split("/");
  return parts.length >= 2 && parts[0] === "prompts" && parts.every((part) => part.length > 0 && part !== "." && part !== "..") && !path.includes("\0");
}

function validRef(ref: string): boolean {
  return /^refs\/tags\/[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(ref) && !ref.includes("..") && !ref.includes("//") && !ref.endsWith("/");
}

function parseTransitions(stdout: string): readonly PromptArchiveTransition[] {
  const transitions: PromptArchiveTransition[] = [];
  let commit = "";
  for (const line of stdout.split("\n")) {
    const commitMatch = /^COMMIT ([0-9a-f]{40})$/.exec(line);
    if (commitMatch !== null) {
      commit = commitMatch[1]!;
      continue;
    }
    const raw = /^:(\d{6}) (\d{6}) ([0-9a-f]{40}) ([0-9a-f]{40}) ([A-Z][0-9]*)\t(.+)$/.exec(line);
    if (raw === null) continue;
    transitions.push({
      commit,
      beforeMode: raw[1]!,
      afterMode: raw[2]!,
      before: raw[3]!,
      after: raw[4]!,
      status: raw[5]!,
      paths: raw[6]!.split("\t"),
    });
  }
  return transitions;
}

function sameTransition(actual: PromptArchiveTransition | undefined, expected: PromptArchiveTransition): boolean {
  return actual !== undefined && actual.commit === expected.commit && actual.beforeMode === expected.beforeMode &&
    actual.afterMode === expected.afterMode && actual.before === expected.before && actual.after === expected.after &&
    (expected.status === "R" ? /^R\d+$/.test(actual.status) : actual.status === expected.status) &&
    actual.paths.length === expected.paths.length && actual.paths.every((path, index) => path === expected.paths[index]);
}

function invalid(error: string): PromptArchiveVerification {
  return { ok: false, error };
}

export function readCurrentPromptHistory(root: string, relPath: string): PromptHistory {
  if (!promptPath(relPath)) throw new Error(`prompt history rejects unrelated path ${relPath}`);
  const log = gitText(root, ["log", "--follow", "--format=", "--raw", "--no-abbrev", "HEAD", "--", relPath]);
  if (!log.ok) throw new Error(`cannot read current prompt history for ${relPath}: ${log.error}`);
  const transitions = parseTransitions(log.stdout);
  const oldest = transitions.at(-1);
  if (oldest === undefined || oldest.after === ZERO_BLOB) throw new Error(`no captured blob history for ${relPath}`);
  const current = gitText(root, ["rev-parse", "--verify", `HEAD:${relPath}`]);
  if (!current.ok || !OID.test(current.stdout.trim())) throw new Error(`cannot resolve current prompt blob for ${relPath}: ${current.error}`);
  const blobs = new Set<string>();
  for (const transition of transitions) {
    if (transition.before !== ZERO_BLOB) blobs.add(transition.before);
    if (transition.after !== ZERO_BLOB) blobs.add(transition.after);
  }
  return { original: oldest.after, current: current.stdout.trim(), blobs: [...blobs].sort() };
}

export function verifyPromptArchiveBinding(
  root: string,
  binding: PromptArchiveBinding,
  correction: PromptCorrectionClaim,
): PromptArchiveVerification {
  const commits = [binding.archiveCommit, binding.captureCommit, binding.divergenceCommit, binding.restorationCommit];
  const blobs = [binding.originalBlob, binding.divergentBlob];
  if (!commits.every((value) => OID.test(value)) || !blobs.every((value) => OID.test(value))) return invalid("archive binding contains a non-object identifier");
  if (!validRef(binding.archiveRef)) return invalid(`archive binding rejects ref ${binding.archiveRef}`);
  if (![binding.initialPath, binding.targetPath, binding.correctionPath].every(promptPath)) return invalid("archive binding contains an unrelated path");
  if (correction.path !== binding.correctionPath) return invalid(`correction path ${correction.path} has no approved archive binding`);
  if (correction.target !== binding.targetPath) return invalid(`${correction.path}: correction target does not match the archived path`);
  if (correction.originalBlob !== binding.originalBlob) return invalid(`${correction.path}: declared original blob does not match the archive binding`);
  if (correction.divergentBlob !== binding.divergentBlob) return invalid(`${correction.path}: declared divergent blob does not match the archive binding`);

  const archiveType = gitText(root, ["cat-file", "-t", binding.archiveCommit]);
  if (!archiveType.ok || archiveType.stdout.trim() !== "commit") return invalid(`archive commit unavailable: restore ${binding.archiveCommit} with ${binding.archiveRef}`);

  const resolved = gitText(root, ["rev-parse", "--verify", `${binding.archiveRef}^{commit}`]);
  if (!resolved.ok) return invalid(`archive evidence unavailable: restore ${binding.archiveRef} at ${binding.archiveCommit}`);
  if (resolved.stdout.trim() !== binding.archiveCommit) return invalid(`archive ref ${binding.archiveRef} resolves to ${resolved.stdout.trim()}, expected ${binding.archiveCommit}`);

  const archivedCurrent = gitText(root, ["rev-parse", "--verify", `${binding.archiveCommit}:${binding.targetPath}`]);
  if (!archivedCurrent.ok) return invalid(`archive commit ${binding.archiveCommit} cannot resolve ${binding.targetPath}`);
  if (archivedCurrent.stdout.trim() !== binding.originalBlob) return invalid(`archive current blob ${archivedCurrent.stdout.trim()} does not match ${binding.originalBlob}`);

  const historyArgs = ["log", "--follow", "--format=COMMIT %H", "--raw", "--no-abbrev", binding.archiveCommit, "--", binding.targetPath] as const;
  const history = gitText(root, historyArgs);
  if (!history.ok) return invalid(`archive followed history failed for ${binding.targetPath}: ${history.error}`);
  const transitions = parseTransitions(history.stdout);
  const expected: readonly PromptArchiveTransition[] = [
    {
      commit: binding.restorationCommit,
      beforeMode: "100644",
      afterMode: "100644",
      before: binding.divergentBlob,
      after: binding.originalBlob,
      status: "M",
      paths: [binding.targetPath],
    },
    {
      commit: binding.divergenceCommit,
      beforeMode: "100644",
      afterMode: "100644",
      before: binding.originalBlob,
      after: binding.divergentBlob,
      status: "R",
      paths: [binding.initialPath, binding.targetPath],
    },
    {
      commit: binding.captureCommit,
      beforeMode: "000000",
      afterMode: "100644",
      before: ZERO_BLOB,
      after: binding.originalBlob,
      status: "A",
      paths: [binding.initialPath],
    },
  ];
  if (transitions.length !== expected.length || !expected.every((entry, index) => sameTransition(transitions[index], entry))) {
    return invalid(`archive history for ${binding.targetPath} does not match the exact capture, divergence, and restoration transitions`);
  }

  const original = gitBytes(root, ["cat-file", "blob", binding.originalBlob]);
  if (!original.ok) return invalid(`original blob ${binding.originalBlob} is unavailable from the archive`);
  const divergent = gitBytes(root, ["cat-file", "blob", binding.divergentBlob]);
  if (!divergent.ok) return invalid(`divergent blob ${binding.divergentBlob} is unavailable from the archive`);
  if (!divergent.stdout.equals(Buffer.from(correction.body, "utf8"))) return invalid(`${correction.path}: preserved body does not equal divergent blob ${binding.divergentBlob}`);

  return {
    ok: true,
    evidence: {
      archiveRef: binding.archiveRef,
      archiveCommit: binding.archiveCommit,
      initialPath: binding.initialPath,
      targetPath: binding.targetPath,
      correctionPath: binding.correctionPath,
      archivedCurrentBlob: archivedCurrent.stdout.trim(),
      originalBlob: binding.originalBlob,
      originalSha256: sha256(original.stdout),
      originalSize: original.stdout.length,
      divergentBlob: binding.divergentBlob,
      divergentSha256: sha256(divergent.stdout),
      divergentSize: divergent.stdout.length,
      historyStdoutSha256: sha256(history.stdout),
      transitions,
    },
  };
}
