import { createHash, randomUUID } from "node:crypto";
import {
  chmodSync,
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { spawnSync } from "node:child_process";
import { arch, platform } from "node:os";
import { isGovernancePath, loadProtectedManifest, protectedManifestDigest } from "./protected.ts";
import { normalizePath, REPO_ROOT, sha256, stableJson } from "./util.ts";

const DIGEST = /^[0-9a-f]{64}$/;
const COMMIT = /^[0-9a-f]{40,64}$/;
const CHANGE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const GATE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const GUARANTEE_ID = /^[A-Z][A-Z0-9-]{0,31}$/;
const IMAGE = /^(?:sha256:[0-9a-f]{64}|[^\s@]+@sha256:[0-9a-f]{64})$/;
const SAFE_PATH = /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))(?!.*\\)(?!.*[?*])[A-Za-z0-9._@+/-]+$/;
const APPROVAL_STATEMENT = "I reviewed and approve the exact bytes identified by this receipt for commit.";

export type PayloadOperation = "add" | "modify" | "delete";

export interface ProtectedPayloadPath {
  readonly path: string;
  readonly operation: PayloadOperation;
  readonly mode: "100644" | "100755" | null;
  readonly sha256: string | null;
}

export interface ProtectedChangeManifest {
  readonly schema: "protected-change-manifest@1";
  readonly changeId: string;
  readonly repository: { readonly root: string; readonly baseCommit: string };
  readonly proposal: { readonly path: string; readonly sha256: string };
  readonly payloadPaths: readonly ProtectedPayloadPath[];
  readonly controllerArtifacts: {
    readonly manifest: string;
    readonly audit: string;
    readonly evidence: string;
    readonly approval: string;
    readonly approvalSignature: string;
  };
  readonly implementerId: string;
  readonly auditorId: string;
  readonly requiredGateIds: readonly string[];
  readonly guarantees: readonly string[];
  readonly candidateDigest: string;
  readonly nonce: string;
  readonly expiresAt: string;
  readonly commitSubject: string;
}

export interface ProtectedChangeCheck {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly manifestDigest: string;
  readonly candidateDigest: string;
  readonly payloadPaths: readonly string[];
  readonly finalPaths: readonly string[];
  readonly auditDigest?: string;
  readonly evidenceDigest?: string;
  readonly approvalReceiptId?: string;
}

interface SignerPolicy {
  readonly schemaVersion: 2;
  readonly humanRatified: true;
  readonly requiredKeyType: "ssh-ed25519";
  readonly allowedSignersFile: string;
  readonly allowedPrincipal: string;
  readonly agentSubmissionMayTouchProtectedSurface: true;
  readonly agentProtectedRoute: "receipt-gated-exact-bytes";
  readonly requireExactTreeReview: true;
  readonly signatureNamespace: string;
  readonly approvalMaxAgeSeconds: number;
  readonly replayLedger: string;
  readonly governanceChangesRequireDirectHumanApproval: true;
}

interface AuditReceipt {
  readonly schema: "protected-change-audit@1";
  readonly changeId: string;
  readonly manifestDigest: string;
  readonly candidateDigest: string;
  readonly auditorId: string;
  readonly implementerId: string;
  readonly baseCommit: string;
  readonly exactPaths: readonly string[];
  readonly structuralChecks: Record<string, boolean>;
  readonly dispositions: readonly { readonly id: string; readonly status: string; readonly evidence: readonly string[]; readonly note: string }[];
  readonly findings: readonly { readonly severity: string; readonly status: string; readonly summary: string }[];
  readonly clarificationProposal: { readonly path: string; readonly sha256: string; readonly applied: false };
  readonly outcome: "pass";
  readonly observedAt: string;
}

interface EvidenceGateV1 {
  readonly id: string;
  readonly status: "pass";
  readonly evidenceDigest: string;
  readonly observedAt: string;
}

interface LocalEvidenceGate extends EvidenceGateV1 {
  readonly verification: "controller-rerun";
}

export interface ExternalEvidenceConsumer {
  readonly id: string;
  readonly consumerDigest: string;
  readonly command: readonly string[];
  readonly receipt: { readonly path: string; readonly sha256: string };
}

export interface ExternalEvidenceGate extends EvidenceGateV1 {
  readonly verification: "external-candidate-receipts";
  readonly impactDigest: string;
  readonly consumers: readonly ExternalEvidenceConsumer[];
}

type EvidenceGateV2 = LocalEvidenceGate | ExternalEvidenceGate;

interface EvidenceReceiptBase {
  readonly changeId: string;
  readonly manifestDigest: string;
  readonly candidateDigest: string;
  readonly baseCommit: string;
  readonly environment: { readonly platform: string; readonly architecture: string; readonly runtime: string; readonly isolation: string };
  readonly observedAt: string;
}

interface EvidenceReceiptV1 extends EvidenceReceiptBase {
  readonly schema: "protected-change-evidence@1";
  readonly gates: readonly EvidenceGateV1[];
}

interface EvidenceReceiptV2 extends EvidenceReceiptBase {
  readonly schema: "protected-change-evidence@2";
  readonly gates: readonly EvidenceGateV2[];
}

type EvidenceReceipt = EvidenceReceiptV1 | EvidenceReceiptV2;

interface CandidateCompatibilityReceipt {
  readonly schema: "fleet-candidate-compatibility@1";
  readonly candidate: {
    readonly changeId: string;
    readonly baseCommit: string;
    readonly manifestDigest: string;
    readonly candidateDigest: string;
    readonly authoritySourceDigest: string;
    readonly expiresAt: string;
  };
  readonly consumerId: string;
  readonly consumerDigest: string;
  readonly consumerCommit: string;
  readonly consumerTreeDigest: string;
  readonly protectedManifestDigest: string;
  readonly dependencyBundle: {
    readonly path: string;
    readonly manifestSha256: string;
    readonly archiveSha256: string;
    readonly authorityPackagesDigest: string;
  };
  readonly environment: {
    readonly platform: "linux";
    readonly architecture: string;
    readonly runtime: string;
    readonly sandbox: "linux-rootless-podman";
    readonly network: "none";
    readonly sourceMount: "read-only";
    readonly dependencyMount: "read-only";
    readonly lifecycleScripts: "disabled";
    readonly packageAuthority: "SOVERAIN2_ROOT-read-only-links";
    readonly verifierImage: string;
  };
  readonly command: readonly string[];
  readonly result: "pass";
  readonly observedAt: string;
  readonly evidence: {
    readonly exitCode: 0;
    readonly outputDigest: string;
    readonly excerpt: string;
    readonly log: { readonly path: string; readonly sha256: string };
  };
}

interface ApprovalReceipt {
  readonly schema: "protected-change-approval@1";
  readonly receiptId: string;
  readonly changeId: string;
  readonly repositoryRoot: string;
  readonly baseCommit: string;
  readonly proposalDigest: string;
  readonly manifestDigest: string;
  readonly candidateDigest: string;
  readonly auditDigest: string;
  readonly evidenceDigest: string;
  readonly exactPaths: readonly string[];
  readonly nonce: string;
  readonly approvedAt: string;
  readonly expiresAt: string;
  readonly principal: string;
  readonly statement: typeof APPROVAL_STATEMENT;
  readonly signatureFile: string;
}

type GatePolicy =
  | { readonly kind: "rerun"; readonly argv: readonly string[] }
  | {
      readonly kind: "external-candidate-receipts";
      readonly requiredConsumers: readonly {
        readonly id: string;
        readonly command: readonly string[];
      }[];
    }
  | { readonly kind: "unavailable" };

const REQUIRED_IMPACTED_CONSUMERS = Object.freeze([
  { id: "ai-skill-creation", command: ["/bin/sh", "-ceu", "bun test"] },
  { id: "mita", command: ["/bin/sh", "-ceu", "bun test"] },
  { id: "wholenest", command: ["/bin/sh", "-ceu", "npm run verify:soverain"] },
] as const);

const GATE_POLICIES: Readonly<Record<string, GatePolicy>> = Object.freeze({
  "writ-contract": { kind: "rerun", argv: ["bun", "test", "packages/writ-core/test", "conformance/writ/desk-invariants.test.ts"] },
  "shore-linux": { kind: "unavailable" },
  "renown-targeted": { kind: "rerun", argv: ["bun", "test", "packages/renown-core/test", "packages/renown-index/test", "packages/renown-algebra/test", "packages/renown-profiles-code/test", "packages/renown-identity/test", "packages/renown-lsp/test", "packages/renown-mcp/test", "products/renown-vscode/test", "conformance/renown", "conformance/renown-index", "conformance/renown-profiles", "conformance/renown-identity", "conformance/renown-mcp", "conformance/renown-e2e"] },
  "full-bun": { kind: "rerun", argv: ["bun", "test"] },
  "typescript-build": { kind: "rerun", argv: ["bunx", "tsc", "-b", "--force"] },
  "build-health": { kind: "rerun", argv: ["bun", "test", "conformance/build-health.test.ts"] },
  "fleet-protected": { kind: "rerun", argv: ["bun", "test", "fleet/test/protected.test.ts", "fleet/test/protected-change.test.ts"] },
  "fleet-stack": { kind: "rerun", argv: ["bun", "test", "fleet/test"] },
  "impacted-consumers-linux": { kind: "external-candidate-receipts", requiredConsumers: REQUIRED_IMPACTED_CONSUMERS },
});

function git(root: string, args: readonly string[], env?: NodeJS.ProcessEnv) {
  return spawnSync("git", ["-C", root, ...args], { encoding: "utf8", timeout: 900_000, env: env ?? process.env });
}

function run(root: string, argv: readonly string[]) {
  return spawnSync(argv[0]!, argv.slice(1), { cwd: root, encoding: "utf8", timeout: 1_800_000 });
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`${label} must be an object.`);
  return value as Record<string, unknown>;
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[], label: string): void {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) {
    throw new Error(`${label} has unexpected or missing fields: expected ${expected.join(", ")}; got ${actual.join(", ")}.`);
  }
}

function stringArray(value: unknown, label: string): readonly string[] {
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) throw new Error(`${label} must be an array of strings.`);
  if (new Set(value).size !== value.length) throw new Error(`${label} contains duplicates.`);
  return value;
}

function parseJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

