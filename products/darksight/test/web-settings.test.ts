import { describe, expect, test } from "bun:test";

// @ts-expect-error JavaScript web module intentionally has no generated declarations.
import * as Settings from "../web/settings.js";

const { settingsUpdateValues, settingsViewModel, visibleDiagnostics } = Settings;

describe("Darksight native settings adapters", () => {
  const response = { settings: {
    "renown.corpusRoot": "/corpus",
    "renown.receipts.enabled": true,
    "renown.serverPath": "",
    "renown.inlineDiagnostics.enabled": true,
    "renown.inlineDiagnostics.maxLength": 80,
  } };

  test("validates the complete service snapshot", () => {
    expect(settingsViewModel(response)).toEqual({ corpusRoot: "/corpus", receiptsEnabled: true, serverPath: "", inlineDiagnosticsEnabled: true, inlineDiagnosticsMaxLength: 80 });
    expect(() => settingsViewModel({ settings: { ...response.settings, "renown.receipts.enabled": "yes" } })).toThrow("invalid Renown settings");
  });

  test("builds a typed atomic settings update", () => {
    expect(settingsUpdateValues({ corpusRoot: " /next ", receiptsEnabled: false, inlineDiagnosticsEnabled: true, inlineDiagnosticsMaxLength: "100" })).toEqual({
      "renown.corpusRoot": "/next",
      "renown.receipts.enabled": false,
      "renown.inlineDiagnostics.enabled": true,
      "renown.inlineDiagnostics.maxLength": 100,
    });
    expect(() => settingsUpdateValues({ inlineDiagnosticsMaxLength: 20 })).toThrow("40 through 240");
  });

  test("hides or truncates diagnostics deterministically", () => {
    const diagnostics = [{ message: "x".repeat(60), code: "long" }];
    expect(visibleDiagnostics(diagnostics, { inlineDiagnosticsEnabled: false, inlineDiagnosticsMaxLength: 40 })).toEqual([]);
    expect(visibleDiagnostics(diagnostics, { inlineDiagnosticsEnabled: true, inlineDiagnosticsMaxLength: 40 })[0]?.message).toBe(`${"x".repeat(39)}…`);
  });
});
