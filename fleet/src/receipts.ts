import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { CandidateCompatibilityReceipt, CompatibilityReceipt } from "./model.ts";
import { REPO_ROOT, sha256, stableJson } from "./util.ts";

const HEX = /^[0-9a-f]{64}$/;
const COMMIT = /^[0-9a-f]{40,64}$/;
const ID = /^[a-z0-9][a-z0-9-]{0,127}$/;
const IMAGE = /^(?:sha256:[0-9a-f]{64}|[^\s@]+@sha256:[0-9a-f]{64})$/;

function object(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`${label} must be an object.`);
  return value as Record<string, unknown>;
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[], label: string): void {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) {
    throw new Error(`${label} has unexpected or missing fields.`);
  }
}

function stringArray(value: unknown, label: string): readonly string[] {
  if (!Array.isArray(value) || !value.every((part) => typeof part === "string")) throw new Error(`${label} must be a string array.`);
  return value;
}

export function validateReceipt(value: unknown): { ok: true; receipt: CompatibilityReceipt } | { ok: false; errors: readonly string[] } {
  const errors: string[] = [];
  if (!value || typeof value !== "object") return { ok: false, errors: ["Receipt must be an object."] };
  const record = value as Partial<CompatibilityReceipt>;
  if (record.schemaVersion !== 1) errors.push("schemaVersion must be 1.");
  if (!record.activationEpoch || typeof record.activationEpoch !== "string") errors.push("activationEpoch is required.");
  if (!record.consumerId || typeof record.consumerId !== "string") errors.push("consumerId is required.");
  for (const [name, digest] of [
    ["consumerDigest", record.consumerDigest],
    ["stackTreeDigest", record.stackTreeDigest],
    ["protectedManifestDigest", record.protectedManifestDigest],
  ] as const) {
    if (typeof digest !== "string" || !HEX.test(digest)) errors.push(`${name} must be a lowercase SHA-256 digest.`);
  }
  if (!record.environment || typeof record.environment !== "object") errors.push("environment is required.");
  if (!Array.isArray(record.command) || record.command.some((part) => typeof part !== "string")) errors.push("command must be a string array.");
  if (!record.result || !["pass", "fail", "blocked"].includes(record.result)) errors.push("result must be pass, fail, or blocked.");
  if (!record.observedAt || Number.isNaN(Date.parse(record.observedAt))) errors.push("observedAt must be an RFC 3339 timestamp.");
  if (!Array.isArray(record.evidence) || record.evidence.some((item) => typeof item !== "string")) errors.push("evidence must be a string array.");
  return errors.length === 0 ? { ok: true, receipt: record as CompatibilityReceipt } : { ok: false, errors };
}

