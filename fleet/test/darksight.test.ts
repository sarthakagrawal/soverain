import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { inventoryDarksight } from "../darksight/inventory.ts";
import { createRepairJobs, isRepairPathAllowed } from "../darksight/repair.ts";
import { reconcileDarksight } from "../darksight/reconcile.ts";
import { REPO_ROOT } from "../src/util.ts";

const temporary: string[] = [];
afterEach(() => {
  for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true });
});

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), "darksight-fleet-"));
  temporary.push(root);
  mkdirSync(join(root, "products/renown-vscode/src"), { recursive: true });
  mkdirSync(join(root, "products/darksight/src"), { recursive: true });
  mkdirSync(join(root, "products/darksight/src/adapters"), { recursive: true });
  mkdirSync(join(root, "products/darksight/web"), { recursive: true });
  mkdirSync(join(root, "products/darksight/test"), { recursive: true });
  mkdirSync(join(root, "fleet/darksight"), { recursive: true });
  writeFileSync(join(root, "products/renown-vscode/package.json"), JSON.stringify({
    version: "9.0.0",
    activationEvents: ["onLanguage:renown"],
    contributes: {
      commands: [{ command: "renown.a" }],
      configuration: { properties: { "renown.setting": { type: "boolean" } } },
      customEditors: [],
      views: {},
    },
  }));
  writeFileSync(join(root, "products/renown-vscode/src/extension.ts"), 'vscode.commands.registerCommand("renown.a", () => {});\n');
  writeFileSync(join(root, "products/darksight/src/capabilities.json"), JSON.stringify({
    schemaVersion: 1,
    baseline: { product: "renown-vscode", version: "9.0.0", commandCount: 1, settingCount: 1 },
    capabilities: [
      { id: "renown.a", kind: "command", backend: "shared", adapter: "generic" },
      { id: "renown.setting", kind: "setting", backend: "shared", adapter: "native" },
    ],
  }));
  writeFileSync(join(root, "products/darksight/src/adapters/native-adapters.json"), JSON.stringify({
    schemaVersion: 1,
    adapters: [{ capabilityId: "renown.setting", module: "products/darksight/web/settings.js", export: "settingsAdapter", story: "products/darksight/test/settings.test.ts" }],
  }));
  writeFileSync(join(root, "products/darksight/web/settings.js"), "export function settingsAdapter() { return true; }\n");
  writeFileSync(join(root, "products/darksight/test/settings.test.ts"), 'import { test } from "bun:test"; test("settings", () => {});\n');
  writeFileSync(join(root, "fleet/darksight/source-ownership.json"), JSON.stringify({
    schemaVersion: 1,
    "host-adapter": ["extension.ts"],
    "extension-semantics": [],
    "service-entrypoint": [],
  }));
  return root;
}

