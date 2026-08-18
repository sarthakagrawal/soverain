import { afterEach, describe, expect, test } from "bun:test";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { AuditLog, FileWitness, type AuditAction, type AuditIntentInput, type AuditRecord, type AuditResultInput } from "@soverain/renown-audit";
import { sha256 } from "@soverain/renown-git-transaction";
import { loadRegistryEnvironment } from "@soverain/renown-index";
import { ApprovalAuthority, createInsertionProposal, issueWrittenManifest } from "@soverain/renown-provenance";

import { ApplyService, rootCommitment, type ApplyAuditSink } from "../src/index.js";

const roots: string[] = [];
const digest = (character: string): string => character.repeat(64);

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function git(root: string, ...args: string[]): string {
  const result = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(String(result.stderr));
  return String(result.stdout).trim();
}

class AuditSink implements ApplyAuditSink {
  readonly witnessed = new Map<string, AuditAction>();
  constructor(readonly log: AuditLog) {}
  assertWitnessedIntent(recordHash: string, action: "proposal"): void {
    if (this.witnessed.get(recordHash) !== action) throw new Error("intent is not witnessed");
  }
  appendIntent(input: AuditIntentInput): AuditRecord { return this.log.appendIntent(input); }
  appendResult(input: AuditResultInput): AuditRecord { return this.log.appendResult(input); }
}

function setup() {
  const root = mkdtempSync(join(tmpdir(), "renown-applyd-"));
  roots.push(root);
  git(root, "init", "-q");
  git(root, "config", "user.name", "Human");
  git(root, "config", "user.email", "human@example.test");
  mkdirSync(join(root, ".renown"), { recursive: true });
  const before = Buffer.from("{<Human 🙂 text.>}\r\n");
  const lock = Buffer.from('{"schemaVersion":"renown/identity-lock@1"}\n');
  writeFileSync(join(root, "renown-registry.json"), '{"schemaVersion":"renown/registry@2","dimensions":{},"tags":{}}\n');
  writeFileSync(join(root, ".renown", "lock.json"), lock);
  writeFileSync(join(root, "notes.rn"), before);
  git(root, "add", ".");
  git(root, "commit", "-qm", "baseline");
  const head = git(root, "rev-parse", "HEAD");
  const environment = loadRegistryEnvironment(root, {});
  if (!environment.ok) throw new Error("registry fixture failed");
  const writtenKeys = generateKeyPairSync("ed25519");
  const written = issueWrittenManifest(writtenKeys.privateKey, {
    schemaVersion: "renown/written-manifest@1",
    manifestId: "written-1",
    sessionId: "session-1",
    repositoryRootDigest: rootCommitment("repository", root),
    corpusRootDigest: rootCommitment("corpus", root),
    path: "notes.rn",
    baseSha256: sha256(before),
    bytePosition: before.length,
    insertionPolicy: "top-level",
    registryDigest: environment.environment.digest,
    identityLockDigest: sha256(lock),
    scopeRevision: "scope-1",
    policyRevision: "policy-1",
    checkpointDigest: digest("c"),
    operations: ["propose", "apply"],
    notBefore: "2026-08-18T11:00:00.000Z",
    expiresAt: "2026-08-18T13:00:00.000Z",
  });
  const witnessKeys = generateKeyPairSync("ed25519");
  const witness = new FileWitness({
    path: join(root, ".git", "renown", "witness.jsonl"), witnessId: "mac-witness",
    privateKey: witnessKeys.privateKey, publicKey: witnessKeys.publicKey,
    clock: () => "2026-08-18T12:00:00.000Z",
  });
  const audit = new AuditSink(new AuditLog({
    path: join(root, ".git", "renown", "audit.jsonl"), logId: "session-1", key: randomBytes(32), witness,
  }));
  const proposalIntent = audit.log.appendIntent({
    action: "proposal", timestamp: "2026-08-18T12:00:00.000Z", sessionId: "session-1",
    policyDigest: sha256("policy-1"), scopeRevision: "scope-1", inputCommitment: digest("1"),
    writReceiptDigest: digest("2"), checkpointDigest: digest("c"), resourceDigest: digest("3"),
  });
  audit.log.appendResult({ intentHash: proposalIntent.recordHash, timestamp: "2026-08-18T12:00:00.000Z", outcome: "success", detailsDigest: digest("4") });
  audit.witnessed.set(proposalIntent.recordHash, "proposal");
  const generated = createInsertionProposal({
    targetPath: "notes.rn", before, modelOutput: Buffer.from("{<Generated sequence.>}\n"),
    bytePosition: before.length, insertionPolicy: "top-level", registryNames: new Set(), writtenManifest: written,
    bindings: {
      repositoryDigest: rootCommitment("repository", root), corpusDigest: rootCommitment("corpus", root),
      baseCommit: head, registryDigest: environment.environment.digest, identityLockDigest: sha256(lock),
      writtenManifestDigest: written.digest, scopeRevision: "scope-1", policyRevision: "policy-1",
      checkpointDigest: digest("c"), writReceiptDigest: digest("2"), auditIntentHash: proposalIntent.recordHash,
      sessionId: "session-1", model: "local-writer",
      endpoint: "unix:/run/renown/lm-studio.sock->http://127.0.0.1:1234/v1",
    },
    createdAt: "2026-08-18T12:00:00.000Z",
  });
  if (!generated.ok) throw new Error(generated.message);
  const service = new ApplyService(
    new ApprovalAuthority(join(root, ".git", "renown", "approval.jsonl"), randomBytes(32), () => new Date("2026-08-18T12:00:00.000Z")),
    writtenKeys.publicKey,
    audit,
    () => new Date("2026-08-18T12:00:00.000Z"),
  );
  return { root, before, lock, head, written, audit, service, ...generated };
}

