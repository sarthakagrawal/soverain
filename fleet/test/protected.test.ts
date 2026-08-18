import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import type {
  ProtectedApprovalV1,
  ProtectedSurfaceManifest,
} from "../src/model.ts";
import {
  collectProtectedCandidateEvidence,
  protectedApprovalDigest,
  validateProtectedApproval,
} from "../src/protected-approval.ts";
import {
  checkProtectedActivation,
  commitProtectedCandidate,
  isProtectedPath,
  isUserFacingPath,
} from "../src/protected.ts";
import { initializeProtectedApprovalLedger } from "../src/protected-approval-ledger.ts";
import { sha256, stableJson } from "../src/util.ts";

const roots: string[] = [];
const repositoryIdentity = "soverain2-test-authority";
const overviewDigest = sha256("plain-English overview\n");
const evidenceDigest = sha256("verification passed\n");
const now = new Date("2026-08-18T16:00:00Z");

setDefaultTimeout(30_000);

function run(root: string, command: string, args: string[]) {
  const result = spawnSync(command, args, { cwd: root, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed: ${result.stderr || result.stdout}`);
  return result.stdout.trim();
}

function repository() {
  const root = mkdtempSync(join(tmpdir(), "soverain-fleet-protected-"));
  roots.push(root);
  mkdirSync(join(root, "fleet", "config"), { recursive: true });
  const manifest: ProtectedSurfaceManifest = {
    schemaVersion: 1,
    humanRatified: false,
    authorityRoot: root,
    allowedSignersFile: join(root, "allowed_signers"),
    approvalLedgerPath: "fleet-approval-state/ledger.json",
    requiredKeyType: "sk-ssh-ed25519@openssh.com",
    protectedGlobs: ["README.md", "packages/*/src/types.ts", "fleet/config/protected-surface.manifest.json"],
    userFacingGlobs: ["README.md", "products/**"],
    proposalRoot: "fleet/type-change-proposals",
    explanation: "test",
  };
  writeFileSync(join(root, "fleet/config/protected-surface.manifest.json"), stableJson(manifest), "utf8");
  writeFileSync(join(root, "README.md"), "canonical\n", "utf8");
  run(root, "git", ["init"]);
  run(root, "git", ["config", "user.name", "Fleet Test"]);
  run(root, "git", ["config", "user.email", "fleet@example.invalid"]);
  run(root, "git", ["add", "."]);
  run(root, "git", ["commit", "-m", "initial"]);
  const initialized = initializeProtectedApprovalLedger(join(root, ".git", manifest.approvalLedgerPath));
  if (!initialized.ok) throw new Error(`Unable to initialize test approval ledger: ${initialized.error}`);
  return { root, base: run(root, "git", ["rev-parse", "HEAD"]), manifest };
}

function stage(root: string, path: string, content: string): string {
  const fullPath = join(root, path);
  mkdirSync(join(fullPath, ".."), { recursive: true });
  writeFileSync(fullPath, content, "utf8");
  run(root, "git", ["add", "--", path]);
  return run(root, "git", ["write-tree"]);
}

function evidence(root: string, base: string, candidate: string, userFacingPaths = ["README.md"]) {
  return collectProtectedCandidateEvidence({
    root,
    base,
    candidate,
    protectedPaths: ["README.md"],
    userFacingPaths,
  });
}

function approval(
  candidateEvidence: ReturnType<typeof evidence>,
  overrides: Partial<ProtectedApprovalV1> = {},
): ProtectedApprovalV1 {
  const value: ProtectedApprovalV1 = {
    schemaVersion: "protected-approval-v1",
    repositoryIdentity,
    ...candidateEvidence,
    overviewDigest,
    evidenceDigest,
    approvedAt: "2026-08-18T15:00:00Z",
    expiresAt: "2026-08-19T15:00:00Z",
    taskReference: "task:test-consent",
    affirmativeResponse: `I approve candidate tree ${candidateEvidence.candidateTree} for merge only.`,
    consent: true,
    authorization: "merge-only",
    nonce: "test-nonce-00000001",
    ...overrides,
  };
  return value;
}

function check(
  root: string,
  base: string,
  candidate: string,
  candidateApproval: unknown,
  extra: { readonly now?: Date; readonly taskReference?: string | null } = {},
) {
  if (run(root, "git", ["write-tree"]) !== candidate) throw new Error("Test candidate does not match the staged tree.");
  return commitProtectedCandidate({
    root,
    base,
    approval: candidateApproval,
    repositoryIdentity,
    overviewDigest,
    evidenceDigest,
    taskReference: "task:test-consent",
    now,
    commitSubject: "test protected consent commit",
    ...extra,
  });
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("protected surface consent", () => {
  test("matches declarations and intrinsically protected gate files", () => {
    const { manifest } = repository();
    expect(isProtectedPath("README.md", manifest)).toBe(true);
    expect(isProtectedPath("packages/renown-core/src/types.ts", manifest)).toBe(true);
    expect(isProtectedPath("fleet/src/protected-approval.ts", { ...manifest, protectedGlobs: [] })).toBe(true);
    expect(isProtectedPath("fleet/reports/adoption.md", manifest)).toBe(false);
    expect(isUserFacingPath("README.md", manifest)).toBe(true);
    expect(isUserFacingPath("products/shore/src/server.ts", manifest)).toBe(true);
    expect(isUserFacingPath("fleet/src/util.ts", manifest)).toBe(false);
  });

  test("rejects a protected candidate without consent", () => {
    const { root, base } = repository();
    const candidate = stage(root, "README.md", "candidate\n");
    const result = check(root, base, candidate, undefined);
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("protected-approval-v1");
  });

  test("fails closed when the separately bootstrapped replay ledger is missing", () => {
    const { root, base, manifest } = repository();
    rmSync(join(root, ".git", manifest.approvalLedgerPath));
    const candidate = stage(root, "README.md", "candidate\n");
    const record = approval(evidence(root, base, candidate));
    const result = check(root, base, candidate, record);
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("ledger is missing");
    expect(run(root, "git", ["rev-parse", "HEAD"])).toBe(base);
  });

  test("accepts an exact, current, merge-only task approval", () => {
    const { root, base } = repository();
    const candidate = stage(root, "README.md", "candidate\n");
    const candidateEvidence = evidence(root, base, candidate);
    const record = approval(candidateEvidence);
    const result = check(root, base, candidate, record);
    expect(result.ok).toBe(true);
    expect(result.approvalConsumed).toBe(true);
    expect(result.commit).not.toBeNull();
    expect(run(root, "git", ["rev-parse", "HEAD^{tree}"])).toBe(candidate);
    expect(run(root, "git", ["show", "-s", "--format=%B", "HEAD"])).toContain(`Protected-Approval: ${protectedApprovalDigest(record)}`);
    expect(result.approvalDigest).toBe(protectedApprovalDigest(record));
    expect(validateProtectedApproval(record).ok).toBe(true);
  });

  test("approval digest is independent of JSON object key insertion order", () => {
    const { root, base } = repository();
    const candidate = stage(root, "README.md", "candidate\n");
    const record = approval(evidence(root, base, candidate));
    const reordered = Object.fromEntries(Object.entries(record).reverse()) as unknown as ProtectedApprovalV1;
    expect(protectedApprovalDigest(reordered)).toBe(protectedApprovalDigest(record));
  });

  test("rejects changed bytes after approval", () => {
    const { root, base } = repository();
    const first = stage(root, "README.md", "first candidate\n");
    const record = approval(evidence(root, base, first));
    const second = stage(root, "README.md", "changed after approval\n");
    const result = check(root, base, second, record);
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/candidate tree|blob identities|patch digest/);
  });

  test("rejects stale-base approval", () => {
    const { root, base } = repository();
    const candidate = stage(root, "README.md", "candidate\n");
    const record = approval(evidence(root, base, candidate), { baseCommit: "f".repeat(40) });
    const result = check(root, base, candidate, record);
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("stale or different base");
  });

  test("rejects omission from the user-facing diff", () => {
    const { root, base } = repository();
    const candidate = stage(root, "README.md", "candidate\n");
    const record = approval(evidence(root, base, candidate, []));
    const result = check(root, base, candidate, record);
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("user-facing path scope");
  });

  test("rejects changed-path expansion after approval", () => {
    const { root, base } = repository();
    const first = stage(root, "README.md", "candidate\n");
    const record = approval(evidence(root, base, first));
    const expanded = stage(root, "notes.md", "unreviewed addition\n");
    const result = check(root, base, expanded, record);
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/changed-path scope|candidate tree|blob identities|patch digest/);
  });

  test("rejects a symlink as an approved candidate blob", () => {
    const { root, base } = repository();
    rmSync(join(root, "README.md"));
    symlinkSync("outside.md", join(root, "README.md"));
    run(root, "git", ["add", "--", "README.md"]);
    const candidate = run(root, "git", ["write-tree"]);
    expect(() => evidence(root, base, candidate)).toThrow("regular Git blob");
  });

  test("rejects a consumed approval digest", () => {
    const { root, base } = repository();
    const candidate = stage(root, "README.md", "candidate\n");
    const record = approval(evidence(root, base, candidate));
    const first = check(root, base, candidate, record);
    expect(first.ok).toBe(true);
    run(root, "git", ["update-ref", "HEAD", base, first.commit ?? "missing"]);
    const result = check(root, base, candidate, record);
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("already been consumed");
  });

  test("rejects patch and evidence digest mismatches", () => {
    const { root, base } = repository();
    const candidate = stage(root, "README.md", "candidate\n");
    const candidateEvidence = evidence(root, base, candidate);
    const wrongPatch = approval(candidateEvidence, { patchDigest: "0".repeat(64) });
    expect(check(root, base, candidate, wrongPatch).errors.join(" ")).toContain("patch digest");
    const wrongEvidence = approval(candidateEvidence, { evidenceDigest: "1".repeat(64) });
    expect(check(root, base, candidate, wrongEvidence).errors.join(" ")).toContain("verification-evidence digest");
  });

  test("rejects partial or ambiguous consent", () => {
    const { root, base } = repository();
    const candidate = stage(root, "README.md", "candidate\n");
    const candidateEvidence = evidence(root, base, candidate);
    const partial = approval(candidateEvidence, { changedPaths: [], blobs: [] });
    expect(check(root, base, candidate, partial).errors.join(" ")).toMatch(/classified but is not a changed path|changed-path scope/);
    const ambiguous = approval(candidateEvidence, { affirmativeResponse: "Looks reasonable." });
    const errors = validateProtectedApproval(ambiguous).errors.join(" ");
    expect(errors).toContain("express approval or consent");
    expect(errors).toContain("candidate tree digest");
  });

  test("rejects expired consent", () => {
    const { root, base } = repository();
    const candidate = stage(root, "README.md", "candidate\n");
    const record = approval(evidence(root, base, candidate), {
      approvedAt: "2026-08-16T15:00:00Z",
      expiresAt: "2026-08-17T15:00:00Z",
    });
    expect(check(root, base, candidate, record).errors.join(" ")).toContain("expired");
  });

  test("rejects consent at the exact expiry instant and invalid verifier time", () => {
    const { root, base } = repository();
    const candidate = stage(root, "README.md", "candidate\n");
    const record = approval(evidence(root, base, candidate));
    expect(check(root, base, candidate, record, { now: new Date(record.expiresAt) }).errors.join(" ")).toContain("expired");
    expect(check(root, base, candidate, record, { now: new Date("invalid") }).errors.join(" ")).toContain("verification time is invalid");
  });

  test("rejects consent for another repository", () => {
    const { root, base } = repository();
    const candidate = stage(root, "README.md", "candidate\n");
    const record = approval(evidence(root, base, candidate), { repositoryIdentity: "other-repository" });
    expect(check(root, base, candidate, record).errors.join(" ")).toContain("different repository");
  });

  test("never treats merge consent as activation authorization", () => {
    const { root, base } = repository();
    const candidate = stage(root, "README.md", "candidate\n");
    const committed = check(root, base, candidate, approval(evidence(root, base, candidate)));
    expect(committed.ok).toBe(true);
    const result = checkProtectedActivation({ root, base, candidate: committed.commit ?? "missing" });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("not been ratified for activation");
    expect(result.errors.join(" ")).toContain("Hardware-backed activation authorization");
  });
});