describe("Darksight Fleet inventory", () => {
  test("finds a bijection across the current Renown manifest, registrations, and catalog", () => {
    const inventory = inventoryDarksight(REPO_ROOT, "2026-08-18T00:00:00.000Z");
    expect(inventory.commands.manifest).toHaveLength(32);
    expect(inventory.commands.registered).toEqual(inventory.commands.manifest);
    expect(inventory.commands.catalog).toEqual(inventory.commands.manifest);
    expect(inventory.settings.manifest).toHaveLength(11);
    expect(inventory.settings.catalog).toEqual(inventory.settings.manifest);
    expect(inventory.issues.filter((item) => item.kind === "manifest-drift" || item.kind === "registration-drift")).toHaveLength(0);
    expect(inventory.issues.filter((item) => item.kind === "native-adapter-invalid")).toHaveLength(0);
  });

  /**
   * {<The multimodal absorb (2aa4de9) added ten commands and one setting to the
   * extension manifest without propagating them to the Darksight catalog or the
   * source-ownership classification, and the count pins above were the only thing
   * that noticed. This test names the absorbed surface explicitly so the drift
   * cannot silently reopen behind a corrected count. ^why ^regression>}
   * {<Ownership must classify every extension source file: an unclassified source is
   * release-blocking because Darksight cannot know whether it owns presentation for
   * semantics it has never seen. ^invariant>}
   */
  test("carries the absorbed multimodal surface in the catalog and the ownership record", () => {
    const inventory = inventoryDarksight(REPO_ROOT, "2026-08-18T00:00:00.000Z");
    const multimodalCommands = [
      "renown.multimodal.backupArchive",
      "renown.multimodal.calibrateNumbers",
      "renown.multimodal.exportArchive",
      "renown.multimodal.installModel",
      "renown.multimodal.moveArchive",
      "renown.multimodal.purgeArchive",
      "renown.multimodal.start",
      "renown.multimodal.stop",
      "renown.multimodal.teach",
      "renown.multimodal.trainModel",
    ];
    for (const command of multimodalCommands) expect(inventory.commands.catalog).toContain(command);
    expect(inventory.settings.catalog).toContain("renown.multimodal.codesignIdentity");
    expect(inventory.issues.filter((item) => item.kind === "unclassified-source")).toHaveLength(0);
  });

  test("fails a new Renown source file until ownership is explicit", () => {
    const root = fixture();
    writeFileSync(join(root, "products/renown-vscode/src/hidden-feature.ts"), "export const hidden = true;\n");
    const inventory = inventoryDarksight(root, "2026-08-18T00:00:00.000Z");
    expect(inventory.issues.some((item) => item.kind === "unclassified-source" && item.severity === "release-blocking")).toBe(true);
  });

  test("rejects native presentation claims without an executable module and unskipped story", () => {
    const root = fixture();
    writeFileSync(join(root, "products/darksight/src/adapters/native-adapters.json"), JSON.stringify({
      schemaVersion: 1,
      adapters: [{ capabilityId: "renown.setting", module: "products/darksight/web/missing.js", export: "settingsAdapter", story: "products/darksight/test/settings.test.ts" }],
    }));
    const inventory = inventoryDarksight(root, "2026-08-18T00:00:00.000Z");
    expect(inventory.issues).toContainEqual(expect.objectContaining({ id: "native-adapter:renown.setting", severity: "release-blocking" }));
  });
});

describe("Darksight parity debt", () => {
  test("opens presentation debt immediately and breaches it after 24 hours", () => {
    const root = fixture();
    const initial = reconcileDarksight(root, { now: "2026-08-18T00:00:00.000Z", write: true });
    expect(initial.state.state).toBe("presentation-debt");
    expect(initial.state.debts[0]).toMatchObject({ capabilityId: "renown.a", attempts: 0, dueAt: "2026-08-19T00:00:00.000Z" });
    const breached = reconcileDarksight(root, { now: "2026-08-19T00:00:01.000Z", write: false });
    expect(breached.state.state).toBe("sla-breached");
    expect(breached.state.debts[0]?.state).toBe("sla-breached");
  });

  test("creates a deterministic, path-scoped job only for repairable presentation debt", () => {
    const root = fixture();
    const { state } = reconcileDarksight(root, { now: "2026-08-18T00:00:00.000Z", write: true });
    const jobs = createRepairJobs(root, state, "2026-08-18T00:00:00.000Z");
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ capabilityId: "renown.a", allowedPaths: ["products/darksight/src/adapters/", "products/darksight/web/", "products/darksight/test/"] });
  });

  test("rejects protected and out-of-scope repair paths", () => {
    expect(isRepairPathAllowed("products/darksight/web/card.js", REPO_ROOT)).toBe(true);
    expect(isRepairPathAllowed("products/darksight/package.json", REPO_ROOT)).toBe(false);
    expect(isRepairPathAllowed("packages/renown-core/src/index.ts", REPO_ROOT)).toBe(false);
    expect(isRepairPathAllowed("products/renown-vscode/src/extension.ts", REPO_ROOT)).toBe(false);
  });
});
