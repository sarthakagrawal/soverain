import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { DarksightRequestError } from "../src/service/protocol.js";
import { DarksightSettingsStore } from "../src/service/settings.js";

describe("Darksight settings store", () => {
  test("persists typed settings atomically under the Soverain data root", () => {
    const home = mkdtempSync(join(tmpdir(), "darksight-settings-"));
    const first = new DarksightSettingsStore({ SOVERAIN_HOME: home });
    expect(first.all()).toMatchObject({ "renown.receipts.enabled": true, "renown.inlineDiagnostics.maxLength": 120 });
    first.set("renown.receipts.enabled", false);
    first.set("renown.inlineDiagnostics.maxLength", 80);
    const second = new DarksightSettingsStore({ SOVERAIN_HOME: home });
    expect(second.all()).toMatchObject({ "renown.receipts.enabled": false, "renown.inlineDiagnostics.maxLength": 80 });
    expect(JSON.parse(readFileSync(join(home, "darksight", "settings.json"), "utf8"))).toMatchObject({ "renown.receipts.enabled": false });
  });

  test("rejects invalid types, ranges, roots, and symbolic settings files", () => {
    const home = mkdtempSync(join(tmpdir(), "darksight-settings-invalid-"));
    const store = new DarksightSettingsStore({ SOVERAIN_HOME: home });
    expect(() => store.set("renown.receipts.enabled", "yes")).toThrow(DarksightRequestError);
    expect(() => store.set("renown.inlineDiagnostics.maxLength", 20)).toThrow("40 through 240");
    expect(() => new DarksightSettingsStore({ SOVERAIN_HOME: "relative" })).toThrow("must be absolute");
    const target = join(home, "target.json");
    writeFileSync(target, "{}");
    const settingsDirectory = join(home, "darksight");
    mkdirSync(settingsDirectory, { recursive: true });
    symlinkSync(target, join(settingsDirectory, "settings.json"));
    expect(() => new DarksightSettingsStore({ SOVERAIN_HOME: home })).toThrow("could not be read");
  });
});