function safePath(value: unknown, label: string): string {
  if (typeof value !== "string" || !SAFE_PATH.test(value)) throw new Error(`${label} is not a safe explicit repository path.`);
  return value;
}

function digest(value: unknown, label: string): string {
  if (typeof value !== "string" || !DIGEST.test(value)) throw new Error(`${label} is not a sha256 digest.`);
  return value;
}

function authorityPackageSetDigest(root: string): string {
  const packageRoot = join(root, "packages");
  if (!existsSync(packageRoot) || !lstatSync(packageRoot).isDirectory()) throw new Error("Canonical package root is missing.");
  const rows: string[] = [];
  const names = new Set<string>();
  for (const entry of readdirSync(packageRoot, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name))) {
    if (!entry.isDirectory()) continue;
    const path = join(packageRoot, entry.name, "package.json");
    if (!existsSync(path) || !lstatSync(path).isFile()) continue;
    const bytes = readFileSync(path);
    const value = JSON.parse(bytes.toString("utf8")) as { readonly name?: unknown };
    if (typeof value.name !== "string" || !value.name.startsWith("@soverain/")) continue;
    if (!/^[a-z0-9][a-z0-9-]*$/.test(entry.name) || value.name !== `@soverain/${entry.name}` || names.has(value.name)) throw new Error("Canonical package identity is invalid or duplicated.");
    names.add(value.name);
    rows.push(`${value.name}\tpackages/${entry.name}\t${sha256(bytes)}`);
  }
  if (rows.length === 0) throw new Error("Canonical package set is empty.");
  return sha256(`${rows.join("\n")}\n`);
}

function commit(value: unknown, label: string): string {
  if (typeof value !== "string" || !COMMIT.test(value)) throw new Error(`${label} is not a full commit identifier.`);
  return value;
}

function parseProtectedChangeManifest(input: unknown): ProtectedChangeManifest {
  const value = record(input, "protected change manifest");
  exactKeys(value, ["schema", "changeId", "repository", "proposal", "payloadPaths", "controllerArtifacts", "implementerId", "auditorId", "requiredGateIds", "guarantees", "candidateDigest", "nonce", "expiresAt", "commitSubject"], "protected change manifest");
  if (value.schema !== "protected-change-manifest@1") throw new Error("Unsupported protected change manifest schema.");
  if (typeof value.changeId !== "string" || !CHANGE_ID.test(value.changeId)) throw new Error("Invalid protected change id.");
  const repository = record(value.repository, "repository");
  exactKeys(repository, ["root", "baseCommit"], "repository");
  if (typeof repository.root !== "string" || repository.root.length === 0) throw new Error("repository.root is required.");
  commit(repository.baseCommit, "repository.baseCommit");
  const proposal = record(value.proposal, "proposal");
  exactKeys(proposal, ["path", "sha256"], "proposal");
  safePath(proposal.path, "proposal.path");
  digest(proposal.sha256, "proposal.sha256");
  if (!Array.isArray(value.payloadPaths) || value.payloadPaths.length === 0) throw new Error("payloadPaths must be non-empty.");
  const payloadPaths = value.payloadPaths.map((item, index) => {
    const entry = record(item, `payloadPaths[${index}]`);
    exactKeys(entry, ["path", "operation", "mode", "sha256"], `payloadPaths[${index}]`);
    const pathValue = safePath(entry.path, `payloadPaths[${index}].path`);
    if (!(["add", "modify", "delete"] as unknown[]).includes(entry.operation)) throw new Error(`payloadPaths[${index}].operation is invalid.`);
    if (!(["100644", "100755", null] as unknown[]).includes(entry.mode)) throw new Error(`payloadPaths[${index}].mode is invalid.`);
    if (entry.operation === "delete") {
      if (entry.mode !== null || entry.sha256 !== null) throw new Error(`Deleted payload ${pathValue} must have null mode and digest.`);
    } else {
      digest(entry.sha256, `payloadPaths[${index}].sha256`);
      if (entry.mode === null) throw new Error(`Non-deleted payload ${pathValue} requires a mode.`);
    }
    return entry as unknown as ProtectedPayloadPath;
  });
  const payloadNames = payloadPaths.map((entry) => entry.path);
  if (new Set(payloadNames).size !== payloadNames.length) throw new Error("payloadPaths contains duplicate paths.");
  const controllerArtifacts = record(value.controllerArtifacts, "controllerArtifacts");
  exactKeys(controllerArtifacts, ["manifest", "audit", "evidence", "approval", "approvalSignature"], "controllerArtifacts");
  for (const [key, pathValue] of Object.entries(controllerArtifacts)) safePath(pathValue, `controllerArtifacts.${key}`);
  const artifactNames = Object.values(controllerArtifacts) as string[];
  if (new Set(artifactNames).size !== artifactNames.length || artifactNames.some((pathValue) => payloadNames.includes(pathValue))) {
    throw new Error("Controller artifact paths must be distinct from one another and the payload.");
  }
  if (typeof value.implementerId !== "string" || value.implementerId.length === 0 || value.implementerId.length > 200 || typeof value.auditorId !== "string" || value.auditorId.length === 0 || value.auditorId.length > 200) throw new Error("Implementer and auditor identities are required and bounded.");
  if (value.implementerId === value.auditorId) throw new Error("Implementer and auditor identities must differ.");
  const gateIds = stringArray(value.requiredGateIds, "requiredGateIds");
  if (gateIds.length === 0 || !gateIds.every((id) => GATE_ID.test(id))) throw new Error("requiredGateIds must contain valid gate identifiers.");
  const guarantees = stringArray(value.guarantees, "guarantees");
  if (guarantees.length === 0 || !guarantees.every((id) => GUARANTEE_ID.test(id))) throw new Error("guarantees must contain valid guarantee identifiers.");
  digest(value.candidateDigest, "candidateDigest");
  if (typeof value.nonce !== "string" || !/^[A-Za-z0-9_-]{16,128}$/.test(value.nonce)) throw new Error("Invalid replay nonce.");
  if (typeof value.expiresAt !== "string" || !Number.isFinite(Date.parse(value.expiresAt))) throw new Error("Invalid manifest expiry.");
  if (typeof value.commitSubject !== "string" || value.commitSubject.length < 1 || value.commitSubject.length > 72 || /[\r\n]/.test(value.commitSubject)) throw new Error("Invalid commit subject.");
  return value as unknown as ProtectedChangeManifest;
}

export function loadProtectedChangeManifest(path: string): ProtectedChangeManifest {
  return parseProtectedChangeManifest(parseJson(path));
}

function loadSignerPolicy(root: string): SignerPolicy {
  const value = record(parseJson(join(root, "fleet/config/signer-policy.json")), "signer policy");
  exactKeys(value, ["schemaVersion", "humanRatified", "requiredKeyType", "allowedSignersFile", "allowedPrincipal", "agentSubmissionMayTouchProtectedSurface", "agentProtectedRoute", "requireExactTreeReview", "signatureNamespace", "approvalMaxAgeSeconds", "replayLedger", "governanceChangesRequireDirectHumanApproval", "note"], "signer policy");
  if (value.schemaVersion !== 2 || value.humanRatified !== true || value.requiredKeyType !== "ssh-ed25519" || value.agentSubmissionMayTouchProtectedSurface !== true || value.agentProtectedRoute !== "receipt-gated-exact-bytes" || value.requireExactTreeReview !== true || value.governanceChangesRequireDirectHumanApproval !== true) throw new Error("Signer policy is not a ratified v2 exact-byte policy.");
  if (typeof value.allowedSignersFile !== "string" || typeof value.allowedPrincipal !== "string" || typeof value.signatureNamespace !== "string" || typeof value.replayLedger !== "string" || typeof value.approvalMaxAgeSeconds !== "number") throw new Error("Signer policy is incomplete.");
  return value as unknown as SignerPolicy;
}

export function protectedChangeManifestDigest(manifest: ProtectedChangeManifest): string {
  return sha256(stableJson(manifest));
}

export function canonicalCandidateDigest(manifest: Pick<ProtectedChangeManifest, "repository" | "payloadPaths">): string {
  return sha256(stableJson({
    schema: "protected-change-candidate@1",
    baseCommit: manifest.repository.baseCommit,
    payloadPaths: [...manifest.payloadPaths].sort((left, right) => left.path.localeCompare(right.path)),
  }));
}

export function canonicalCandidateSourceDigest(root: string, manifest: ProtectedChangeManifest): string {
  const tree = git(realpathSync(root), ["rev-parse", `${manifest.repository.baseCommit}^{tree}`]);
  if (tree.status !== 0 || !/^[0-9a-f]{40,64}$/.test(tree.stdout.trim())) throw new Error("Cannot resolve the candidate base tree.");
  return sha256(stableJson({
    schema: "protected-candidate-source@1",
    baseTree: tree.stdout.trim(),
    candidateDigest: manifest.candidateDigest,
    manifestDigest: protectedChangeManifestDigest(manifest),
  }));
}

function containedPath(root: string, logicalPath: string, allowMissing: boolean): string {
  const rootReal = realpathSync(root);
  const target = resolve(rootReal, logicalPath);
  if (target !== rootReal && !target.startsWith(`${rootReal}${sep}`)) throw new Error(`${logicalPath} escapes the repository.`);
  let cursor = rootReal;
  for (const component of logicalPath.split("/")) {
    cursor = join(cursor, component);
    if (!existsSync(cursor)) {
      if (allowMissing) break;
      throw new Error(`${logicalPath} does not exist.`);
    }
    if (lstatSync(cursor).isSymbolicLink()) throw new Error(`${logicalPath} traverses a symlink.`);
  }
  if (existsSync(target)) {
    const real = realpathSync(target);
    if (real !== rootReal && !real.startsWith(`${rootReal}${sep}`)) throw new Error(`${logicalPath} resolves outside the repository.`);
  }
  return target;
}

function baseEntry(root: string, base: string, path: string): { mode: string; type: string } | null {
  const result = git(root, ["ls-tree", base, "--", path]);
  if (result.status !== 0) throw new Error(`Cannot inspect ${path} at base: ${(result.stderr || result.stdout).trim()}`);
  const line = result.stdout.trim();
  if (line === "") return null;
  const matched = /^(\d{6})\s+(\w+)\s+[0-9a-f]+\t/.exec(line);
  if (!matched) throw new Error(`Cannot parse base tree entry for ${path}.`);
  return { mode: matched[1]!, type: matched[2]! };
}

