import { afterEach, describe, expect, test } from "bun:test";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { AuditLog, FileWitness, type AuditAction, type AuditIntentInput, type AuditRecord, type AuditResultInput } from "@soverain/renown-audit";
import { CheckpointStore } from "@soverain/renown-checkpoint";
import { sha256 } from "@soverain/renown-git-transaction";

import {
  CertifiedCoordinator,
  type AgentAuditAuthority,
  type ApplyAuthority,
  type NativeRuntime,
} from "../src/certified.js";
import type { GenerateRequest, GenerateResult } from "../src/lm-studio.js";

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

class Audited implements AgentAuditAuthority {
  readonly actions = new Map<string, AuditAction>();
  readonly receipts = new Map<string, unknown>();
  constructor(readonly log: AuditLog) {}
  appendIntent(input: AuditIntentInput): AuditRecord {
    const record = this.log.appendIntent(input); this.actions.set(record.recordHash, input.action); return record;
  }
  appendResult(input: AuditResultInput): AuditRecord { return this.log.appendResult(input); }
  assertWitnessedIntent(recordHash: string, action: "proposal"): void {
    this.log.assertWitnessedIntent(recordHash, action);
  }
  storeReceipt(receipt: Parameters<AgentAuditAuthority["storeReceipt"]>[0]): void { this.receipts.set(receipt.digest, receipt); }
  receiptInventory(): unknown { return { schemaVersion: "renown/access-receipt-inventory@1", receipts: [...this.receipts.values()] }; }
}

function fixture(options: { native?: boolean; generated?: string; calls?: number; model?: "local-math" | "local-writer" | "mixed"; bounded?: boolean } = {}) {
  const root = mkdtempSync(join(tmpdir(), "renown-certified-"));
  roots.push(root);
  const identityRoot = join(root, "agent-identity");
  const checkpointRoot = join(root, "checkpoints");
  const repository = join(root, "repository");
  mkdirSync(join(repository, ".renown"), { recursive: true });
  mkdirSync(identityRoot, { recursive: true, mode: 0o700 });
  writeFileSync(join(identityRoot, "state.md"), "initial identity\n", { mode: 0o600 });
  git(repository, "init", "-q");
  git(repository, "config", "user.name", "Human");
  git(repository, "config", "user.email", "human@example.test");
  writeFileSync(join(repository, "renown-registry.json"), '{"schemaVersion":"renown/registry@2","dimensions":{},"tags":{}}\n');
  writeFileSync(join(repository, ".renown", "lock.json"), '{"schemaVersion":"renown/identity-lock@1"}\n');
  writeFileSync(join(repository, "notes.rn"), "{<Selected human words.>}\n");
  writeFileSync(join(repository, "secret.rn"), "{<NEVER DISCLOSE THIS SECRET.>}\n");
  git(repository, "add", "."); git(repository, "commit", "-qm", "baseline");

  const witnessKeys = generateKeyPairSync("ed25519");
  const audit = new Audited(new AuditLog({
    path: join(root, "audit", "events.jsonl"), logId: "certified-test", key: randomBytes(32),
    witness: new FileWitness({
      path: join(root, "witness", "acks.jsonl"), witnessId: "mac-witness",
      privateKey: witnessKeys.privateKey, publicKey: witnessKeys.publicKey,
      clock: () => "2026-08-18T12:00:00.000Z",
    }),
  }));
  const relays: string[] = [];
  const native: NativeRuntime = {
    status: async () => ({
      prerequisites: { nativeHarkness: options.native ?? true, sessionRevocation: options.native ?? true },
      evidence: { native: options.native === false ? "missing" : digest("a") },
    }),
    relay: async (_sessionId, bytes) => { relays.push(bytes.toString("utf8")); return Buffer.from(bytes); },
    revoke: async (sessionId, auditIntentHash) => ({
      schemaVersion: "renown/native-revocation@1", sessionId, enforcement: "native", cgroupEmpty: true, auditIntentHash,
    }),
  };
  const modelRequests: GenerateRequest[] = [];
  const lm = {
    generate: async (request: GenerateRequest): Promise<GenerateResult> => {
      modelRequests.push(request);
      return { task: request.task, text: options.generated ?? "{<Generated allowed words.>}\n", model: options.model ?? "local-writer", calls: options.calls ?? 1 };
    },
  };
  const registered: unknown[] = [];
  const applied: unknown[] = [];
  const apply: ApplyAuthority = {
    register: async (request) => { registered.push(request); return { proposalDigest: request.proposal.proposalDigest, approvalToken: "single-use-approval" }; },
    apply: async (request) => { applied.push(request); return { ok: true, commit: digest("f") }; },
  };
  const written = generateKeyPairSync("ed25519");
  const coordinator = new CertifiedCoordinator({
    lm, audit, checkpointStore: new CheckpointStore({ root: checkpointRoot, key: randomBytes(32) }),
    native, apply, writtenPrivateKey: written.privateKey, commitmentKey: randomBytes(32),
    clock: () => new Date("2026-08-18T12:00:00.000Z"),
    ...(options.bounded === true ? { deploymentBounds: { repositoryRoot: repository, corpusRoot: repository, identityRoot, identityPaths: ["state.md"] } } : {}),
    prerequisiteEvidence: async () => ({
      prerequisites: { writRenown: true, writtenEnforcement: true, auditV2: true, identityCheckpoints: true, witnessedAudit: true },
      evidence: { services: digest("b") },
    }),
  });
  return { root, repository, identityRoot, audit, relays, modelRequests, registered, applied, coordinator };
}

