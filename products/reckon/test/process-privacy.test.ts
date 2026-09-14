import { describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { EncryptedRecordStore, InjectedKeyProvider } from "@soverain/private-store";

import { makeProcessPatch, makeProcessRecord } from "../src/agent-records.ts";
import { applyProcessPatch, composeProcesses, EncryptedProcessStore } from "../src/process.ts";
import { EncryptedHandleVault, LocalPseudonymizer, disclosePrivateFacts } from "../src/privacy.ts";

const at = "2026-09-02T14:00:00.000Z";

function process(level: "feedback" | "task" | "project" | "context" | "kind" | "global", scopeId: string, id: string, text: string, supersedes: readonly string[] = []) {
  return makeProcessRecord({ processId: `${level}-${scopeId}-${id}`, level, scopeId, instructions: [{ id, text, supersedes }], createdAt: at });
}

describe("standing process composition", () => {
  test("uses feedback, task, project, context, kind, global precedence", () => {
    const composed = composeProcesses([
      process("global", "all", "tone", "global"),
      process("kind", "purchase", "tone", "kind"),
      process("task", "task-1", "tone", "task"),
      process("project", "home", "vendor", "project vendor"),
      process("feedback", "task-1", "format", "current feedback"),
    ]);
    expect(composed.instructions.map((instruction) => instruction.text)).toEqual(["current feedback", "task", "project vendor"]);
    expect(composed.conflicts).toEqual([]);
  });

  test("makes same-level disagreement explicit and honors supersedes", () => {
    const conflict = composeProcesses([
      process("context", "home", "shipping", "fast"),
      process("context", "gift", "shipping", "cheap"),
    ]);
    expect(conflict.conflicts).toHaveLength(1);
    const resolved = composeProcesses([
      process("task", "task-1", "new-shipping", "tracked", ["shipping"]),
      process("global", "all", "shipping", "cheap"),
    ]);
    expect(resolved.instructions.map((instruction) => instruction.id)).toEqual(["new-shipping"]);
    const lowerCannotOverride = composeProcesses([
      process("feedback", "task-1", "privacy", "keep private"),
      process("global", "all", "public-default", "publish", ["privacy"]),
    ]);
    expect(lowerCannotOverride.instructions.map((instruction) => instruction.id)).toEqual(["privacy", "public-default"]);
  });

  test("applies a proposed process patch only when called explicitly", () => {
    const original = process("global", "all", "tone", "brief");
    const patch = makeProcessPatch({
      patchId: "patch-1",
      processId: original.processId,
      baseProcessDigest: original.digest,
      operations: [{ op: "add", instruction: { id: "sources", text: "Prefer primary sources.", supersedes: [] } }],
      rationale: "A completed outcome showed stale summaries.",
    });
    expect(original.instructions).toHaveLength(1);
    expect(applyProcessPatch(original, patch, "2026-09-02T15:00:00.000Z").instructions).toHaveLength(2);
    const changed = makeProcessRecord({
      processId: original.processId,
      level: original.level,
      scopeId: original.scopeId,
      instructions: [{ id: "tone", text: "changed after review", supersedes: [] }],
      createdAt: "2026-09-02T14:30:00.000Z",
    });
    expect(() => applyProcessPatch(changed, patch, "2026-09-02T15:00:00.000Z")).toThrow("changed after this decision card");
  });

  test("selects encrypted task, project, context, kind, and global processes after restart", () => {
    const root = mkdtempSync(join(tmpdir(), "reckon-process-store-"));
    try {
      const records = new EncryptedRecordStore(root, new InjectedKeyProvider({ id: "test", bytes: Buffer.alloc(32, 6) }));
      const store = new EncryptedProcessStore(records);
      for (const item of [
        process("task", "task-local", "task-rule", "task-private-guidance"),
        process("project", "home", "project-rule", "project-private-guidance"),
        process("context", "errands", "context-rule", "context-private-guidance"),
        process("kind", "purchase", "kind-rule", "kind-private-guidance"),
        process("kind", "message", "message-rule", "message-private-guidance"),
        process("global", "global", "global-rule", "global-private-guidance"),
        process("project", "work", "excluded", "excluded-private-guidance"),
      ]) store.put(item);
      const restarted = new EncryptedProcessStore(records);
      const selected = restarted.select({ taskId: "task-local", projectId: "home", contextIds: ["errands"], kindIds: ["message", "purchase"] });
      expect(selected.map((item) => item.instructions[0]?.id).sort()).toEqual(["context-rule", "global-rule", "kind-rule", "message-rule", "project-rule", "task-rule"]);
      const encrypted = readdirSync(join(root, "records")).map((name) => readFileSync(join(root, "records", name), "utf8")).join("");
      expect(encrypted).not.toContain("private-guidance");
      expect(encrypted).not.toContain("task-local");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("holds one exclusive process lock across base validation and mutation", () => {
    const root = mkdtempSync(join(tmpdir(), "reckon-process-lock-"));
    try {
      const records = new EncryptedRecordStore(root, new InjectedKeyProvider({ id: "test", bytes: Buffer.alloc(32, 12) }));
      const store = new EncryptedProcessStore(records);
      const original = process("global", "all", "locked-rule", "reviewed bytes");
      store.put(original);
      const patch = makeProcessPatch({
        patchId: "locked-patch", processId: original.processId, baseProcessDigest: original.digest,
        operations: [{ op: "remove", instructionId: "locked-rule" }], rationale: "Exercise the process compare-and-swap boundary.",
      });
      const updated = store.commitPatch(patch, "2026-09-02T15:00:00.000Z", (apply) => {
        expect(() => store.apply(patch, "2026-09-02T15:00:00.000Z")).toThrow("locked by another operation");
        return apply();
      });
      expect(updated.instructions).toEqual([]);
      expect(store.get(original.processId)?.digest).toBe(updated.digest);
      expect(() => store.apply(patch, "2026-09-02T15:00:01.000Z")).toThrow("changed after this decision card");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("local pseudonymization and disclosure manifests", () => {
  test("sends stable handles and selected facts while retaining identities locally", () => {
    const pseudonymizer = new LocalPseudonymizer(Buffer.alloc(32, 9));
    const result = disclosePrivateFacts({
      taskId: "task-1",
      sources: [{ sourceId: "patient:Sarthak:account-77", kind: "patient", fields: { name: "Sarthak", timezone: "America/New_York", preference: "morning" } }],
      fieldsBySource: { "patient:Sarthak:account-77": ["timezone", "preference"] },
      pseudonymizer,
      createdAt: at,
    });
    expect(result.prompt).not.toContain("Sarthak");
    expect(result.prompt).not.toContain("account-77");
    expect(result.prompt).toContain("America/New_York");
    expect(result.manifest.facts[0]?.disclosedFields).toEqual(["timezone", "preference"]);
    expect(pseudonymizer.resolve(result.facts[0]!.handle)).toBe("patient:Sarthak:account-77");
  });

  test("refuses direct identifiers and raw record bytes", () => {
    const pseudonymizer = new LocalPseudonymizer(Buffer.alloc(32, 9));
    expect(() => disclosePrivateFacts({
      taskId: "task-1",
      sources: [{ sourceId: "patient-1", kind: "patient", fields: { name: "Private Name", recordBytes: "secret" } }],
      fieldsBySource: { "patient-1": ["name"] },
      pseudonymizer,
      createdAt: at,
    })).toThrow("Direct identifiers");
  });

  test("keeps a health sentinel out of every cloud-bound byte", () => {
    const sentinel = "HEALTH-SENTINEL-9f9c2f4c";
    const pseudonymizer = new LocalPseudonymizer(Buffer.alloc(32, 7));
    const result = disclosePrivateFacts({
      taskId: "refill-administration",
      sources: [{
        sourceId: `patient:${sentinel}:account`,
        kind: "health-record",
        fields: { name: sentinel, rawBytes: sentinel, timezone: "America/New_York", remainingRefills: 0 },
      }],
      fieldsBySource: { [`patient:${sentinel}:account`]: ["timezone", "remainingRefills"] },
      pseudonymizer,
      createdAt: at,
    });
    const cloudBytes = JSON.stringify({ prompt: result.prompt, manifest: result.manifest, facts: result.facts });
    expect(cloudBytes).not.toContain(sentinel);
    expect(cloudBytes).not.toContain("patient:");
    expect(cloudBytes).toContain("remainingRefills");
  });

  test("keeps handle resolutions encrypted and local until action commit", () => {
    const root = mkdtempSync(join(tmpdir(), "reckon-handle-vault-"));
    try {
      const records = new EncryptedRecordStore(root, new InjectedKeyProvider({ id: "test", bytes: Buffer.alloc(32, 8) }));
      const vault = new EncryptedHandleVault(records);
      vault.remember("contact-abc", "private@example.com");
      expect(vault.resolve("contact-abc")).toBe("private@example.com");
      expect(readFileSync(join(root, "records", "handle-contact-abc.private"), "utf8")).not.toContain("private@example.com");
      expect(vault.resolve("missing")).toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