function currentMode(path: string): "100644" | "100755" {
  const mode = lstatSync(path).mode;
  return (mode & 0o111) === 0 ? "100644" : "100755";
}

function changedPaths(root: string, base: string): readonly string[] {
  const tracked = git(root, ["diff", "--name-only", "--diff-filter=ACDMRTUXB", base, "--"]);
  if (tracked.status !== 0) throw new Error(`Cannot inspect candidate diff: ${(tracked.stderr || tracked.stdout).trim()}`);
  const untracked = git(root, ["ls-files", "--others", "--exclude-standard"]);
  if (untracked.status !== 0) throw new Error(`Cannot inspect untracked paths: ${(untracked.stderr || untracked.stdout).trim()}`);
  return [...new Set(`${tracked.stdout}\n${untracked.stdout}`.split(/\r?\n/).map((path) => path.trim()).filter(Boolean))].sort();
}

function samePaths(left: readonly string[], right: readonly string[]): boolean {
  const a = [...left].sort();
  const b = [...right].sort();
  return a.length === b.length && a.every((path, index) => path === b[index]);
}

function verifyPayload(root: string, manifest: ProtectedChangeManifest, errors: string[]): void {
  const head = git(root, ["rev-parse", "HEAD"]);
  if (head.status !== 0 || head.stdout.trim() !== manifest.repository.baseCommit) errors.push(`HEAD must equal pinned base ${manifest.repository.baseCommit}.`);
  const manifestRoot = realpathSync(manifest.repository.root);
  if (manifestRoot !== realpathSync(root)) errors.push(`Manifest repository root ${manifestRoot} does not equal ${realpathSync(root)}.`);
  const proposalPath = containedPath(root, manifest.proposal.path, false);
  if (sha256(readFileSync(proposalPath)) !== manifest.proposal.sha256) errors.push("Proposal digest does not match the pinned proposal bytes.");
  if (canonicalCandidateDigest(manifest) !== manifest.candidateDigest) errors.push("Candidate digest does not match the manifest payload records.");
  const protectedManifest = loadProtectedManifest(root);
  const allowedGates = new Set(protectedManifest.allowedGateIds);
  for (const id of manifest.requiredGateIds) if (!allowedGates.has(id) || !(id in GATE_POLICIES)) errors.push(`Gate ${id} is not allowlisted.`);
  for (const entry of manifest.payloadPaths) {
    try {
      const path = containedPath(root, entry.path, entry.operation === "delete");
      const before = baseEntry(root, manifest.repository.baseCommit, entry.path);
      const present = existsSync(path);
      if (before?.type === "commit" || before?.mode === "160000") errors.push(`${entry.path} is a submodule.`);
      if (entry.operation === "add" && (before !== null || !present)) errors.push(`${entry.path} is not an addition relative to base.`);
      if (entry.operation === "modify" && (before === null || !present)) errors.push(`${entry.path} is not a modification relative to base.`);
      if (entry.operation === "delete" && (before === null || present)) errors.push(`${entry.path} is not a deletion relative to base.`);
      if (present) {
        if (!lstatSync(path).isFile()) errors.push(`${entry.path} is not a regular file.`);
        else {
          if (sha256(readFileSync(path)) !== entry.sha256) errors.push(`${entry.path} byte digest differs from the manifest.`);
          if (currentMode(path) !== entry.mode) errors.push(`${entry.path} mode differs from the manifest.`);
        }
      }
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }
}

function artifactPaths(manifest: ProtectedChangeManifest): readonly string[] {
  return Object.values(manifest.controllerArtifacts).sort();
}

function expectedControllerArtifacts(changeId: string): ProtectedChangeManifest["controllerArtifacts"] {
  const root = `fleet/protected-changes/${changeId}`;
  return {
    manifest: `${root}/manifest.json`,
    audit: `${root}/audit.json`,
    evidence: `${root}/evidence.json`,
    approval: `${root}/approval.json`,
    approvalSignature: `${root}/approval.sig`,
  };
}

function loadAudit(root: string, path: string): AuditReceipt {
  const value = record(parseJson(containedPath(root, path, false)), "audit receipt");
  exactKeys(value, ["schema", "changeId", "manifestDigest", "candidateDigest", "auditorId", "implementerId", "baseCommit", "exactPaths", "structuralChecks", "dispositions", "findings", "clarificationProposal", "outcome", "observedAt"], "audit receipt");
  const checks = record(value.structuralChecks, "audit structuralChecks");
  exactKeys(checks, ["pathEquality", "noUnrelatedHunks", "noMerges", "noSymlinks", "noSubmodules", "noIgnoredEscapes"], "audit structuralChecks");
  if (!Object.values(checks).every((item) => item === true)) throw new Error("Every audit structural check must be true.");
  if (!Array.isArray(value.dispositions)) throw new Error("Audit dispositions must be an array.");
  for (const [index, item] of value.dispositions.entries()) {
    const disposition = record(item, `audit dispositions[${index}]`);
    exactKeys(disposition, ["id", "status", "evidence", "note"], `audit dispositions[${index}]`);
    stringArray(disposition.evidence, `audit dispositions[${index}].evidence`);
  }
  if (!Array.isArray(value.findings)) throw new Error("Audit findings must be an array.");
  for (const [index, item] of value.findings.entries()) exactKeys(record(item, `audit findings[${index}]`), ["severity", "status", "summary"], `audit findings[${index}]`);
  exactKeys(record(value.clarificationProposal, "audit clarificationProposal"), ["path", "sha256", "applied"], "audit clarificationProposal");
  stringArray(value.exactPaths, "audit exactPaths");
  return value as unknown as AuditReceipt;
}

function loadEvidence(root: string, path: string): EvidenceReceipt {
  const value = record(parseJson(containedPath(root, path, false)), "evidence receipt");
  exactKeys(value, ["schema", "changeId", "manifestDigest", "candidateDigest", "baseCommit", "environment", "gates", "observedAt"], "evidence receipt");
  exactKeys(record(value.environment, "evidence environment"), ["platform", "architecture", "runtime", "isolation"], "evidence environment");
  if (value.schema !== "protected-change-evidence@1" && value.schema !== "protected-change-evidence@2") throw new Error("Unsupported protected change evidence schema.");
  if (!Array.isArray(value.gates)) throw new Error("Evidence gates must be an array.");
  for (const [index, item] of value.gates.entries()) {
    const gate = record(item, `evidence gates[${index}]`);
    if (value.schema === "protected-change-evidence@1") {
      exactKeys(gate, ["id", "status", "evidenceDigest", "observedAt"], `evidence gates[${index}]`);
      continue;
    }
    if (gate.verification === "controller-rerun") {
      exactKeys(gate, ["id", "status", "evidenceDigest", "observedAt", "verification"], `evidence gates[${index}]`);
      continue;
    }
    exactKeys(gate, ["id", "status", "evidenceDigest", "observedAt", "verification", "impactDigest", "consumers"], `evidence gates[${index}]`);
    if (gate.verification !== "external-candidate-receipts" || !Array.isArray(gate.consumers) || gate.consumers.length === 0) throw new Error(`evidence gates[${index}] has an invalid external verification contract.`);
    digest(gate.impactDigest, "External evidence impact digest");
    for (const [consumerIndex, item] of gate.consumers.entries()) {
      const consumer = record(item, `evidence gates[${index}].consumers[${consumerIndex}]`);
      exactKeys(consumer, ["id", "consumerDigest", "command", "receipt"], `evidence gates[${index}].consumers[${consumerIndex}]`);
      if (typeof consumer.id !== "string" || !GATE_ID.test(consumer.id)) throw new Error("External evidence consumer id is invalid.");
      digest(consumer.consumerDigest, "External evidence consumer digest");
      if (!Array.isArray(consumer.command) || consumer.command.length === 0 || !consumer.command.every((part) => typeof part === "string" && part.length > 0)) throw new Error("External evidence command is invalid.");
      const receipt = record(consumer.receipt, "external evidence receipt reference");
      exactKeys(receipt, ["path", "sha256"], "external evidence receipt reference");
      const receiptPath = safePath(receipt.path, "external evidence receipt path");
      if (!receiptPath.startsWith("fleet/.local/receipts/") || !receiptPath.endsWith(".candidate.json")) throw new Error("External evidence receipt path is outside the fixed local receipt directory.");
      digest(receipt.sha256, "External evidence receipt digest");
    }
  }
  return value as unknown as EvidenceReceipt;
}

function loadApproval(root: string, path: string): ApprovalReceipt {
  const value = record(parseJson(containedPath(root, path, false)), "approval receipt");
  exactKeys(value, ["schema", "receiptId", "changeId", "repositoryRoot", "baseCommit", "proposalDigest", "manifestDigest", "candidateDigest", "auditDigest", "evidenceDigest", "exactPaths", "nonce", "approvedAt", "expiresAt", "principal", "statement", "signatureFile"], "approval receipt");
  stringArray(value.exactPaths, "approval exactPaths");
  return value as unknown as ApprovalReceipt;
}

function verifyAudit(root: string, manifest: ProtectedChangeManifest, manifestDigest: string, audit: AuditReceipt, errors: string[]): void {
  if (audit.schema !== "protected-change-audit@1" || audit.outcome !== "pass") errors.push("Audit receipt is not a passing protected-change-audit@1 record.");
  if (audit.changeId !== manifest.changeId || audit.manifestDigest !== manifestDigest || audit.candidateDigest !== manifest.candidateDigest || audit.baseCommit !== manifest.repository.baseCommit) errors.push("Audit receipt is not bound to this manifest, base, and candidate.");
  if (audit.auditorId !== manifest.auditorId || audit.implementerId !== manifest.implementerId || audit.auditorId === audit.implementerId) errors.push("Audit identities do not establish an independent auditor.");
  if (!samePaths(audit.exactPaths ?? [], manifest.payloadPaths.map((entry) => entry.path))) errors.push("Audit exact paths differ from the payload path set.");
  const checks = audit.structuralChecks ?? {};
  for (const key of ["pathEquality", "noUnrelatedHunks", "noMerges", "noSymlinks", "noSubmodules", "noIgnoredEscapes"]) if (checks[key] !== true) errors.push(`Audit structural check ${key} did not pass.`);
  const dispositions = new Map((audit.dispositions ?? []).map((entry) => [entry.id, entry]));
  for (const id of manifest.guarantees) {
    const disposition = dispositions.get(id);
    if (!disposition || !Array.isArray(disposition.evidence) || disposition.evidence.length === 0) errors.push(`Audit has no evidence-backed disposition for ${id}.`);
  }
  const unresolved = (audit.findings ?? []).filter((finding) => ["critical", "high"].includes(finding.severity) && finding.status === "open");
  if (unresolved.length > 0) errors.push("Audit contains unresolved critical or high findings.");
  if (audit.clarificationProposal?.applied !== false || !DIGEST.test(audit.clarificationProposal?.sha256 ?? "")) errors.push("Audit clarification proposal is missing, applied, or undigested.");
  else {
    try {
      const clarificationPath = containedPath(root, audit.clarificationProposal.path, false);
      if (sha256(readFileSync(clarificationPath)) !== audit.clarificationProposal.sha256) errors.push("Clarification proposal digest does not match its bytes.");
    } catch (error) {
      errors.push(`Cannot verify clarification proposal: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

function parseCandidateCompatibilityReceipt(value: unknown): CandidateCompatibilityReceipt {
  const receipt = record(value, "candidate compatibility receipt");
  exactKeys(receipt, [
    "schema", "candidate", "consumerId", "consumerDigest", "consumerCommit",
    "consumerTreeDigest", "protectedManifestDigest", "dependencyBundle",
    "environment", "command", "result", "observedAt", "evidence",
  ], "candidate compatibility receipt");
  if (receipt.schema !== "fleet-candidate-compatibility@1") throw new Error("Unsupported candidate compatibility receipt.");
  const candidate = record(receipt.candidate, "candidate compatibility binding");
  exactKeys(candidate, ["changeId", "baseCommit", "manifestDigest", "candidateDigest", "authoritySourceDigest", "expiresAt"], "candidate compatibility binding");
  if (typeof candidate.changeId !== "string" || !CHANGE_ID.test(candidate.changeId) || typeof candidate.baseCommit !== "string" || !COMMIT.test(candidate.baseCommit)) throw new Error("Candidate compatibility binding identity is invalid.");
  for (const key of ["manifestDigest", "candidateDigest", "authoritySourceDigest"] as const) digest(candidate[key], `candidate.${key}`);
  if (typeof candidate.expiresAt !== "string" || !Number.isFinite(Date.parse(candidate.expiresAt))) throw new Error("Candidate compatibility expiry is invalid.");
  if (typeof receipt.consumerId !== "string" || !GATE_ID.test(receipt.consumerId) || typeof receipt.consumerCommit !== "string" || !COMMIT.test(receipt.consumerCommit)) throw new Error("Candidate compatibility consumer identity is invalid.");
  for (const key of ["consumerDigest", "consumerTreeDigest", "protectedManifestDigest"] as const) digest(receipt[key], key);
  const dependencyBundle = record(receipt.dependencyBundle, "candidate dependency bundle");
  exactKeys(dependencyBundle, ["path", "manifestSha256", "archiveSha256", "authorityPackagesDigest"], "candidate dependency bundle");
  const bundlePath = safePath(dependencyBundle.path, "candidate dependency bundle path");
  if (!bundlePath.startsWith("fleet/.local/dependency-bundles/")) throw new Error("Candidate dependency bundle is outside the fixed local bundle directory.");
  digest(dependencyBundle.manifestSha256, "candidate dependency manifest digest");
  digest(dependencyBundle.archiveSha256, "candidate dependency archive digest");
  digest(dependencyBundle.authorityPackagesDigest, "candidate authority packages digest");
  const environment = record(receipt.environment, "candidate compatibility environment");
  exactKeys(environment, ["platform", "architecture", "runtime", "sandbox", "network", "sourceMount", "dependencyMount", "lifecycleScripts", "packageAuthority", "verifierImage"], "candidate compatibility environment");
  if (environment.platform !== "linux" || environment.sandbox !== "linux-rootless-podman" || environment.network !== "none" || environment.sourceMount !== "read-only" || environment.dependencyMount !== "read-only" || environment.lifecycleScripts !== "disabled" || environment.packageAuthority !== "SOVERAIN2_ROOT-read-only-links" || typeof environment.verifierImage !== "string" || !IMAGE.test(environment.verifierImage)) throw new Error("Candidate compatibility receipt lacks the required Linux isolation contract.");
  if (typeof environment.architecture !== "string" || environment.architecture.length === 0 || typeof environment.runtime !== "string" || environment.runtime.length === 0) throw new Error("Candidate compatibility environment identity is incomplete.");
  if (!Array.isArray(receipt.command) || receipt.command.length === 0 || !receipt.command.every((part) => typeof part === "string" && part.length > 0)) throw new Error("Candidate compatibility command is invalid.");
  if (receipt.result !== "pass" || typeof receipt.observedAt !== "string" || !Number.isFinite(Date.parse(receipt.observedAt))) throw new Error("Candidate compatibility receipt is not a timestamped pass.");
  const evidence = record(receipt.evidence, "candidate compatibility evidence");
  exactKeys(evidence, ["exitCode", "outputDigest", "excerpt", "log"], "candidate compatibility evidence");
  if (evidence.exitCode !== 0 || typeof evidence.outputDigest !== "string" || !DIGEST.test(evidence.outputDigest) || typeof evidence.excerpt !== "string" || evidence.excerpt.length > 4_000) throw new Error("Candidate compatibility execution evidence is invalid.");
  const log = record(evidence.log, "candidate compatibility log");
  exactKeys(log, ["path", "sha256"], "candidate compatibility log");
  const logPath = safePath(log.path, "candidate compatibility log path");
  if (!logPath.startsWith("fleet/.local/verification-logs/") || !logPath.endsWith(".json")) throw new Error("Candidate compatibility log is outside the fixed local log directory.");
  digest(log.sha256, "candidate compatibility log digest");
  return receipt as unknown as CandidateCompatibilityReceipt;
}

function verifyDependencyBundleReference(root: string, receipt: CandidateCompatibilityReceipt): void {
  const manifestPath = containedPath(root, `${receipt.dependencyBundle.path}/manifest.json`, false);
  const archivePath = containedPath(root, `${receipt.dependencyBundle.path}/dependencies.tar`, false);
  const manifestBytes = readFileSync(manifestPath);
  if (sha256(manifestBytes) !== receipt.dependencyBundle.manifestSha256) throw new Error("dependency manifest bytes changed");
  if (sha256(readFileSync(archivePath)) !== receipt.dependencyBundle.archiveSha256) throw new Error("dependency archive bytes changed");
  const bundle = record(JSON.parse(manifestBytes.toString("utf8")), "dependency bundle");
  exactKeys(bundle, ["schema", "consumer", "authority", "authorityPackages", "protectedManifestDigest", "packageManager", "packageJsonDigest", "lockfile", "verifierImage", "archive", "lifecycleScripts", "preparedAt"], "dependency bundle");
  if (bundle.schema !== "fleet-dependency-bundle@1" || bundle.lifecycleScripts !== "disabled" || bundle.verifierImage !== receipt.environment.verifierImage || bundle.protectedManifestDigest !== receipt.protectedManifestDigest) throw new Error("dependency bundle contract differs");
  const consumer = record(bundle.consumer, "dependency bundle consumer");
  exactKeys(consumer, ["id", "digest", "commit", "treeDigest"], "dependency bundle consumer");
  if (consumer.id !== receipt.consumerId || consumer.digest !== receipt.consumerDigest || consumer.commit !== receipt.consumerCommit || consumer.treeDigest !== receipt.consumerTreeDigest) throw new Error("dependency bundle consumer differs");
  const authority = record(bundle.authority, "dependency bundle authority");
  exactKeys(authority, ["kind", "changeId", "baseCommit", "manifestDigest", "candidateDigest", "authoritySourceDigest", "expiresAt"], "dependency bundle authority");
  if (authority.kind !== "protected-candidate") throw new Error("dependency bundle authority is invalid.");
  if (
    authority.changeId !== receipt.candidate.changeId ||
    authority.baseCommit !== receipt.candidate.baseCommit ||
    authority.manifestDigest !== receipt.candidate.manifestDigest ||
    authority.candidateDigest !== receipt.candidate.candidateDigest ||
    authority.authoritySourceDigest !== receipt.candidate.authoritySourceDigest ||
    authority.expiresAt !== receipt.candidate.expiresAt
  ) throw new Error("dependency bundle candidate differs");
  const authorityPackages = record(bundle.authorityPackages, "dependency authority packages");
  exactKeys(authorityPackages, ["digest", "resolution", "dependencyArchive"], "dependency authority packages");
  if (authorityPackages.digest !== receipt.dependencyBundle.authorityPackagesDigest || authorityPackages.resolution !== "canonical-read-only-links" || authorityPackages.dependencyArchive !== "excluded") throw new Error("dependency authority package binding differs");
  if (authorityPackageSetDigest(root) !== receipt.dependencyBundle.authorityPackagesDigest) throw new Error("canonical package set differs from dependency evidence");
  const archive = record(bundle.archive, "dependency bundle archive");
  exactKeys(archive, ["path", "sha256"], "dependency bundle archive");
  if (archive.path !== "dependencies.tar" || archive.sha256 !== receipt.dependencyBundle.archiveSha256) throw new Error("dependency bundle archive binding differs");
  const preparedAt = typeof bundle.preparedAt === "string" ? Date.parse(bundle.preparedAt) : Number.NaN;
  if (!Number.isFinite(preparedAt) || preparedAt > Date.parse(receipt.observedAt)) throw new Error("dependency bundle preparation follows verification");
}

function verifyVerificationLogReference(root: string, receipt: CandidateCompatibilityReceipt): void {
  const bytes = readFileSync(containedPath(root, receipt.evidence.log.path, false));
  if (sha256(bytes) !== receipt.evidence.log.sha256) throw new Error("verification log bytes changed");
  const log = record(JSON.parse(bytes.toString("utf8")), "candidate verification log");
  exactKeys(log, ["schema", "changeId", "authoritySourceDigest", "consumerId", "consumerDigest", "consumerCommit", "command", "dependencyBundle", "verifierImage", "executionNonce", "exitCode", "signal", "outputDigest", "observedAt", "stdout", "stderr"], "candidate verification log");
  if (log.schema !== "fleet-candidate-verification-log@1" || log.changeId !== receipt.candidate.changeId || log.authoritySourceDigest !== receipt.candidate.authoritySourceDigest) throw new Error("verification log candidate binding differs");
  if (log.consumerId !== receipt.consumerId || log.consumerDigest !== receipt.consumerDigest || log.consumerCommit !== receipt.consumerCommit || stableJson(log.command) !== stableJson(receipt.command)) throw new Error("verification log consumer binding differs");
  const dependencyBundle = record(log.dependencyBundle, "verification log dependency bundle");
  exactKeys(dependencyBundle, ["manifestSha256", "archiveSha256", "authorityPackagesDigest"], "verification log dependency bundle");
  if (stableJson(dependencyBundle) !== stableJson({
    manifestSha256: receipt.dependencyBundle.manifestSha256,
    archiveSha256: receipt.dependencyBundle.archiveSha256,
    authorityPackagesDigest: receipt.dependencyBundle.authorityPackagesDigest,
  })) throw new Error("verification log dependency binding differs");
  if (log.verifierImage !== receipt.environment.verifierImage) throw new Error("verification log image binding differs");
  if (typeof log.executionNonce !== "string" || !/^[0-9a-f]{32}$/.test(log.executionNonce)) throw new Error("verification log nonce is invalid");
  if (log.exitCode !== 0 || log.signal !== null || log.outputDigest !== receipt.evidence.outputDigest || log.observedAt !== receipt.observedAt) throw new Error("verification log result binding differs");
  if (typeof log.stdout !== "string" || typeof log.stderr !== "string" || sha256(`${log.stdout}\0${log.stderr}`) !== receipt.evidence.outputDigest) throw new Error("verification log output digest differs");
  if (`${log.stdout}${log.stderr}`.slice(-4_000) !== receipt.evidence.excerpt) throw new Error("verification log excerpt differs");
  const identities = log.stdout.split(/\r?\n/).filter((line) => line.startsWith("FLEET_EXECUTION_METADATA\t"));
  const parts = identities.length === 1 ? identities[0]!.split("\t") : [];
  if (parts.length !== 6 || parts[1] !== log.executionNonce || parts[2] !== "linux" || receipt.environment.architecture !== parts[3] || receipt.environment.runtime !== `bun-${parts[4]};node-${parts[5]};shell-/bin/sh-ceu`) throw new Error("verification log workload identity differs");
}

function externalImpactDigest(root: string, manifest: ProtectedChangeManifest, consumers: readonly ExternalEvidenceConsumer[]): string {
  const ordered = [...consumers].sort((left, right) => left.id.localeCompare(right.id));
  return sha256(stableJson({
    schema: "protected-change-consumer-impact@1",
    manifestDigest: protectedChangeManifestDigest(manifest),
    candidateDigest: manifest.candidateDigest,
    authoritySourceDigest: canonicalCandidateSourceDigest(root, manifest),
    consumers: ordered.map(({ id, consumerDigest, command }) => ({ id, consumerDigest, command })),
  }));
}

function externalGateDigest(gate: Pick<ExternalEvidenceGate, "id" | "impactDigest" | "consumers">): string {
  return sha256(stableJson({
    schema: "protected-external-gate-evidence@1",
    gateId: gate.id,
    impactDigest: gate.impactDigest,
    consumers: [...gate.consumers].sort((left, right) => left.id.localeCompare(right.id)),
  }));
}

function verifyExternalGate(
  root: string,
  manifest: ProtectedChangeManifest,
  manifestDigest: string,
  gate: ExternalEvidenceGate,
  evidenceObservedAt: string,
  errors: string[],
): void {
  if (gate.consumers.length === 0 || new Set(gate.consumers.map((consumer) => consumer.id)).size !== gate.consumers.length || new Set(gate.consumers.map((consumer) => consumer.receipt.path)).size !== gate.consumers.length) {
    errors.push(`External gate ${gate.id} requires unique consumers and receipt paths.`);
    return;
  }
  const policy = GATE_POLICIES[gate.id];
  if (!policy || policy.kind !== "external-candidate-receipts") {
    errors.push(`External gate ${gate.id} has no external policy.`);
    return;
  }
  const expectedConsumers = [...policy.requiredConsumers].sort((left, right) => left.id.localeCompare(right.id));
  const actualConsumers = [...gate.consumers].sort((left, right) => left.id.localeCompare(right.id));
  if (actualConsumers.length !== expectedConsumers.length || actualConsumers.some((consumer, index) => consumer.id !== expectedConsumers[index]!.id || stableJson(consumer.command) !== stableJson(expectedConsumers[index]!.command))) errors.push(`External gate ${gate.id} does not contain the exact required consumer commands.`);
  if (externalGateDigest(gate) !== gate.evidenceDigest) errors.push(`External gate ${gate.id} evidence digest differs from its consumer bindings.`);
  if (externalImpactDigest(root, manifest, gate.consumers) !== gate.impactDigest) errors.push(`External gate ${gate.id} impact digest differs from its candidate and consumers.`);
  const expectedSourceDigest = canonicalCandidateSourceDigest(root, manifest);
  const expectedProtectedManifestDigest = protectedManifestDigest(loadProtectedManifest(root));
  const gateTime = Date.parse(gate.observedAt);
  const evidenceTime = Date.parse(evidenceObservedAt);
  if (!Number.isFinite(gateTime) || !Number.isFinite(evidenceTime) || gateTime > evidenceTime || evidenceTime > Date.now()) errors.push(`External gate ${gate.id} has an invalid observation order.`);
  for (const consumer of gate.consumers) {
    try {
      const receiptPath = containedPath(root, consumer.receipt.path, false);
      const bytes = readFileSync(receiptPath);
      if (sha256(bytes) !== consumer.receipt.sha256) throw new Error("referenced receipt bytes changed");
      const receipt = parseCandidateCompatibilityReceipt(JSON.parse(bytes.toString("utf8")));
      if (
        receipt.candidate.changeId !== manifest.changeId ||
        receipt.candidate.baseCommit !== manifest.repository.baseCommit ||
        receipt.candidate.manifestDigest !== manifestDigest ||
        receipt.candidate.candidateDigest !== manifest.candidateDigest ||
        receipt.candidate.authoritySourceDigest !== expectedSourceDigest
      ) throw new Error("receipt candidate binding differs");
      if (receipt.candidate.expiresAt !== manifest.expiresAt || Date.parse(receipt.candidate.expiresAt) <= Date.now()) throw new Error("receipt candidate is expired or has the wrong expiry");
      if (receipt.protectedManifestDigest !== expectedProtectedManifestDigest) throw new Error("receipt protected manifest differs");
      if (receipt.consumerId !== consumer.id || receipt.consumerDigest !== consumer.consumerDigest || stableJson(receipt.command) !== stableJson(consumer.command)) throw new Error("receipt consumer binding differs");
      verifyDependencyBundleReference(root, receipt);
      verifyVerificationLogReference(root, receipt);
      const receiptTime = Date.parse(receipt.observedAt);
      if (!Number.isFinite(receiptTime) || receiptTime > gateTime) throw new Error("receipt observation follows its gate");
    } catch (error) {
      errors.push(`External gate ${gate.id} consumer ${consumer.id} is invalid: ${error instanceof Error ? error.message : String(error)}.`);
    }
  }
}

export function buildExternalCandidateGate(options: {
  readonly root?: string;
  readonly changeId: string;
  readonly receiptPaths: readonly string[];
}): ExternalEvidenceGate {
  const root = realpathSync(resolve(options.root ?? REPO_ROOT));
  const check = verifyProtectedChange({ root, changeId: options.changeId, requireArtifacts: false });
  if (!check.ok) throw new Error(check.errors.join("\n"));
  if (options.receiptPaths.length === 0) throw new Error("At least one candidate compatibility receipt is required.");
  const manifest = loadProtectedChangeManifest(join(root, "fleet/protected-changes", options.changeId, "manifest.json"));
  const consumers = options.receiptPaths.map((inputPath) => {
    const path = safePath(inputPath, "candidate compatibility receipt path");
    if (!path.startsWith("fleet/.local/receipts/") || !path.endsWith(".candidate.json")) throw new Error("Candidate compatibility receipt is outside the fixed local receipt directory.");
    const bytes = readFileSync(containedPath(root, path, false));
    const receipt = parseCandidateCompatibilityReceipt(JSON.parse(bytes.toString("utf8")));
    return {
      id: receipt.consumerId,
      consumerDigest: receipt.consumerDigest,
      command: receipt.command,
      receipt: { path, sha256: sha256(bytes) },
      observedAt: receipt.observedAt,
    };
  }).sort((left, right) => left.id.localeCompare(right.id));
  const gateSeed = {
    id: "impacted-consumers-linux",
    status: "pass" as const,
    observedAt: consumers.map((consumer) => consumer.observedAt).sort().at(-1)!,
    verification: "external-candidate-receipts" as const,
    consumers: consumers.map(({ observedAt: _observedAt, ...consumer }) => consumer),
  };
  const impactDigest = externalImpactDigest(root, manifest, gateSeed.consumers);
  const gateWithImpact = { ...gateSeed, impactDigest };
  const gate: ExternalEvidenceGate = { ...gateWithImpact, evidenceDigest: externalGateDigest(gateWithImpact) };
  const errors: string[] = [];
  verifyExternalGate(root, manifest, protectedChangeManifestDigest(manifest), gate, gate.observedAt, errors);
  if (errors.length > 0) throw new Error(errors.join("\n"));
  return gate;
}

function verifyEvidence(root: string, manifest: ProtectedChangeManifest, manifestDigest: string, evidence: EvidenceReceipt, errors: string[]): void {
  if (evidence.changeId !== manifest.changeId || evidence.manifestDigest !== manifestDigest || evidence.candidateDigest !== manifest.candidateDigest || evidence.baseCommit !== manifest.repository.baseCommit) errors.push("Evidence receipt is not bound to this manifest, base, and candidate.");
  const gates = new Map((evidence.gates ?? []).map((gate) => [gate.id, gate]));
  if (gates.size !== evidence.gates.length || !samePaths([...gates.keys()], manifest.requiredGateIds)) errors.push("Evidence gate IDs do not exactly equal the required unique gate IDs.");
  for (const id of manifest.requiredGateIds) {
    const gate = gates.get(id);
    if (!gate || gate.status !== "pass" || !DIGEST.test(gate.evidenceDigest)) {
      errors.push(`Required gate ${id} lacks passing digest-bound evidence.`);
      continue;
    }
    const policy = GATE_POLICIES[id];
    if (!policy || policy.kind === "unavailable") {
      errors.push(`Required gate ${id} has no completion contract.`);
      continue;
    }
    if (evidence.schema === "protected-change-evidence@1") {
      if (policy.kind !== "rerun") errors.push(`Required gate ${id} needs protected-change-evidence@2 external validation.`);
      continue;
    }
    const gateV2 = gate as EvidenceGateV2;
    if (policy.kind === "rerun" && gateV2.verification !== "controller-rerun") errors.push(`Required gate ${id} must use controller rerun verification.`);
    if (policy.kind === "external-candidate-receipts") {
      if (gateV2.verification !== "external-candidate-receipts") errors.push(`Required gate ${id} must use candidate receipt validation.`);
      else verifyExternalGate(root, manifest, manifestDigest, gateV2, evidence.observedAt, errors);
    }
  }
}

function verifyApprovalSignature(root: string, approvalPath: string, approval: ApprovalReceipt, policy: SignerPolicy, errors: string[]): void {
  const allowedSignersFile = containedPath(root, policy.allowedSignersFile, false);
  try {
    const allowed = readFileSync(allowedSignersFile, "utf8");
    if (!allowed.includes(policy.requiredKeyType)) errors.push(`Allowed signers file lacks ${policy.requiredKeyType}.`);
  } catch (error) {
    errors.push(`Cannot read allowed signers: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  const signaturePath = containedPath(root, approval.signatureFile, false);
  if (approval.signatureFile === approvalPath) {
    errors.push("Approval signature must be detached from the approval receipt.");
    return;
  }
  const result = spawnSync("ssh-keygen", ["-Y", "verify", "-f", allowedSignersFile, "-I", approval.principal, "-n", policy.signatureNamespace, "-s", signaturePath], {
    input: readFileSync(containedPath(root, approvalPath, false)), encoding: "utf8", timeout: 60_000,
  });
  if (result.status !== 0) errors.push(`Approval signature verification failed: ${(result.stderr || result.stdout).trim()}`);
}

function verifyApproval(root: string, manifest: ProtectedChangeManifest, manifestDigest: string, auditDigest: string, evidenceDigest: string, approval: ApprovalReceipt, errors: string[]): void {
  const policy = loadSignerPolicy(root);
  const payloadPaths = manifest.payloadPaths.map((entry) => entry.path);
  if (approval.schema !== "protected-change-approval@1" || approval.changeId !== manifest.changeId || approval.repositoryRoot !== manifest.repository.root || approval.baseCommit !== manifest.repository.baseCommit || approval.proposalDigest !== manifest.proposal.sha256 || approval.manifestDigest !== manifestDigest || approval.candidateDigest !== manifest.candidateDigest || approval.auditDigest !== auditDigest || approval.evidenceDigest !== evidenceDigest || approval.nonce !== manifest.nonce) errors.push("Approval receipt is not bound to this repository, proposal, manifest, candidate, audit, evidence, base, and nonce.");
  if (!samePaths(approval.exactPaths ?? [], payloadPaths)) errors.push("Approval exact paths differ from the payload path set.");
  if (approval.principal !== policy.allowedPrincipal || approval.statement !== APPROVAL_STATEMENT) errors.push("Approval principal or exact-byte statement is invalid.");
  const approvedAt = Date.parse(approval.approvedAt);
  const expiresAt = Date.parse(approval.expiresAt);
  const manifestExpiry = Date.parse(manifest.expiresAt);
  const now = Date.now();
  if (![approvedAt, expiresAt, manifestExpiry].every(Number.isFinite) || approvedAt > now || expiresAt <= now || manifestExpiry <= now || expiresAt > manifestExpiry || expiresAt - approvedAt > policy.approvalMaxAgeSeconds * 1000) errors.push("Approval or manifest is expired, future-dated, or exceeds the maximum approval lifetime.");
  if (approval.signatureFile !== manifest.controllerArtifacts.approvalSignature) errors.push("Approval points to an unexpected signature artifact.");
  verifyApprovalSignature(root, manifest.controllerArtifacts.approval, approval, policy, errors);
}

export function verifyProtectedChange(options: { readonly root?: string; readonly changeId: string; readonly requireArtifacts?: boolean }): ProtectedChangeCheck {
  const root = realpathSync(resolve(options.root ?? REPO_ROOT));
  if (!CHANGE_ID.test(options.changeId)) throw new Error("Invalid protected change id.");
  const manifestPath = join(root, "fleet/protected-changes", options.changeId, "manifest.json");
  const manifest = loadProtectedChangeManifest(manifestPath);
  const manifestDigest = protectedChangeManifestDigest(manifest);
  const errors: string[] = [];
  if (manifest.changeId !== options.changeId) errors.push("Manifest change id does not match its controller path.");
  const expectedManifestPath = normalizePath(relative(root, manifestPath));
  if (manifest.controllerArtifacts.manifest !== expectedManifestPath) errors.push("Manifest artifact path does not name the loaded manifest.");
  if (stableJson(manifest.controllerArtifacts) !== stableJson(expectedControllerArtifacts(manifest.changeId))) errors.push("Controller artifacts must remain inside the fixed change directory.");
  verifyPayload(root, manifest, errors);
  const protectedManifest = loadProtectedManifest(root);
  const proposalRoot = `${normalizePath(protectedManifest.proposalRoot).replace(/\/+$/u, "")}/`;
  if (!manifest.proposal.path.startsWith(proposalRoot)) errors.push("Proposal path is outside the configured proposal root.");
  const governance = [...manifest.payloadPaths.map((entry) => entry.path), ...artifactPaths(manifest)].filter((path) => isGovernancePath(path, protectedManifest));
  if (governance.length > 0) errors.push(`Receipt route cannot modify governance paths: ${governance.join(", ")}`);
  const requireArtifacts = options.requireArtifacts ?? true;
  let auditDigest: string | undefined;
  let evidenceDigest: string | undefined;
  let approvalReceiptId: string | undefined;
  if (requireArtifacts) {
    try {
      const auditBytes = readFileSync(containedPath(root, manifest.controllerArtifacts.audit, false));
      const evidenceBytes = readFileSync(containedPath(root, manifest.controllerArtifacts.evidence, false));
      auditDigest = sha256(auditBytes);
      evidenceDigest = sha256(evidenceBytes);
      const audit = loadAudit(root, manifest.controllerArtifacts.audit);
      const evidence = loadEvidence(root, manifest.controllerArtifacts.evidence);
      verifyAudit(root, manifest, manifestDigest, audit, errors);
      verifyEvidence(root, manifest, manifestDigest, evidence, errors);
      const approval = loadApproval(root, manifest.controllerArtifacts.approval);
      approvalReceiptId = approval.receiptId;
      verifyApproval(root, manifest, manifestDigest, auditDigest, evidenceDigest, approval, errors);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }
  const expectedPaths = [...manifest.payloadPaths.map((entry) => entry.path), ...(requireArtifacts ? artifactPaths(manifest) : [manifest.controllerArtifacts.manifest])].sort();
  const actualPaths = changedPaths(root, manifest.repository.baseCommit).filter((path) => !path.startsWith(`fleet/.local/protected-changes/${manifest.changeId}/`));
  if (!samePaths(actualPaths, expectedPaths)) errors.push(`Candidate path set differs. Expected ${expectedPaths.join(", ")}; got ${actualPaths.join(", ")}.`);
  return {
    ok: errors.length === 0,
    errors,
    manifestDigest,
    candidateDigest: manifest.candidateDigest,
    payloadPaths: manifest.payloadPaths.map((entry) => entry.path).sort(),
    finalPaths: expectedPaths,
    ...(auditDigest ? { auditDigest } : {}),
    ...(evidenceDigest ? { evidenceDigest } : {}),
    ...(approvalReceiptId ? { approvalReceiptId } : {}),
  };
}

function preparationPath(value: unknown, label: string): string {
  const path = safePath(value, label);
  if (path.split("/").some((part) => part === "" || part === "." || part.toLowerCase() === ".git")) throw new Error(`${label} has a reserved or ambiguous component.`);
  return path;
}

function preparationContained(root: string, path: string, allowMissing = false): string {
  preparationPath(path, "preparation path");
  let cursor = realpathSync(root);
  for (const part of path.split("/")) {
    cursor = join(cursor, part);
    try {
      if (lstatSync(cursor).isSymbolicLink()) throw new Error(`${path} traverses a symlink.`);
    } catch (error) {
      if (allowMissing && (error as NodeJS.ErrnoException).code === "ENOENT") break;
      throw error;
    }
  }
  return resolve(root, path);
}

function preparationBytes(path: string): { readonly bytes: Buffer; readonly mode: "100644" | "100755" } {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw new Error(`${path} is not a regular source file.`);
    if (stat.nlink !== 1) throw new Error(`${path} has multiple hard links.`);
    return { bytes: readFileSync(fd), mode: (stat.mode & 0o111) === 0 ? "100644" : "100755" };
  } finally { closeSync(fd); }
}

/**
 * {<Preparation validates one explicit source map. ^contract ^candidate-preparation>}
 * {<It preserves the source checkout and index. ^preservation>}
 * {<Freeze issues no audit or approval receipt. ^constraint>}
 * {<Governance payloads remain forbidden. ^constraint>}
 * {<Preflight stays read-only unless execute is true. ^constraint>}
 */
export function prepareProtectedChange(options: {
  readonly root?: string;
  readonly changeId: string;
  readonly inputPath: string;
  readonly execute?: boolean;
}): { readonly status: "ready" | "frozen"; readonly candidateRoot: string; readonly branch: string; readonly candidateDigest: string; readonly payloadPaths: readonly string[]; readonly frozen?: { readonly script: string; readonly patch: string; readonly patchDigest: string } } {
  const root = realpathSync(resolve(options.root ?? REPO_ROOT));
  if (!CHANGE_ID.test(options.changeId)) throw new Error("Invalid protected change id.");
  for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES"]) {
    if (process.env[name]) throw new Error(`Preparation refuses inherited ${name}.`);
  }
  const topLevel = git(root, ["rev-parse", "--show-toplevel"]);
  if (topLevel.status !== 0 || realpathSync(topLevel.stdout.trim()) !== root) throw new Error("Preparation root must be the repository worktree root.");
  const inputPath = preparationContained(root, preparationPath(options.inputPath, "inputPath"));
  const input = record(JSON.parse(preparationBytes(inputPath).bytes.toString("utf8")), "preparation");
  exactKeys(input, ["schema", "manifest", "sources"], "preparation");
  if (input.schema !== "protected-change-preparation@1") throw new Error("Unsupported preparation schema.");
  const pinned = record(input.manifest, "preparation.manifest");
  exactKeys(pinned, ["path", "sha256"], "preparation.manifest");
  const manifestPath = preparationContained(root, preparationPath(pinned.path, "preparation.manifest.path"));
  const manifestBytes = preparationBytes(manifestPath).bytes;
  if (sha256(manifestBytes) !== digest(pinned.sha256, "preparation.manifest.sha256")) throw new Error("Preparation manifest bytes changed.");
  const manifest = parseProtectedChangeManifest(JSON.parse(manifestBytes.toString("utf8")));
  const candidateRoot = preparationContained(root, `.worktrees/protected-${options.changeId}`, true);
  const branch = `codex/protected-${options.changeId}`;
  if (manifest.changeId !== options.changeId || manifest.repository.root !== candidateRoot) throw new Error("Preparation manifest does not name the fixed isolated candidate.");
  if (stableJson(manifest.controllerArtifacts) !== stableJson(expectedControllerArtifacts(options.changeId))) throw new Error("Preparation artifacts must remain inside the fixed change directory.");
  if (Date.parse(manifest.expiresAt) <= Date.now()) throw new Error("Preparation manifest expired.");
  if (canonicalCandidateDigest(manifest) !== manifest.candidateDigest) throw new Error("Preparation candidate digest differs.");
  const head = git(root, ["rev-parse", "HEAD"]);
  if (head.status !== 0 || head.stdout.trim() !== manifest.repository.baseCommit) throw new Error("Preparation base differs from the source HEAD.");
  const policyBytes = new Map<string, Buffer>();
  for (const path of ["fleet/config/protected-surface.manifest.json", "fleet/config/signer-policy.json"]) {
    const atBase = git(root, ["show", `${manifest.repository.baseCommit}:${path}`]);
    const current = preparationBytes(preparationContained(root, path)).bytes;
    if (atBase.status !== 0 || sha256(atBase.stdout) !== sha256(current)) throw new Error(`Preparation policy differs from the pinned base: ${path}`);
    policyBytes.set(path, current);
  }
  const policy = loadProtectedManifest(root);
  const pinnedPolicy = JSON.parse(policyBytes.get("fleet/config/protected-surface.manifest.json")!.toString("utf8"));
  if (stableJson(policy) !== stableJson(pinnedPolicy)) throw new Error("Preparation policy changed while reading.");
  const proposalRoot = `${normalizePath(policy.proposalRoot).replace(/\/+$/u, "")}/`;
  if (!manifest.proposal.path.startsWith(proposalRoot)) throw new Error("Preparation proposal is outside the configured proposal root.");
  if (manifest.requiredGateIds.length === 0 || manifest.guarantees.length === 0) throw new Error("Preparation requires gates and guarantees.");
  for (const id of manifest.requiredGateIds) {
    if (!policy.allowedGateIds.includes(id) || !(id in GATE_POLICIES)) throw new Error(`Preparation gate is not allowlisted: ${id}`);
  }
  const paths = manifest.payloadPaths.map((entry) => preparationPath(entry.path, "payload path"));
  if ([...paths, ...artifactPaths(manifest)].some((path) => isGovernancePath(path, policy))) throw new Error("Preparation cannot modify governance paths.");
  const allPaths = [...paths, ...artifactPaths(manifest).map((path) => preparationPath(path, "controller artifact"))].sort();
  for (let index = 0; index < allPaths.length; index += 1) {
    const path = allPaths[index]!;
    if (path.startsWith(".worktrees/") || path.startsWith("fleet/.local/") || path.split("/").at(-1)?.toLowerCase() === ".gitattributes" || allPaths[index + 1]?.startsWith(`${path}/`)) throw new Error("Preparation contains reserved or overlapping targets.");
  }
  for (const path of artifactPaths(manifest)) if (baseEntry(root, manifest.repository.baseCommit, path) !== null) throw new Error("Preparation controller artifacts already exist at the base.");
  if (!Array.isArray(input.sources)) throw new Error("Preparation sources must be an array.");
  const sources = new Map<string, { readonly bytes: Buffer; readonly mode: "100644" | "100755" }>();
  for (const value of input.sources) {
    const source = record(value, "preparation source");
    exactKeys(source, ["path", "source"], "preparation source");
    const path = preparationPath(source.path, "source target");
    if (sources.has(path)) throw new Error("Preparation has duplicate source targets.");
    const sourcePath = preparationContained(root, preparationPath(source.source, "source path"));
    sources.set(path, preparationBytes(sourcePath));
  }
  if (!samePaths([...sources.keys()], manifest.payloadPaths.filter((entry) => entry.operation !== "delete").map((entry) => entry.path))) throw new Error("Preparation source targets differ from the payload.");
  for (const entry of manifest.payloadPaths) {
    const source = sources.get(entry.path);
    if (source && (sha256(source.bytes) !== entry.sha256 || source.mode !== entry.mode)) throw new Error(`Preparation source bytes or mode changed: ${entry.path}`);
    const components = entry.path.split("/");
    for (let length = 1; length < components.length; length += 1) {
      const parent = baseEntry(root, manifest.repository.baseCommit, components.slice(0, length).join("/"));
      if (parent !== null && parent.type !== "tree") throw new Error(`Preparation target parent is not a directory at base: ${entry.path}`);
    }
    const before = baseEntry(root, manifest.repository.baseCommit, entry.path);
    if (before !== null && (before.type !== "blob" || !["100644", "100755"].includes(before.mode))) throw new Error(`Preparation target is not a regular file at base: ${entry.path}`);
    if ((entry.operation === "add") !== (before === null)) throw new Error(`Preparation operation differs from the base: ${entry.path}`);
  }
  const proposal = sources.get(manifest.proposal.path)?.bytes;
  const proposalAtBase = proposal ? null : git(root, ["show", `${manifest.repository.baseCommit}:${manifest.proposal.path}`]);
  if ((!proposal && proposalAtBase?.status !== 0) || sha256(proposal ?? proposalAtBase!.stdout) !== manifest.proposal.sha256 || manifest.payloadPaths.some((entry) => entry.path === manifest.proposal.path && entry.operation === "delete")) throw new Error("Preparation proposal digest differs.");
  const branchCheck = git(root, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`]);
  if (branchCheck.status !== 1) throw new Error("Preparation branch already exists or cannot be inspected.");
  try { lstatSync(candidateRoot); throw new Error("Preparation candidate already exists."); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  const attributes = git(root, ["ls-tree", "-r", "--name-only", manifest.repository.baseCommit]);
  const filters = git(root, ["config", "--get-regexp", "^filter\\..*\\.(clean|smudge|process)$"]);
  const autocrlf = git(root, ["config", "--get", "core.autocrlf"]);
  const externalAttributes = git(root, ["config", "--get", "core.attributesFile"]);
  if (attributes.status !== 0 || attributes.stdout.split(/\r?\n/).some((path) => path.toLowerCase() === ".gitattributes" || path.toLowerCase().endsWith("/.gitattributes")) || filters.status !== 1 || ![0, 1].includes(autocrlf.status ?? -1) || !["", "false"].includes(autocrlf.stdout.trim()) || externalAttributes.status !== 1) throw new Error("Preparation requires an unfiltered Git checkout without attribute transformations.");
  const result = { candidateRoot, branch, candidateDigest: manifest.candidateDigest, payloadPaths: paths };
  if (!options.execute) return { status: "ready", ...result };
  mkdirSync(preparationContained(root, ".worktrees", true), { recursive: true });
  const created = git(root, ["-c", "core.hooksPath=/dev/null", "worktree", "add", "-b", branch, candidateRoot, manifest.repository.baseCommit]);
  if (created.status !== 0) throw new Error(`Cannot create preparation worktree: ${(created.stderr || created.stdout).trim()}`);
  try {
    const ignored = git(candidateRoot, ["check-ignore", "--no-index", "--", ...paths, manifest.controllerArtifacts.manifest]);
    if (ignored.status !== 1) throw new Error("Preparation refuses ignored targets.");
    for (const entry of manifest.payloadPaths) {
      const target = preparationContained(candidateRoot, entry.path, entry.operation === "add");
      if (entry.operation === "add") {
        try { lstatSync(target); throw new Error(`Preparation addition already exists: ${entry.path}`); }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
      } else {
        if (!lstatSync(target).isFile()) throw new Error(`Preparation target is not regular: ${entry.path}`);
        const actual = git(candidateRoot, ["hash-object", "--no-filters", "--", entry.path]);
        const expected = git(root, ["rev-parse", `${manifest.repository.baseCommit}:${entry.path}`]);
        if (actual.status !== 0 || expected.status !== 0 || actual.stdout.trim() !== expected.stdout.trim()) throw new Error(`Preparation target changed after checkout: ${entry.path}`);
      }
      if (entry.operation === "delete") { rmSync(target); continue; }
      mkdirSync(dirname(target), { recursive: true });
      preparationContained(candidateRoot, entry.path, true);
      const temporary = `${target}.prepare-${randomUUID()}`;
      let temporaryCreated = false;
      try {
        writeFileSync(temporary, sources.get(entry.path)!.bytes, { flag: "wx", mode: entry.mode === "100755" ? 0o755 : 0o644 });
        temporaryCreated = true;
        chmodSync(temporary, entry.mode === "100755" ? 0o755 : 0o644);
        renameSync(temporary, target);
        temporaryCreated = false;
      } finally { if (temporaryCreated) rmSync(temporary, { force: true }); }
    }
    const targetManifest = preparationContained(candidateRoot, manifest.controllerArtifacts.manifest, true);
    mkdirSync(dirname(targetManifest), { recursive: true });
    writeFileSync(targetManifest, manifestBytes, { flag: "wx", mode: 0o644 });
    const frozen = freezeProtectedChange({ root: candidateRoot, changeId: options.changeId });
    return { status: "frozen", ...result, frozen };
  } catch (error) {
    throw new Error(`Preparation stopped; inspect the isolated draft at ${candidateRoot}. No approval or commit was created. ${error instanceof Error ? error.message : String(error)}`);
  }
}

function frozenRoot(root: string, changeId: string): string {
  return join(root, "fleet/.local/protected-changes", changeId);
}

function candidatePatch(root: string, manifest: ProtectedChangeManifest): string {
  const local = frozenRoot(root, manifest.changeId);
  mkdirSync(local, { recursive: true, mode: 0o700 });
  const indexPath = join(local, "freeze.index");
  rmSync(indexPath, { force: true });
  const env = { ...process.env, GIT_INDEX_FILE: indexPath };
  const read = git(root, ["read-tree", manifest.repository.baseCommit], env);
  if (read.status !== 0) throw new Error(`Cannot prepare frozen index: ${(read.stderr || read.stdout).trim()}`);
  const add = git(root, ["add", "--", ...manifest.payloadPaths.map((entry) => entry.path)], env);
  if (add.status !== 0) throw new Error(`Cannot freeze payload: ${(add.stderr || add.stdout).trim()}`);
  const tree = git(root, ["write-tree"], env);
  rmSync(indexPath, { force: true });
  if (tree.status !== 0) throw new Error(`Cannot write frozen tree: ${(tree.stderr || tree.stdout).trim()}`);
  const diff = git(root, ["diff", "--binary", "--full-index", manifest.repository.baseCommit, tree.stdout.trim(), "--", ...manifest.payloadPaths.map((entry) => entry.path)]);
  if (diff.status !== 0) throw new Error(`Cannot render frozen patch: ${(diff.stderr || diff.stdout).trim()}`);
  return diff.stdout;
}

export function freezeProtectedChange(options: { readonly root?: string; readonly changeId: string }): { readonly script: string; readonly patch: string; readonly patchDigest: string } {
  const root = realpathSync(resolve(options.root ?? REPO_ROOT));
  const check = verifyProtectedChange({ root, changeId: options.changeId, requireArtifacts: false });
  if (!check.ok) throw new Error(check.errors.join("\n"));
  const manifest = loadProtectedChangeManifest(join(root, "fleet/protected-changes", options.changeId, "manifest.json"));
  const local = frozenRoot(root, manifest.changeId);
  mkdirSync(local, { recursive: true, mode: 0o700 });
  const patchBytes = candidatePatch(root, manifest);
  const patchPath = join(local, "candidate.patch");
  writeFileSync(patchPath, patchBytes, { encoding: "utf8", mode: 0o600 });
  writeFileSync(join(local, "candidate.patch.sha256"), `${sha256(patchBytes)}\n`, { encoding: "utf8", mode: 0o600 });
  const scriptPath = join(local, "finalize.sh");
  const script = `#!/bin/sh\nset -eu\ncd ${JSON.stringify(root)}\nexec bun fleet/src/cli.ts protected-change finalize --change ${manifest.changeId}\n`;
  writeFileSync(scriptPath, script, { encoding: "utf8", mode: 0o700 });
  chmodSync(scriptPath, 0o700);
  return { script: scriptPath, patch: patchPath, patchDigest: sha256(patchBytes) };
}

function maybeApplyFrozenPatch(root: string, manifest: ProtectedChangeManifest): void {
  const errors: string[] = [];
  verifyPayload(root, manifest, errors);
  if (errors.length === 0) return;
  const patchPath = join(frozenRoot(root, manifest.changeId), "candidate.patch");
  const digestPath = join(frozenRoot(root, manifest.changeId), "candidate.patch.sha256");
  if (!existsSync(patchPath) || !existsSync(digestPath)) throw new Error(`Candidate is absent or changed and no frozen patch is available:\n${errors.join("\n")}`);
  const patch = readFileSync(patchPath);
  if (`${sha256(patch)}\n` !== readFileSync(digestPath, "utf8")) throw new Error("Frozen candidate patch digest is stale.");
  const check = spawnSync("git", ["-C", root, "apply", "--check", "--binary", patchPath], { encoding: "utf8" });
  if (check.status !== 0) throw new Error(`Frozen candidate patch does not apply: ${(check.stderr || check.stdout).trim()}`);
  const apply = spawnSync("git", ["-C", root, "apply", "--binary", patchPath], { encoding: "utf8" });
  if (apply.status !== 0) throw new Error(`Cannot apply frozen candidate patch: ${(apply.stderr || apply.stdout).trim()}`);
}

function replayed(root: string, policy: SignerPolicy, nonce: string): boolean {
  const ledgerPath = containedPath(root, policy.replayLedger, true);
  if (!existsSync(ledgerPath)) return false;
  const value = parseJson(ledgerPath);
  return Array.isArray(value) && value.some((entry) => record(entry, "replay ledger entry").nonce === nonce);
}

function recordReplay(root: string, policy: SignerPolicy, nonce: string, receiptId: string, commitId: string): void {
  const ledgerPath = containedPath(root, policy.replayLedger, true);
  mkdirSync(dirname(ledgerPath), { recursive: true, mode: 0o700 });
  const current = existsSync(ledgerPath) ? parseJson(ledgerPath) : [];
  if (!Array.isArray(current)) throw new Error("Replay ledger is invalid.");
  const next = [...current, { nonce, receiptId, commitId, recordedAt: new Date().toISOString() }];
  const temporary = `${ledgerPath}.tmp`;
  writeFileSync(temporary, stableJson(next), { encoding: "utf8", mode: 0o600 });
  renameSync(temporary, ledgerPath);
}

function rerunGates(root: string, manifest: ProtectedChangeManifest): void {
  const manifestDigest = protectedChangeManifestDigest(manifest);
  const evidence = loadEvidence(root, manifest.controllerArtifacts.evidence);
  const gates = new Map(evidence.gates.map((gate) => [gate.id, gate]));
  for (const id of manifest.requiredGateIds) {
    const policy = GATE_POLICIES[id];
    if (!policy || policy.kind === "unavailable") throw new Error(`Gate ${id} has no controller completion contract.`);
    if (policy.kind === "rerun") {
      const result = run(root, policy.argv);
      if (result.status !== 0) throw new Error(`Gate ${id} failed:\n${`${result.stdout ?? ""}\n${result.stderr ?? ""}`.trim().slice(-8000)}`);
      continue;
    }
    const gate = gates.get(id);
    if (evidence.schema !== "protected-change-evidence@2" || !gate || !("verification" in gate) || gate.verification !== "external-candidate-receipts") throw new Error(`Gate ${id} lacks its external validation contract.`);
    const errors: string[] = [];
    verifyExternalGate(root, manifest, manifestDigest, gate, evidence.observedAt, errors);
    if (errors.length > 0) throw new Error(`Gate ${id} external validation failed:\n${errors.join("\n")}`);
  }
}

export function finalizeProtectedChange(options: { readonly root?: string; readonly changeId: string }): { readonly commitId: string; readonly check: ProtectedChangeCheck } {
  const root = realpathSync(resolve(options.root ?? REPO_ROOT));
  const manifestPath = join(root, "fleet/protected-changes", options.changeId, "manifest.json");
  const manifest = loadProtectedChangeManifest(manifestPath);
  maybeApplyFrozenPatch(root, manifest);
  let check = verifyProtectedChange({ root, changeId: options.changeId, requireArtifacts: true });
  if (!check.ok) throw new Error(check.errors.join("\n"));
  const policy = loadSignerPolicy(root);
  const approval = loadApproval(root, manifest.controllerArtifacts.approval);
  if (replayed(root, policy, manifest.nonce)) throw new Error("Approval nonce has already been consumed.");
  const stagedBefore = git(root, ["diff", "--cached", "--name-only"]);
  if (stagedBefore.status !== 0 || stagedBefore.stdout.trim() !== "") throw new Error("Git index must be empty before protected finalization.");
  rerunGates(root, manifest);
  const staged = git(root, ["add", "--", ...check.finalPaths]);
  if (staged.status !== 0) throw new Error(`Cannot stage exact protected path set: ${(staged.stderr || staged.stdout).trim()}`);
  const stagedNames = git(root, ["diff", "--cached", "--name-only", "--diff-filter=ACDMRTUXB"]);
  const stagedPaths = stagedNames.stdout.split(/\r?\n/).filter(Boolean).sort();
  if (stagedNames.status !== 0 || !samePaths(stagedPaths, check.finalPaths)) throw new Error("Staged path set differs from the approved final path set.");
  check = verifyProtectedChange({ root, changeId: options.changeId, requireArtifacts: true });
  if (!check.ok) throw new Error(check.errors.join("\n"));
  const message = `${manifest.commitSubject}\n\nAI-Authored: true\nHuman-Approved: true\nProposal-Digest: ${manifest.proposal.sha256}\nCandidate-Digest: ${manifest.candidateDigest}\nAudit-Digest: ${check.auditDigest}\nApproval-Receipt: ${approval.receiptId}`;
  const committed = git(root, ["commit", "-S", "-m", message]);
  if (committed.status !== 0) throw new Error(`Signed protected commit failed: ${(committed.stderr || committed.stdout).trim()}`);
  const commitIdResult = git(root, ["rev-parse", "HEAD"]);
  const commitId = commitIdResult.stdout.trim();
  const commitPaths = git(root, ["diff-tree", "--no-commit-id", "--name-only", "-r", commitId]);
  if (commitPaths.status !== 0 || !samePaths(commitPaths.stdout.split(/\r?\n/).filter(Boolean), check.finalPaths)) throw new Error("Final commit path set differs from the approved path set.");
  const allowedSignersFile = containedPath(root, policy.allowedSignersFile, false);
  const verified = git(root, ["-c", `gpg.ssh.allowedSignersFile=${allowedSignersFile}`, "verify-commit", "--raw", commitId]);
  if (verified.status !== 0) throw new Error("Final commit does not carry a valid allowlisted signature.");
  recordReplay(root, policy, manifest.nonce, approval.receiptId, commitId);
  return { commitId, check };
}

export function evidenceEnvironment(isolation: string): EvidenceReceipt["environment"] {
  return { platform: platform(), architecture: arch(), runtime: `bun/${Bun.version}`, isolation };
}