async function open(f: ReturnType<typeof fixture>) {
  return await f.coordinator.openSession({
    repositoryRoot: f.repository, corpusRoot: f.repository,
    scopeRevision: "scope-1", policyRevision: "policy-1", paths: ["notes.rn"], query: null,
    identityRoot: f.identityRoot, identityPaths: ["state.md"], insertionPolicy: "top-level",
  }) as { sessionId: string; head: string };
}

function editorSnapshot() {
  return { schemaVersion: "renown/editor-snapshot@1" as const, complete: true as const, documents: [] };
}

function cleanEditor(repository: string, session: { head: string }) {
  const before = readFileSync(join(repository, "notes.rn"));
  return {
    schemaVersion: "renown/editor-clean@1" as const, targetPath: "notes.rn", baseSha256: sha256(before),
    repositoryHead: session.head, saveQueueBarrierDigest: digest("d"), documentVersion: 1,
    clean: true as const, observedAt: "2026-08-18T12:00:00.000Z",
  };
}

describe("certified disclosure and proposal orchestration", () => {
  test("releases only Writ-selected bytes after checkpoint, consent, Harkness, and audit", async () => {
    const f = fixture();
    expect(await f.coordinator.status()).toMatchObject({ certified: true, quarantined: false });
    const session = await open(f);
    const disclosure = await f.coordinator.prepareDisclosure(session.sessionId, editorSnapshot());
    expect(disclosure.fragments.map((fragment) => fragment.path)).toEqual(["notes.rn"]);
    expect(f.relays).toEqual([]);
    expect(f.audit.receipts.has(disclosure.receiptDigest)).toBe(true);
    const response = await f.coordinator.createProposal({
      sessionId: session.sessionId, challenge: disclosure.challenge, oneWayConsent: true,
      targetPath: "notes.rn", bytePosition: readFileSync(join(f.repository, "notes.rn")).length,
      editor: cleanEditor(f.repository, session), task: "writer", prompt: "Add a sequence.",
      corpusVocabularyOnly: false, vocabularyRetries: 2,
    }) as { proposal: { proposalDigest: string; insertionBase64: string }; approvalToken: string };
    expect(f.relays).toHaveLength(1);
    expect(f.relays[0]).toContain("Selected human words");
    expect(f.relays[0]).not.toContain("NEVER DISCLOSE THIS SECRET");
    expect(f.modelRequests[0]?.selection).toBe(f.relays[0]);
    expect(Buffer.from(response.proposal.insertionBase64, "base64").toString("utf8")).toContain("^machine-provenance1");
    expect(f.registered).toHaveLength(1);
    expect(f.audit.log.status.pendingIntentHashes).toEqual([]);

    const applied = await f.coordinator.applyProposal({
      proposalDigest: response.proposal.proposalDigest, approvalToken: response.approvalToken,
      editor: cleanEditor(f.repository, session),
    });
    expect(applied).toMatchObject({ ok: true });
    expect(f.applied).toHaveLength(1);

    writeFileSync(join(f.identityRoot, "state.md"), "identity after disclosure\n", { mode: 0o600 });
    const revoked = await f.coordinator.narrowAndRevoke(session.sessionId, []);
    expect(revoked.revocation).toMatchObject({ enforcement: "native", cgroupEmpty: true });
    expect(readFileSync(join(f.identityRoot, "state.md"), "utf8")).toBe("initial identity\n");
    expect(() => f.audit.log.assertWitnessedIntent(digest("0"), "proposal")).toThrow();
  });

  test("missing native evidence, dirty scope, and absent consent never call the model", async () => {
    const unavailable = fixture({ native: false });
    expect(await unavailable.coordinator.status()).toMatchObject({ certified: false });
    await expect(open(unavailable)).rejects.toMatchObject({ code: "AI_CERTIFIED_UNAVAILABLE" });

    const dirty = fixture();
    const session = await open(dirty);
    writeFileSync(join(dirty.repository, "notes.rn"), "{<Unsaved disk edit.>}\n");
    await expect(dirty.coordinator.prepareDisclosure(session.sessionId, editorSnapshot())).rejects.toMatchObject({ code: "AI_DIRTY" });
    expect(dirty.relays).toEqual([]);
    expect(dirty.modelRequests).toEqual([]);

    const noConsent = fixture();
    const openSession = await open(noConsent);
    const disclosure = await noConsent.coordinator.prepareDisclosure(openSession.sessionId, editorSnapshot());
    await expect(noConsent.coordinator.createProposal({
      sessionId: openSession.sessionId, challenge: "0".repeat(64), oneWayConsent: true,
      targetPath: "notes.rn", bytePosition: readFileSync(join(noConsent.repository, "notes.rn")).length,
      editor: cleanEditor(noConsent.repository, openSession), task: "writer", prompt: "x",
      corpusVocabularyOnly: false, vocabularyRetries: 0,
    })).rejects.toMatchObject({ code: "AI_CONSENT" });
    expect(noConsent.relays).toEqual([]);
    expect(noConsent.modelRequests).toEqual([]);
  });

  test("model-emitted reserved provenance is rejected after recording the one-way disclosure", async () => {
    const f = fixture({ generated: "{<Forgery. ^machine-provenance1>}\n" });
    const session = await open(f);
    const disclosure = await f.coordinator.prepareDisclosure(session.sessionId, editorSnapshot());
    await expect(f.coordinator.createProposal({
      sessionId: session.sessionId, challenge: disclosure.challenge, oneWayConsent: true,
      targetPath: "notes.rn", bytePosition: readFileSync(join(f.repository, "notes.rn")).length,
      editor: cleanEditor(f.repository, session), task: "writer", prompt: "x",
      corpusVocabularyOnly: false, vocabularyRetries: 0,
    })).rejects.toMatchObject({ code: "AI_PROPOSAL" });
    expect(f.relays).toHaveLength(1);
    expect(f.registered).toEqual([]);
    expect(f.audit.log.status.pendingIntentHashes).toEqual([]);
  });

  test("mixed proposal retries can never exceed the absolute three-call budget", async () => {
    const f = fixture({ generated: "not a Renown sequence", calls: 2, model: "mixed" });
    const session = await open(f);
    const disclosure = await f.coordinator.prepareDisclosure(session.sessionId, editorSnapshot());
    await expect(f.coordinator.createProposal({
      sessionId: session.sessionId, challenge: disclosure.challenge, oneWayConsent: true,
      targetPath: "notes.rn", bytePosition: readFileSync(join(f.repository, "notes.rn")).length,
      editor: cleanEditor(f.repository, session), task: "mixed", prompt: "x",
      corpusVocabularyOnly: false, vocabularyRetries: 2,
    })).rejects.toMatchObject({ code: "AI_PROPOSAL" });
    expect(f.modelRequests).toHaveLength(1);
    expect(f.audit.log.status.pendingIntentHashes).toEqual([]);
  });

  test("production deployment bounds supply identity state and reject client overrides", async () => {
    const f = fixture({ bounded: true });
    const base = {
      repositoryRoot: f.repository, corpusRoot: f.repository, scopeRevision: "scope-1", policyRevision: "policy-1",
      paths: ["notes.rn"], query: null, insertionPolicy: "top-level" as const,
    };
    await expect(f.coordinator.openSession(base)).resolves.toMatchObject({ paths: ["notes.rn"] });
    await expect(f.coordinator.openSession({ ...base, identityRoot: f.identityRoot, identityPaths: ["state.md"] })).rejects.toMatchObject({ code: "AI_PROTOCOL" });
  });

  test("identity state is rejected when it overlaps the repository or corpus", async () => {
    const f = fixture();
    await expect(f.coordinator.openSession({
      repositoryRoot: f.repository, corpusRoot: f.repository,
      scopeRevision: "scope-1", policyRevision: "policy-1", paths: ["notes.rn"], query: null,
      identityRoot: f.repository, identityPaths: ["notes.rn"], insertionPolicy: "top-level",
    })).rejects.toMatchObject({ code: "AI_SCOPE" });
  });
});
