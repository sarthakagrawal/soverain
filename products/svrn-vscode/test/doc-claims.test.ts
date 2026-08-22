import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../../..");
const GUIDE = readFileSync(join(ROOT, "products/svrn-vscode/docs/user-guide.md"), "utf8");
const MANIFEST = JSON.parse(readFileSync(join(ROOT, "fleet/type-change-candidates/staging/svrn-vscode/products/svrn-vscode/package.json"), "utf8"));
function section(name: string): string { return GUIDE.split(`## ${name}\n`)[1]?.split(/^## /m)[0] ?? ""; }
function ids(text: string): string[] { return [...text.matchAll(/^\| `([^`]+)` \|/gm)].map((match) => match[1]!).sort(); }

describe("SVRN documentation claims", () => {
  test("command table is a closed manifest bijection", () => expect(ids(section("Commands"))).toEqual(MANIFEST.contributes.commands.map((entry: any) => entry.command).sort()));
  test("setting table is a closed manifest bijection", () => expect(ids(section("VS Code setting"))).toEqual(Object.keys(MANIFEST.contributes.configuration.properties).sort()));
  test("view table is a closed manifest bijection", () => expect(ids(section("Views"))).toEqual(MANIFEST.contributes.views.svrn.map((entry: any) => entry.id).sort()));
  test("claim markers are a closed checker bijection", () => {
    const markers = [...GUIDE.matchAll(/\(claim (SVRN-[0-9]+)\)/g)].map((match) => match[1]);
    const checkers: Record<string, RegExp> = {
      "SVRN-1": /changes only the record's `status` and `answer` lines/,
      "SVRN-2": /Settled guidance becomes ordinary Markdown/,
      "SVRN-3": /only adds or safely widens declarations/,
      "SVRN-4": /registry\.continuousAssessment: off/,
    };
    expect(markers.sort()).toEqual(Object.keys(checkers).sort());
    for (const checker of Object.values(checkers)) expect(checker.test(GUIDE)).toBe(true);
  });
});
