import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { isProtectedPath, loadProtectedManifest } from "../../../src/protected.ts";

const ROOT = resolve(import.meta.dir, "../../../..");
const STAGED = join(import.meta.dir, "products/svrn-vscode/package.json");
const LEDGER = join(import.meta.dir, "protected-paths.json");
const LIVE = join(ROOT, "products/svrn-vscode/package.json");

function manifest() { return JSON.parse(readFileSync(STAGED, "utf8")) as any; }

describe("SVRN protected staging ledger", () => {
  test("ledger digest matches the staged byte", () => {
    const ledger = JSON.parse(readFileSync(LEDGER, "utf8"));
    expect(ledger.schema).toBe("svrn-vscode-protected-staging@1");
    expect(ledger.entries).toHaveLength(1);
    expect(ledger.entries[0].sha256).toBe(createHash("sha256").update(readFileSync(STAGED)).digest("hex"));
  });
  test("live path is protected", () => expect(isProtectedPath("products/svrn-vscode/package.json", loadProtectedManifest(ROOT))).toBe(true));
  test("live manifest path remains absent", () => expect(existsSync(LIVE)).toBe(false));
  test("manifest fields and one setting are pinned", () => {
    const value = manifest();
    expect([value.publisher, value.name, value.displayName, value.version]).toEqual(["soverain", "svrn-vscode", "SVRN", "0.1.0"]);
    expect(value.extensionDependencies).toEqual(["soverain.renown-vscode"]);
    expect(Object.keys(value.contributes.configuration.properties)).toEqual(["svrn.workspace"]);
    expect(value.dependencies).toBeUndefined();
    expect(value.devDependencies).toEqual({ "@types/vscode": "~1.106.0", "@vscode/vsce": "^3.9.0" });
  });
  test("bun build assembly emits a CJS vscode consumer", () => {
    const directory = mkdtempSync(join(tmpdir(), "svrn-stage-bundle-"));
    const bundle = join(directory, "extension.js");
    const out = spawnSync(process.execPath, ["build", "products/svrn-vscode/src/extension.ts", "--outfile", bundle, "--target", "node", "--external", "vscode", "--format", "cjs"], { cwd: ROOT, encoding: "utf8" });
    expect(out.status).toBe(0);
    expect(statSync(bundle).size).toBeGreaterThan(100);
    expect(readFileSync(bundle, "utf8")).toMatch(/require\(["']vscode["']\)/);
  });
  test("staged commands are a bijection with activate registrations", async () => {
    const registered: string[] = [];
    const host: any = {
      trusted: true, workspaceFolders: [], readSetting: () => "",
      registerCommand: (id: string) => { registered.push(id); return { dispose() {} }; },
      registerTree: () => ({ dispose() {} }), onDidSave: () => ({ dispose() {} }),
      showInformation: async () => undefined, showWarning: async () => undefined,
      input: async () => undefined, saveActive: async () => true,
    };
    const { activate } = await import("../../../../products/svrn-vscode/src/extension.ts");
    await activate({ subscriptions: { push() {} } }, host);
    expect(registered.sort()).toEqual(manifest().contributes.commands.map((entry: any) => entry.command).sort());
  });
});
