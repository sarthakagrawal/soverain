import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { loadBank, verifyBankGroundTruth } from "../bank.ts";

const root = resolve(import.meta.dir, "../../..");

describe("findability bank", () => {
  test("parses forty unique items and resolves every path and anchor", () => {
    const bank = loadBank(resolve(root, "fleet/findability/questions.rn"));
    const verified = verifyBankGroundTruth(bank.items, root);
    expect(verified).toEqual({
      items: 40,
      paths: 40,
      anchors: 40,
      byKind: { entry: 8, law: 8, tool: 10, status: 5, history: 4, decision: 5 },
    });
  });
});
