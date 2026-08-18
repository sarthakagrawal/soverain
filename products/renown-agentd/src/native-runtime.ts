import { verify, type KeyLike } from "node:crypto";
import { spawnSync } from "node:child_process";
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { release } from "node:os";
import { join, relative, sep } from "node:path";

import { sha256 } from "@soverain/renown-git-transaction";

import type { CertifiedPrerequisites, NativeRevocationEvidence, NativeRuntime } from "./certified.js";
import { LmStudioError } from "./lm-studio.js";

const HEX_64 = /^[0-9a-f]{64}$/u;
const SAFE_ID = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u;

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") return `{${Object.entries(value as Record<string, unknown>)
    .sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => `${JSON.stringify(key)}:${canonicalJson(child)}`).join(",")}}`;
  return JSON.stringify(value);
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value).sort(); const expected = [...keys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

function beneath(root: string, path: string): boolean {
  const child = relative(root, path).split(sep).join("/");
  return child !== "" && child !== ".." && !child.startsWith("../");
}

function strictTimestamp(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/u.test(value)
    && Number.isFinite(Date.parse(value));
}

export interface NativeRuntimeOptions {
  readonly binaryPath: string;
  readonly attestationPath: string;
  readonly attestationPublicKey: KeyLike;
  readonly workerUid: number;
  readonly cgroupRoot: string;
  readonly sandboxRoot: string;
  readonly maxBytes?: number;
  readonly clock?: () => Date;
}

interface VerifiedDeployment {
  readonly digest: string;
  readonly probeDigest: string;
}

export class NativeHarknessRuntime implements NativeRuntime {
  readonly #maxBytes: number;
  readonly #clock: () => Date;

  constructor(private readonly options: NativeRuntimeOptions) {
    this.#maxBytes = options.maxBytes ?? 16 * 1024 * 1024;
    this.#clock = options.clock ?? (() => new Date());
    if (!Number.isSafeInteger(options.workerUid) || options.workerUid <= 0
      || !Number.isSafeInteger(this.#maxBytes) || this.#maxBytes < 1 || this.#maxBytes > 16 * 1024 * 1024) {
      throw new Error("native runtime UID or byte bound is invalid");
    }
  }

  private verifyDeployment(): VerifiedDeployment {
    if (process.platform !== "linux" || typeof process.getuid !== "function" || process.getuid() !== this.options.workerUid) {
      throw new LmStudioError("AI_NATIVE", "Native Harkness requires the attested dedicated Linux worker identity.");
    }
    const binaryInfo = lstatSync(this.options.binaryPath);
    const attestationInfo = lstatSync(this.options.attestationPath);
    if (!binaryInfo.isFile() || binaryInfo.isSymbolicLink() || binaryInfo.uid !== 0 || (binaryInfo.mode & 0o022) !== 0
      || !attestationInfo.isFile() || attestationInfo.isSymbolicLink() || attestationInfo.uid !== 0 || (attestationInfo.mode & 0o022) !== 0) {
      throw new LmStudioError("AI_NATIVE", "Native binary and deployment attestation must be immutable root-owned regular files.");
    }
    const binaryDigest = sha256(readFileSync(this.options.binaryPath));
    let decoded: unknown;
    try { decoded = JSON.parse(readFileSync(this.options.attestationPath, "utf8")) as unknown; }
    catch { throw new LmStudioError("AI_NATIVE", "Native deployment attestation is malformed."); }
    const root = object(decoded);
    if (root === null || !exactKeys(root, ["body", "signature"]) || typeof root["signature"] !== "string"
      || !/^[A-Za-z0-9+/]+={0,2}$/u.test(root["signature"])) throw new LmStudioError("AI_NATIVE", "Native deployment attestation envelope is invalid.");
    const body = object(root["body"]);
    const capabilities = object(body?.["capabilities"]);
    if (body === null || !exactKeys(body, [
      "schemaVersion", "deploymentId", "protocol", "platform", "binarySha256", "kernelRelease", "workerUid",
      "landlockAbi", "suiteDigest", "issuedAt", "expiresAt", "capabilities",
    ]) || capabilities === null || !exactKeys(capabilities, ["nativeNamespaces", "landlock", "seccomp", "cgroupV2", "pidfd", "sessionRevocation"])
      || body["schemaVersion"] !== "renown/native-deployment-attestation@1" || !SAFE_ID.test(String(body["deploymentId"] ?? ""))
      || body["protocol"] !== "renown-harkness-native/1" || body["platform"] !== "linux"
      || body["binarySha256"] !== binaryDigest || body["kernelRelease"] !== release() || body["workerUid"] !== this.options.workerUid
      || !Number.isSafeInteger(body["landlockAbi"]) || Number(body["landlockAbi"]) < 10
      || typeof body["suiteDigest"] !== "string" || !HEX_64.test(body["suiteDigest"])
      || !strictTimestamp(body["issuedAt"]) || !strictTimestamp(body["expiresAt"])
      || Date.parse(body["issuedAt"]) > this.#clock().getTime() || Date.parse(body["expiresAt"]) <= this.#clock().getTime()
      || Object.values(capabilities).some((value) => value !== true)) {
      throw new LmStudioError("AI_NATIVE", "Native deployment attestation does not bind the current certified host.");
    }
    const bodyBytes = Buffer.from(canonicalJson(body), "utf8");
    if (!verify(null, bodyBytes, this.options.attestationPublicKey, Buffer.from(root["signature"], "base64"))) {
      throw new LmStudioError("AI_NATIVE", "Native deployment attestation signature is invalid.");
    }
    const cgroupRoot = realpathSync(this.options.cgroupRoot);
    const sandboxRoot = realpathSync(this.options.sandboxRoot);
    if (cgroupRoot !== "/sys/fs/cgroup/renown" || sandboxRoot !== "/run/renown/sandboxes") {
      throw new LmStudioError("AI_NATIVE", "Native enforcement roots do not match the certified deployment paths.");
    }
    const cgroupInfo = lstatSync(cgroupRoot); const sandboxInfo = lstatSync(sandboxRoot);
    if (!cgroupInfo.isDirectory() || cgroupInfo.isSymbolicLink() || (cgroupInfo.mode & 0o022) !== 0
      || !sandboxInfo.isDirectory() || sandboxInfo.isSymbolicLink() || sandboxInfo.uid !== this.options.workerUid || (sandboxInfo.mode & 0o077) !== 0) {
      throw new LmStudioError("AI_NATIVE", "Native enforcement roots have unsafe ownership or permissions.");
    }
    const probe = spawnSync(this.options.binaryPath, ["probe"], { encoding: "utf8", env: {}, timeout: 10_000, maxBuffer: 64 * 1024 });
    if (probe.status !== 0 || probe.stderr !== "") throw new LmStudioError("AI_NATIVE", "Native capability probe failed.");
    let probeValue: unknown;
    try { probeValue = JSON.parse(probe.stdout.trim()) as unknown; } catch { throw new LmStudioError("AI_NATIVE", "Native capability probe was malformed."); }
    const probed = object(probeValue);
    if (probed === null || probed["protocol"] !== "renown-harkness-native/1" || probed["platform"] !== "linux"
      || !Number.isSafeInteger(probed["landlockAbi"]) || Number(probed["landlockAbi"]) < Number(body["landlockAbi"])
      || probed["cgroupV2"] !== true || probed["pidfd"] !== true) {
      throw new LmStudioError("AI_NATIVE", "Current kernel probe is weaker than the signed deployment attestation.");
    }
    return { digest: sha256(canonicalJson(root)), probeDigest: sha256(canonicalJson(probed)) };
  }

  async status(): Promise<{ readonly prerequisites: Pick<CertifiedPrerequisites, "nativeHarkness" | "sessionRevocation">; readonly evidence: Readonly<Record<string, string>> }> {
    try {
      const verified = this.verifyDeployment();
      return { prerequisites: { nativeHarkness: true, sessionRevocation: true }, evidence: { nativeDeployment: verified.digest, nativeProbe: verified.probeDigest } };
    } catch (error) {
      const code = error instanceof LmStudioError ? error.code : "AI_NATIVE";
      return { prerequisites: { nativeHarkness: false, sessionRevocation: false }, evidence: { nativeUnavailable: sha256(code) } };
    }
  }

  private sessionPaths(sessionId: string): { readonly cgroup: string; readonly sandbox: string } {
    if (!SAFE_ID.test(sessionId)) throw new LmStudioError("AI_NATIVE", "Native session identity is invalid.");
    const cgroup = join(this.options.cgroupRoot, sessionId);
    const sandbox = join(this.options.sandboxRoot, sessionId);
    if (!beneath(this.options.cgroupRoot, cgroup) || !beneath(this.options.sandboxRoot, sandbox)) throw new LmStudioError("AI_NATIVE", "Native session paths escape the enforcement roots.");
    mkdirSync(cgroup, { mode: 0o700, recursive: true });
    mkdirSync(sandbox, { mode: 0o700, recursive: true });
    const canonicalCgroup = realpathSync(cgroup); const canonicalSandbox = realpathSync(sandbox);
    if (canonicalCgroup !== cgroup || canonicalSandbox !== sandbox) throw new LmStudioError("AI_NATIVE", "Native session paths are not canonical.");
    const cgroupInfo = lstatSync(cgroup); const sandboxInfo = lstatSync(sandbox);
    if (!cgroupInfo.isDirectory() || cgroupInfo.isSymbolicLink() || !sandboxInfo.isDirectory() || sandboxInfo.isSymbolicLink()
      || sandboxInfo.uid !== this.options.workerUid || (sandboxInfo.mode & 0o077) !== 0) throw new LmStudioError("AI_NATIVE", "Native session paths have unsafe ownership.");
    writeFileSync(join(cgroup, "memory.max"), "268435456\n");
    writeFileSync(join(cgroup, "pids.max"), "16\n");
    writeFileSync(join(cgroup, "cpu.max"), "50000 100000\n");
    return { cgroup, sandbox };
  }

  async relay(sessionId: string, bytes: Buffer): Promise<Buffer> {
    const status = await this.status();
    if (!status.prerequisites.nativeHarkness || bytes.length > this.#maxBytes) throw new LmStudioError("AI_NATIVE", "Native relay is unavailable or disclosure exceeds its byte bound.");
    const paths = this.sessionPaths(sessionId);
    const result = spawnSync(this.options.binaryPath, [
      "run", "--expected-uid", String(this.options.workerUid), "--cgroup", paths.cgroup,
      "--sandbox-root", paths.sandbox, "--max-bytes", String(this.#maxBytes),
    ], { input: bytes, env: {}, timeout: 60_000, maxBuffer: this.#maxBytes + 64 * 1024 });
    if (result.status !== 0 || result.stderr.length !== 0 || !Buffer.isBuffer(result.stdout)) throw new LmStudioError("AI_NATIVE", "Native contained relay failed closed.");
    return result.stdout;
  }

  async revoke(sessionId: string, auditIntentHash: string): Promise<NativeRevocationEvidence> {
    const status = await this.status();
    if (!status.prerequisites.sessionRevocation || !HEX_64.test(auditIntentHash)) throw new LmStudioError("AI_NATIVE", "Native session revocation is unavailable.");
    const paths = this.sessionPaths(sessionId);
    const result = spawnSync(this.options.binaryPath, [
      "revoke", "--cgroup", paths.cgroup, "--session-id", sessionId, "--audit-intent-hash", auditIntentHash,
    ], { encoding: "utf8", env: {}, timeout: 35_000, maxBuffer: 64 * 1024 });
    if (result.status !== 0 || result.stderr !== "") throw new LmStudioError("AI_NATIVE", "Native cgroup revocation failed closed.");
    let decoded: unknown;
    try { decoded = JSON.parse(result.stdout.trim()) as unknown; } catch { throw new LmStudioError("AI_NATIVE", "Native revocation evidence is malformed."); }
    const evidence = object(decoded);
    if (evidence === null || !exactKeys(evidence, ["schemaVersion", "sessionId", "enforcement", "cgroupEmpty", "auditIntentHash"])
      || evidence["schemaVersion"] !== "renown/native-revocation@1" || evidence["sessionId"] !== sessionId
      || evidence["enforcement"] !== "native" || evidence["cgroupEmpty"] !== true || evidence["auditIntentHash"] !== auditIntentHash) {
      throw new LmStudioError("AI_NATIVE", "Native revocation evidence does not bind the session and audit intent.");
    }
    return evidence as unknown as NativeRevocationEvidence;
  }
}
