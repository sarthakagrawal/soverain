import { afterEach, describe, expect, test } from "bun:test";
import fc from "fast-check";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  ApprovalAuthority,
  appendProvenanceSidecar,
  applyInsertionBytes,
  createInsertionProposal,
  inspectInsertionTarget,
  issueWrittenManifest,
  validateFinalProvenance,
  verifyWrittenManifest,
  type CreateProposalInput,
  type InsertionPolicy,
  type ProposalBindings,
  type WrittenManifest,
} from "../src/index.js";

const roots: string[] = [];
const digest = (character: string): string => character.repeat(64);
const writtenKeys = generateKeyPairSync("ed25519");

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture(
  beforeText = "{<Human text. ^topic>}\n",
  outputText = "{<Generated text. ^topic>}\n",
  position = Buffer.byteLength(beforeText),
  insertionPolicy: InsertionPolicy = "top-level",
): CreateProposalInput {
  const before = Buffer.from(beforeText);
  const writtenManifest: WrittenManifest = issueWrittenManifest(writtenKeys.privateKey, {
    schemaVersion: "renown/written-manifest@1",
    manifestId: "written-1",
    sessionId: "session-1",
    repositoryRootDigest: digest("a"),
    corpusRootDigest: digest("b"),
    path: "notes.rn",
    baseSha256: new Bun.CryptoHasher("sha256").update(before).digest("hex"),
    bytePosition: position,
    insertionPolicy,
    registryDigest: digest("c"),
    identityLockDigest: digest("d"),
    scopeRevision: "scope-7",
    policyRevision: "policy-3",
    checkpointDigest: digest("e"),
    operations: ["propose", "apply"],
    notBefore: "2026-08-18T00:00:00.000Z",
    expiresAt: "2026-08-19T00:00:00.000Z",
  });
  const bindings: ProposalBindings = {
    repositoryDigest: digest("a"),
    corpusDigest: digest("b"),
    baseCommit: "1".repeat(40),
    registryDigest: digest("c"),
    identityLockDigest: digest("d"),
    writtenManifestDigest: writtenManifest.digest,
    scopeRevision: "scope-7",
    policyRevision: "policy-3",
    checkpointDigest: digest("e"),
    writReceiptDigest: digest("f"),
    auditIntentHash: digest("9"),
    sessionId: "session-1",
    model: "local-writer",
    endpoint: "unix:/run/renown/lm-studio.sock->http://127.0.0.1:1234/v1",
  };
  return {
    targetPath: "notes.rn",
    before,
    modelOutput: Buffer.from(outputText),
    bytePosition: position,
    insertionPolicy,
    registryNames: new Set(["topic"]),
    writtenManifest,
    bindings,
    createdAt: "2026-08-18T12:00:00.000Z",
  };
}

describe("insertion-only proposal gate", () => {
  test("trusted code tags every generated sequence and preserves all user bytes", () => {
    const input = fixture(
      "{<Human 🙂 text. ^topic>}\r\n",
      "{<Outer {<Nested text. ^child>} ^parent>}\r\n",
    );
    const outcome = createInsertionProposal(input);
    if (!outcome.ok) throw new Error(`${outcome.code}: ${outcome.message}`);
    const insertion = Buffer.from(outcome.proposal.insertionBase64, "base64");
    expect(insertion.toString("utf8").match(/\^machine-provenance1/gu)).toHaveLength(2);
    const final = applyInsertionBytes(input.before, outcome.proposal);
    expect(final.subarray(0, input.bytePosition)).toEqual(input.before);
    expect(final.subarray(input.bytePosition + insertion.length)).toEqual(Buffer.alloc(0));
    expect(() => validateFinalProvenance(final, outcome.proposal)).not.toThrow();
    const sidecar = appendProvenanceSidecar(null, outcome.provenance);
    expect(JSON.parse(sidecar.toString("utf8"))).toMatchObject({
      schemaVersion: "renown/machine-provenance@1",
      records: [{ digest: outcome.provenance.digest, targetPath: "notes.rn", provenancePointer: 1 }],
    });
  });

  test("reserved atoms, prose outside sequences, stale bytes, and registry collisions fail closed", () => {
    expect(createInsertionProposal(fixture(undefined, "{<Bad. ^machine-provenance1>}\n"))).toMatchObject({ ok: false, code: "RP008" });
    expect(createInsertionProposal(fixture(undefined, "unwrapped machine prose"))).toMatchObject({ ok: false, code: "RP007" });
    const collision = fixture();
    expect(createInsertionProposal({ ...collision, registryNames: new Set(["machine-zone"]) })).toMatchObject({ ok: false, code: "RP003" });
    const valid = createInsertionProposal(fixture());
    if (!valid.ok) throw new Error(valid.message);
    expect(() => applyInsertionBytes(Buffer.from("changed"), valid.proposal)).toThrow(/RP_STALE/u);
  });

  test("machine-zone anchors must be within an existing non-machine zone and cannot be model-created", () => {
    const before = "{<Human zone.\n ^machine-zone1>}\n";
    const position = Buffer.byteLength("{<");
    const outcome = createInsertionProposal(fixture(before, "{<Generated.>}\n", position, "machine-zones"));
    expect(outcome.ok).toBe(true);
    expect(createInsertionProposal(fixture("{<No zone.>}\n", "{<Generated.>}\n", position, "machine-zones"))).toMatchObject({ ok: false, code: "RP006" });
    expect(createInsertionProposal(fixture(before, "{<Generated. ^machine-zone1>}\n", position, "machine-zones"))).toMatchObject({ ok: false, code: "RP008" });
  });

  test("UTF-8 positions and prefix/suffix preservation hold across generated Unicode cases", () => {
    fc.assert(fc.property(
      fc.array(fc.constantFrom("a", "é", "🙂", "中", " "), { minLength: 1, maxLength: 20 }).map((parts) => parts.join("")),
      (text) => {
        const input = fixture("{<Before.>}\n", `{<${text}.>}\n`);
        const outcome = createInsertionProposal(input);
        if (!outcome.ok) return false;
        const final = applyInsertionBytes(input.before, outcome.proposal);
        return final.subarray(0, input.before.length).equals(input.before)
          && (() => { validateFinalProvenance(final, outcome.proposal); return true; })();
      },
    ), { numRuns: 200 });
  });
});

