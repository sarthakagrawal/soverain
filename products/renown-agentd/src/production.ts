import { createPublicKey } from "node:crypto";

import { CheckpointStore } from "@soverain/renown-checkpoint";
import { sha256 } from "@soverain/renown-git-transaction";

import { AgentAuditRpcAuthority, ApplyRpcAuthority } from "./authorities.js";
import { CertifiedCoordinator } from "./certified.js";
import { readPrivateKey, readPublicKey, readSecret32 } from "./keys.js";
import { LmStudioClient } from "./lm-studio.js";
import { NativeHarknessRuntime } from "./native-runtime.js";

function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`${name} is required for certified-linux`);
  return value;
}

function positiveUid(value: string): number {
  const uid = Number(value);
  if (!Number.isSafeInteger(uid) || uid <= 0) throw new Error("RENOWN_WORKER_UID must be a positive integer");
  return uid;
}

function identityPaths(value: string): readonly string[] {
  let decoded: unknown;
  try { decoded = JSON.parse(value) as unknown; } catch { throw new Error("RENOWN_IDENTITY_PATHS_JSON must be JSON"); }
  if (!Array.isArray(decoded) || decoded.length === 0 || decoded.some((entry) => typeof entry !== "string")) {
    throw new Error("RENOWN_IDENTITY_PATHS_JSON must be a non-empty string array");
  }
  return decoded as string[];
}

function keyDigest(key: ReturnType<typeof readPrivateKey>): string {
  return sha256(createPublicKey(key).export({ type: "spki", format: "der" }));
}

export function createProductionCoordinator(token: string): CertifiedCoordinator {
  if (process.platform !== "linux") throw new Error("certified-linux can only be configured by the Linux broker host");
  const writtenPrivateKey = readPrivateKey(required("RENOWN_WRITTEN_PRIVATE_KEY_FILE"));
  const audit = new AgentAuditRpcAuthority(required("RENOWN_AUDIT_SOCKET"));
  const apply = new ApplyRpcAuthority(required("RENOWN_APPLY_SOCKET"), keyDigest(writtenPrivateKey));
  const lm = new LmStudioClient(token, { kind: "unix", socketPath: required("RENOWN_LM_STUDIO_SOCKET") });
  const checkpointStore = new CheckpointStore({
    root: required("RENOWN_CHECKPOINT_ROOT"), key: readSecret32(required("RENOWN_CHECKPOINT_KEY_FILE")),
  });
  const native = new NativeHarknessRuntime({
    binaryPath: required("RENOWN_HARKNESS_NATIVE"),
    attestationPath: required("RENOWN_NATIVE_ATTESTATION"),
    attestationPublicKey: readPublicKey(required("RENOWN_NATIVE_ATTESTATION_PUBLIC_KEY_FILE")),
    workerUid: positiveUid(required("RENOWN_WORKER_UID")),
    cgroupRoot: "/sys/fs/cgroup/renown", sandboxRoot: "/run/renown/sandboxes",
  });
  return new CertifiedCoordinator({
    lm, audit, apply, native, checkpointStore, writtenPrivateKey,
    commitmentKey: readSecret32(required("RENOWN_COMMITMENT_KEY_FILE")),
    deploymentBounds: {
      repositoryRoot: required("RENOWN_REPOSITORY_ROOT"), corpusRoot: required("RENOWN_CORPUS_ROOT"),
      identityRoot: required("RENOWN_IDENTITY_ROOT"), identityPaths: identityPaths(required("RENOWN_IDENTITY_PATHS_JSON")),
    },
    prerequisiteEvidence: async () => {
      const auditStatus = audit.status();
      const witnessStatus = audit.witnessHealth();
      const applyStatus = apply.status();
      await lm.requireModels();
      const witnessed = witnessStatus["witnessedAudit"] === true && auditStatus["healthy"] === true
        && auditStatus["records"] === auditStatus["latestWitnessedSequence"];
      const applyReady = applyStatus["quarantined"] === false;
      return {
        prerequisites: {
          writRenown: true,
          writtenEnforcement: applyReady,
          auditV2: auditStatus["schemaVersion"] === "renown/audit-status@2",
          identityCheckpoints: true,
          witnessedAudit: witnessed,
        },
        evidence: {
          auditStatus: sha256(JSON.stringify(auditStatus)),
          witnessStatus: sha256(JSON.stringify(witnessStatus)),
          applyStatus: sha256(JSON.stringify(applyStatus)),
          requiredModels: sha256("local-math\0local-writer"),
          writAdapter: sha256("writ-renown/committed-head@1"),
          checkpointStore: sha256("renown/identity-checkpoint@1"),
        },
      };
    },
  });
}