function parseCandidateReceipt(value: unknown): CandidateCompatibilityReceipt {
  const receipt = object(value, "candidate compatibility receipt");
  exactKeys(receipt, [
    "schema", "candidate", "consumerId", "consumerDigest", "consumerCommit",
    "consumerTreeDigest", "protectedManifestDigest", "dependencyBundle",
    "environment", "command", "result", "observedAt", "evidence",
  ], "candidate compatibility receipt");
  if (receipt.schema !== "fleet-candidate-compatibility@1") throw new Error("Unsupported candidate compatibility receipt.");
  const candidate = object(receipt.candidate, "candidate binding");
  exactKeys(candidate, ["changeId", "baseCommit", "manifestDigest", "candidateDigest", "authoritySourceDigest", "expiresAt"], "candidate binding");
  if (typeof candidate.changeId !== "string" || !ID.test(candidate.changeId)) throw new Error("Candidate changeId is invalid.");
  if (typeof candidate.baseCommit !== "string" || !COMMIT.test(candidate.baseCommit)) throw new Error("Candidate baseCommit is invalid.");
  for (const field of ["manifestDigest", "candidateDigest", "authoritySourceDigest"] as const) {
    if (typeof candidate[field] !== "string" || !HEX.test(candidate[field])) throw new Error(`Candidate ${field} is invalid.`);
  }
  if (typeof candidate.expiresAt !== "string" || !Number.isFinite(Date.parse(candidate.expiresAt))) throw new Error("Candidate expiresAt is invalid.");
  if (typeof receipt.consumerId !== "string" || !ID.test(receipt.consumerId)) throw new Error("consumerId is invalid.");
  if (typeof receipt.consumerCommit !== "string" || !COMMIT.test(receipt.consumerCommit)) throw new Error("consumerCommit is invalid.");
  for (const field of ["consumerDigest", "consumerTreeDigest", "protectedManifestDigest"] as const) {
    if (typeof receipt[field] !== "string" || !HEX.test(receipt[field])) throw new Error(`${field} is invalid.`);
  }
  if (receipt.dependencyBundle !== null) {
    const bundle = object(receipt.dependencyBundle, "dependency bundle reference");
    exactKeys(bundle, ["path", "manifestSha256", "archiveSha256", "authorityPackagesDigest"], "dependency bundle reference");
    if (typeof bundle.path !== "string" || !/^fleet\/\.local\/dependency-bundles\/(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._@+/-]+$/.test(bundle.path)) throw new Error("Dependency bundle path is invalid.");
    if (typeof bundle.manifestSha256 !== "string" || !HEX.test(bundle.manifestSha256) || typeof bundle.archiveSha256 !== "string" || !HEX.test(bundle.archiveSha256) || typeof bundle.authorityPackagesDigest !== "string" || !HEX.test(bundle.authorityPackagesDigest)) throw new Error("Dependency bundle digest is invalid.");
  }
  const environment = object(receipt.environment, "candidate environment");
  exactKeys(environment, ["platform", "architecture", "runtime", "sandbox", "network", "sourceMount", "dependencyMount", "lifecycleScripts", "packageAuthority", "verifierImage"], "candidate environment");
  if (![environment.platform, environment.architecture, environment.runtime].every((part) => typeof part === "string" && part.length > 0)) throw new Error("Candidate environment identity is incomplete.");
  if (!["linux-rootless-podman", "static-only"].includes(environment.sandbox as string)) throw new Error("Candidate sandbox is invalid.");
  if (!["none", "not-executed"].includes(environment.network as string)) throw new Error("Candidate network state is invalid.");
  if (!["read-only", "not-mounted"].includes(environment.sourceMount as string) || !["read-only", "not-mounted"].includes(environment.dependencyMount as string)) throw new Error("Candidate mount state is invalid.");
  if (!["disabled", "not-executed"].includes(environment.lifecycleScripts as string)) throw new Error("Candidate lifecycle-script state is invalid.");
  if (!["SOVERAIN2_ROOT-read-only-links", "not-executed"].includes(environment.packageAuthority as string)) throw new Error("Candidate package authority is invalid.");
  if (environment.verifierImage !== null && (typeof environment.verifierImage !== "string" || !IMAGE.test(environment.verifierImage))) throw new Error("Candidate verifier image is not digest-pinned.");
  const command = stringArray(receipt.command, "candidate command");
  if (!["pass", "fail", "blocked"].includes(receipt.result as string)) throw new Error("Candidate result is invalid.");
  if (typeof receipt.observedAt !== "string" || !Number.isFinite(Date.parse(receipt.observedAt))) throw new Error("Candidate observedAt is invalid.");
  const evidence = object(receipt.evidence, "candidate evidence");
  exactKeys(evidence, ["exitCode", "outputDigest", "excerpt", "log"], "candidate evidence");
  if (evidence.exitCode !== null && (!Number.isInteger(evidence.exitCode) || (evidence.exitCode as number) < 0)) throw new Error("Candidate exitCode is invalid.");
  if (typeof evidence.outputDigest !== "string" || !HEX.test(evidence.outputDigest)) throw new Error("Candidate outputDigest is invalid.");
  if (typeof evidence.excerpt !== "string" || evidence.excerpt.length > 4_000) throw new Error("Candidate evidence excerpt is invalid.");
  if (evidence.log !== null) {
    const log = object(evidence.log, "candidate evidence log");
    exactKeys(log, ["path", "sha256"], "candidate evidence log");
    if (typeof log.path !== "string" || !/^fleet\/\.local\/verification-logs\/(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._@+/-]+\.json$/.test(log.path) || typeof log.sha256 !== "string" || !HEX.test(log.sha256)) throw new Error("Candidate evidence log reference is invalid.");
  }
  if (receipt.result === "pass" || receipt.result === "fail") {
    if (environment.platform !== "linux" || environment.sandbox !== "linux-rootless-podman" || environment.network !== "none" || environment.sourceMount !== "read-only" || environment.dependencyMount !== "read-only" || environment.lifecycleScripts !== "disabled" || environment.packageAuthority !== "SOVERAIN2_ROOT-read-only-links") throw new Error("Executed candidate evidence lacks the Linux isolation contract.");
    if (receipt.dependencyBundle === null || environment.verifierImage === null || command.length === 0 || evidence.exitCode === null || evidence.log === null) throw new Error("Executed candidate evidence lacks its bundle, image, command, exit, or full log.");
    if ((receipt.result === "pass") !== (evidence.exitCode === 0)) throw new Error("Candidate result differs from its exit code.");
  } else if (evidence.exitCode !== null) {
    throw new Error("Blocked candidate evidence cannot record an executed exit.");
  }
  return receipt as unknown as CandidateCompatibilityReceipt;
}

export function validateCandidateReceipt(value: unknown): { ok: true; receipt: CandidateCompatibilityReceipt } | { ok: false; errors: readonly string[] } {
  try {
    return { ok: true, receipt: parseCandidateReceipt(value) };
  } catch (error) {
    return { ok: false, errors: [error instanceof Error ? error.message : String(error)] };
  }
}

export function readReceipt(path: string): CompatibilityReceipt {
  const parsed = validateReceipt(JSON.parse(readFileSync(path, "utf8")));
  if (!parsed.ok) throw new Error(parsed.errors.join(" "));
  return parsed.receipt;
}

export function readCandidateReceipt(path: string): CandidateCompatibilityReceipt {
  return parseCandidateReceipt(JSON.parse(readFileSync(path, "utf8")));
}

export function writeLocalReceipt(receipt: CompatibilityReceipt, root = REPO_ROOT): string {
  const validated = validateReceipt(receipt);
  if (!validated.ok) throw new Error(validated.errors.join(" "));
  const path = join(root, "fleet/.local/receipts", `${receipt.activationEpoch}-${receipt.consumerId}.json`);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, stableJson(receipt), { encoding: "utf8", mode: 0o600 });
  return path;
}

export function writeCandidateReceipt(receipt: CandidateCompatibilityReceipt, root = REPO_ROOT): string {
  const parsed = parseCandidateReceipt(receipt);
  const bytes = stableJson(parsed);
  const path = join(root, "fleet/.local/receipts", `${parsed.candidate.changeId}-${parsed.consumerId}-${sha256(bytes)}.candidate.json`);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  if (existsSync(path)) {
    if (readFileSync(path, "utf8") !== bytes) throw new Error("Candidate receipt path contains different bytes.");
    return path;
  }
  writeFileSync(path, bytes, { encoding: "utf8", mode: 0o600, flag: "wx" });
  return path;
}