describe("Written and approvals", () => {
  test("Written is signed, time-bounded, operation-specific, and target-specific", () => {
    const input = fixture();
    expect(verifyWrittenManifest(writtenKeys.publicKey, input.writtenManifest, {
      operation: "apply",
      path: input.targetPath,
      baseSha256: input.writtenManifest.baseSha256,
      bytePosition: input.bytePosition,
      insertionPolicy: input.insertionPolicy,
    }, new Date("2026-08-18T12:00:00.000Z"))).toMatchObject({ manifestId: "written-1" });
    expect(() => verifyWrittenManifest(writtenKeys.publicKey, input.writtenManifest, {
      operation: "apply", path: "other.rn", baseSha256: input.writtenManifest.baseSha256,
      bytePosition: input.bytePosition, insertionPolicy: input.insertionPolicy,
    }, new Date("2026-08-18T12:00:00.000Z"))).toThrow(/WRITTEN_BINDING/u);
    expect(() => verifyWrittenManifest(writtenKeys.publicKey, input.writtenManifest, {
      operation: "apply", path: input.targetPath, baseSha256: input.writtenManifest.baseSha256,
      bytePosition: input.bytePosition, insertionPolicy: input.insertionPolicy,
    }, new Date("2026-08-20T12:00:00.000Z"))).toThrow(/WRITTEN_EXPIRED/u);
  });

  test("approval tokens are durable and exactly single-use", () => {
    const root = mkdtempSync(join(tmpdir(), "renown-approval-"));
    roots.push(root);
    let now = new Date("2026-08-18T12:00:00.000Z");
    const ledger = join(root, "approval", "ledger.jsonl");
    const authority = new ApprovalAuthority(ledger, randomBytes(32), () => now);
    const proposalDigest = digest("a");
    const token = authority.issue(proposalDigest);
    authority.consume(token, proposalDigest);
    expect(() => authority.consume(token, proposalDigest)).toThrow(/APPROVAL_REPLAY/u);
    expect(readFileSync(ledger, "utf8").trim().split("\n")).toHaveLength(2);
    now = new Date("2026-08-18T12:10:00.000Z");
    expect(() => authority.consume(authority.issue(digest("b"), 1_000), digest("a"))).toThrow(/APPROVAL_BINDING/u);
  });
});

describe("target eligibility", () => {
  test("admits only resolved regular native Renown files below both roots", () => {
    const root = mkdtempSync(join(tmpdir(), "renown-target-"));
    roots.push(root);
    const corpus = join(root, "corpus");
    mkdirSync(join(corpus, "notes"), { recursive: true });
    const target = join(corpus, "notes", "entry.rn");
    writeFileSync(target, "{<Human.>}\n");
    expect(inspectInsertionTarget(root, corpus, target)).toMatchObject({ ok: true, relativePath: "notes/entry.rn" });
    const packageTarget = join(corpus, "notes.rnd", ".generations", "x", "entry.rn");
    mkdirSync(join(packageTarget, ".."), { recursive: true });
    writeFileSync(packageTarget, "{<Generated member.>}\n");
    expect(inspectInsertionTarget(root, corpus, packageTarget)).toMatchObject({ ok: false, code: "RT003" });
    const outside = join(root, "outside.rn");
    writeFileSync(outside, "{<Outside.>}\n");
    expect(inspectInsertionTarget(root, corpus, outside)).toMatchObject({ ok: false, code: "RT002" });
    const link = join(corpus, "notes", "link.rn");
    symlinkSync(target, link);
    expect(inspectInsertionTarget(root, corpus, link)).toMatchObject({ ok: false, code: "RT001" });
    const bom = join(corpus, "notes", "bom.rn");
    writeFileSync(bom, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("{<BOM.>}\n")]));
    expect(inspectInsertionTarget(root, corpus, bom)).toMatchObject({ ok: false, code: "RT004" });
  });
});
