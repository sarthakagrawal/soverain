import { describe, expect, test } from "bun:test";

import { loadDarksightCatalog } from "../src/catalog.js";

describe("Darksight capability catalog", () => {
  test("accounts for the complete current Renown manifest surface", () => {
    const catalog = loadDarksightCatalog();
    expect(catalog.baseline).toEqual({ product: "renown-vscode", version: "0.6.0", commandCount: 32, settingCount: 11 });
    expect(catalog.capabilities.filter((item) => item.kind === "command")).toHaveLength(32);
    expect(catalog.capabilities.filter((item) => item.kind === "setting")).toHaveLength(11);
    expect(new Set(catalog.capabilities.map((item) => item.id)).size).toBe(catalog.capabilities.length);
  });

  test("never marks an extension-owned operation as shared", () => {
    const catalog = loadDarksightCatalog();
    const extensionOwned = catalog.capabilities.filter((item) => item.operation.startsWith("workbench."));
    expect(extensionOwned.length).toBeGreaterThan(0);
    expect(extensionOwned.every((item) => item.backend === "protected-boundary" && item.adapter === "generic")).toBe(true);
  });
});
