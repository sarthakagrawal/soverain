import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { stableJson } from "./util.ts";

interface ConsumedApproval {
  readonly approvalDigest: string;
  readonly candidateTree: string;
  readonly consumedAt: string;
}

interface ApprovalLedgerV1 {
  readonly schemaVersion: 1;
  readonly consumed: readonly ConsumedApproval[];
}

export interface ApprovalConsumption {
  readonly ok: boolean;
  readonly error: string | null;
}

const DIGEST = /^[0-9a-f]{64}$/;
const GIT_OBJECT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

function readLedger(path: string): ApprovalLedgerV1 {
  if (!existsSync(path)) throw new Error("Approval ledger is missing; initialize it through the trusted bootstrap before authorizing a protected commit.");
  const info = lstatSync(path);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error("Approval ledger must be a regular non-symlink file.");
  if ((info.mode & 0o077) !== 0) throw new Error("Approval ledger permissions must not grant group or other access.");
  if (typeof process.getuid === "function" && info.uid !== process.getuid()) throw new Error("Approval ledger must be owned by the verifier user.");
  const value = JSON.parse(readFileSync(path, "utf8")) as Partial<ApprovalLedgerV1>;
  if (value.schemaVersion !== 1 || !Array.isArray(value.consumed)) throw new Error("Approval ledger is invalid.");
  const consumed: ConsumedApproval[] = [];
  for (const [index, item] of value.consumed.entries()) {
    if (
      typeof item !== "object" || item === null ||
      Object.keys(item).sort().join("\0") !== "approvalDigest\0candidateTree\0consumedAt" ||
      !DIGEST.test(item.approvalDigest) ||
      !GIT_OBJECT.test(item.candidateTree) ||
      typeof item.consumedAt !== "string" || !Number.isFinite(Date.parse(item.consumedAt))
    ) {
      throw new Error(`Approval ledger entry ${index} is invalid.`);
    }
    consumed.push(item);
  }
  return { schemaVersion: 1, consumed };
}

export function initializeProtectedApprovalLedger(ledgerPathInput: string): ApprovalConsumption {
  const ledgerPath = resolve(ledgerPathInput);
  const parent = dirname(ledgerPath);
  let descriptor = -1;
  try {
    mkdirSync(parent, { recursive: true, mode: 0o700 });
    const parentInfo = lstatSync(parent);
    if (!parentInfo.isDirectory() || parentInfo.isSymbolicLink()) return { ok: false, error: "Approval ledger parent must be a regular directory." };
    if ((parentInfo.mode & 0o077) !== 0) return { ok: false, error: "Approval ledger parent permissions must not grant group or other access." };
    if (typeof process.getuid === "function" && parentInfo.uid !== process.getuid()) return { ok: false, error: "Approval ledger parent must be owned by the verifier user." };
    descriptor = openSync(ledgerPath, "wx", 0o600);
    writeFileSync(descriptor, stableJson({ schemaVersion: 1, consumed: [] }), "utf8");
    fsyncSync(descriptor);
    closeSync(descriptor);
    descriptor = -1;
    fsyncDirectory(parent);
    return { ok: true, error: null };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  } finally {
    if (descriptor >= 0) closeSync(descriptor);
  }
}

function fsyncDirectory(path: string): void {
  const descriptor = openSync(path, "r");
  try {
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
}

export function consumeProtectedApproval(options: {
  readonly ledgerPath: string;
  readonly approvalDigest: string;
  readonly candidateTree: string;
  readonly consumedAt: string;
}): ApprovalConsumption {
  if (!DIGEST.test(options.approvalDigest)) return { ok: false, error: "Approval digest is invalid." };
  if (!GIT_OBJECT.test(options.candidateTree)) return { ok: false, error: "Candidate tree is invalid." };
  if (!Number.isFinite(Date.parse(options.consumedAt))) return { ok: false, error: "Consumption timestamp is invalid." };
  const ledgerPath = resolve(options.ledgerPath);
  const parent = dirname(ledgerPath);
  if (!existsSync(parent)) return { ok: false, error: "Approval ledger parent is missing." };
  const parentInfo = lstatSync(parent);
  if (!parentInfo.isDirectory() || parentInfo.isSymbolicLink()) return { ok: false, error: "Approval ledger parent must be a regular directory." };
  if ((parentInfo.mode & 0o077) !== 0) return { ok: false, error: "Approval ledger parent permissions must not grant group or other access." };
  if (typeof process.getuid === "function" && parentInfo.uid !== process.getuid()) return { ok: false, error: "Approval ledger parent must be owned by the verifier user." };
  const lockPath = `${ledgerPath}.lock`;
  let lock = -1;
  let temporary: string | null = null;
  try {
    lock = openSync(lockPath, "wx", 0o600);
    const ledger = readLedger(ledgerPath);
    if (ledger.consumed.some((item) => item.approvalDigest === options.approvalDigest)) {
      return { ok: false, error: "Approval has already been consumed." };
    }
    const next: ApprovalLedgerV1 = {
      schemaVersion: 1,
      consumed: [
        ...ledger.consumed,
        {
          approvalDigest: options.approvalDigest,
          candidateTree: options.candidateTree,
          consumedAt: options.consumedAt,
        },
      ],
    };
    temporary = `${ledgerPath}.candidate-${process.pid}-${randomUUID()}`;
    const output = openSync(temporary, "wx", 0o600);
    try {
      writeFileSync(output, stableJson(next), "utf8");
      fsyncSync(output);
    } finally {
      closeSync(output);
    }
    renameSync(temporary, ledgerPath);
    temporary = null;
    fsyncDirectory(parent);
    return { ok: true, error: null };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  } finally {
    if (temporary !== null) rmSync(temporary, { force: true });
    if (lock >= 0) {
      closeSync(lock);
      rmSync(lockPath, { force: true });
    }
  }
}
