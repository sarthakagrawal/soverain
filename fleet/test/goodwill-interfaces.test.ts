import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { scanGoodwillInterfaces } from "../src/goodwill/interfaces.ts";

const root = join(import.meta.dir, "../..");

describe("stack-wide b&w-thinking interface census", () => {
  test("verifies the Fleet inbox, records existing Shore debt, and excludes VS Code", () => {
    const records = scanGoodwillInterfaces(root);
    expect(records.find((item) => item.root === "fleet/goodwill-inbox")).toMatchObject({ scope: "in-scope", disposition: "verified", darkMode: true, lightMode: true, configurable: true, persistedPreference: true, influenceReceipt: true });
    expect(records.find((item) => item.root === "products/shore")).toMatchObject({ scope: "in-scope", disposition: "existing-debt", darkMode: false, lightMode: true });
    expect(records.find((item) => item.root === "products/renown-vscode")).toMatchObject({ scope: "excluded-developer-tool", disposition: "excluded" });
  });
});