function editor(fixture: ReturnType<typeof setup>) {
  return {
    schemaVersion: "renown/editor-clean@1" as const,
    targetPath: "notes.rn",
    baseSha256: sha256(fixture.before),
    repositoryHead: fixture.head,
    saveQueueBarrierDigest: digest("b"),
    documentVersion: 7,
    clean: true as const,
    observedAt: "2026-08-18T12:00:00.000Z",
  };
}

describe("minimal insertion publication authority", () => {
  test("publishes only the bound insertion plus provenance with write-ahead audit", () => {
    const fixture = setup();
    const registered = fixture.service.register({
      repositoryRoot: fixture.root, corpusRoot: fixture.root, proposal: fixture.proposal,
      provenance: fixture.provenance, writtenManifest: fixture.written,
    });
    const outcome = fixture.service.apply({
      proposalDigest: fixture.proposal.proposalDigest,
      approvalToken: registered.approvalToken,
      editor: editor(fixture),
    });
    expect(outcome.ok).toBe(true);
    const after = readFileSync(join(fixture.root, "notes.rn"));
    expect(after.subarray(0, fixture.before.length)).toEqual(fixture.before);
    expect(after.toString("utf8")).toContain("^machine-provenance1");
    expect(readFileSync(join(fixture.root, ".renown", "lock.json"))).toEqual(fixture.lock);
    expect(JSON.parse(readFileSync(join(fixture.root, ".renown", "provenance", "1.json"), "utf8"))).toMatchObject({
      schemaVersion: "renown/machine-provenance@1", records: [{ digest: fixture.provenance.digest }],
    });
    expect(git(fixture.root, "show", "--pretty=format:", "--name-only", "HEAD").split("\n").sort()).toEqual([
      ".renown/provenance/1.json", "notes.rn",
    ]);
    expect(fixture.audit.log.status.pendingIntentHashes).toEqual([]);
    expect(fixture.audit.log.status.records).toBe(4);
    expect(fixture.service.apply({ proposalDigest: fixture.proposal.proposalDigest, approvalToken: registered.approvalToken, editor: editor(fixture) })).toMatchObject({ ok: false, code: "APPLY_UNKNOWN" });
  });

  test("dirty/stale editor attestations and persisted save work block before token consumption", () => {
    const fixture = setup();
    const registered = fixture.service.register({ repositoryRoot: fixture.root, corpusRoot: fixture.root, proposal: fixture.proposal, provenance: fixture.provenance, writtenManifest: fixture.written });
    expect(fixture.service.apply({
      proposalDigest: fixture.proposal.proposalDigest, approvalToken: registered.approvalToken,
      editor: { ...editor(fixture), baseSha256: digest("0") },
    })).toMatchObject({ ok: false, code: "APPLY_EDITOR" });
    mkdirSync(join(fixture.root, ".git", "renown", "save-queue", "blocked"), { recursive: true });
    writeFileSync(join(fixture.root, ".git", "renown", "save-queue", "blocked", "0001.json"), `${JSON.stringify({
      schema: "renown-save-queue/1", repositoryRoot: fixture.root, path: "notes.rn", attachments: [],
    })}\n`);
    expect(fixture.service.apply({
      proposalDigest: fixture.proposal.proposalDigest, approvalToken: registered.approvalToken, editor: editor(fixture),
    })).toMatchObject({ ok: false, code: "APPLY_QUEUE" });
    expect(readFileSync(join(fixture.root, "notes.rn"))).toEqual(fixture.before);
  });

  test("tampered proposals and reserved-name registry collisions fail at registration", () => {
    const fixture = setup();
    expect(() => fixture.service.register({
      repositoryRoot: fixture.root, corpusRoot: fixture.root,
      proposal: { ...fixture.proposal, finalSha256: digest("0") }, provenance: fixture.provenance, writtenManifest: fixture.written,
    })).toThrow(/RP_BINDING/u);

    const collision = setup();
    writeFileSync(join(collision.root, "renown-registry.json"), '{"schemaVersion":"renown/registry@2","dimensions":{},"tags":{"machine-zone":{"kind":"topic"}}}\n');
    expect(() => collision.service.register({
      repositoryRoot: collision.root, corpusRoot: collision.root, proposal: collision.proposal,
      provenance: collision.provenance, writtenManifest: collision.written,
    })).toThrow(/APPLY_REGISTRY/u);
  });
});
