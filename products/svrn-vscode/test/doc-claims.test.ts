import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { markdownProfile, stripDocument } from "../../../packages/renown-core/src/index.ts";
import { applyRuling } from "../src/core/ruling.ts";
import { compileTarget } from "../src/core/compile.ts";
import { upgradeRegistry } from "../src/core/registry-upgrade.ts";
import { DEFAULT_CONFIG, parseConfig } from "../src/core/config.ts";
import { recordsFromText } from "../src/core/records.ts";
import { sourcesFromText } from "../src/core/sources.ts";
import { RECORD } from "./contract-fixtures.ts";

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
    const checkers: Record<string, () => boolean> = {
      "SVRN-1": () => {
        const record = recordsFromText(RECORD, "claim.rn").records[0]!; const result = applyRuling({ text: RECORD, record, verdict: "yes", decider: "Sarthak", date: "2026-08-22" });
        return result.ok && result.text === RECORD.replace("status: open", "status: answered").replace("answer:", "answer: yes — (Sarthak, 2026-08-22)");
      },
      "SVRN-2": () => {
        const bytes = "{<Clear. ^principle>}"; const source = sourcesFromText(bytes, "claim.rn").sources[0]!; const config = parseConfig(DEFAULT_CONFIG, "/tmp").config!;
        const compiled = compileTarget({ id: "claim", kind: "markdown-region", form: "md", path: "/tmp/claim.md" }, [{ item: { ...source, targetId: "claim" }, classification: { kind: "settled", ratings: {}, diagnostics: [] } }], config, "/tmp"); const stripped = stripDocument(bytes, { documentId: "claim.rn" as never, profile: markdownProfile });
        return stripped.ok && compiled.region.includes(stripped.output.trimEnd()) && !compiled.region.includes("^principle") && !compiled.region.includes("{<");
      },
      "SVRN-3": () => {
        const before = { schema: "renown/registry@2", dimensions: {}, tags: {}, entities: { keep: {} }, propositions: {}, adapters: {}, poolPolicies: {} }; const after = JSON.parse(upgradeRegistry(`${JSON.stringify(before)}\n`, []).text);
        return Object.hasOwn(after.entities, "keep") && after.dimensions.confidence.domain.lo === "0" && after.dimensions.confidence.domain.hi === "1";
      },
      "SVRN-4": () => {
        const before = "{\"sentinel\":true}\n"; const result = upgradeRegistry(before, [], { enabled: false }); return !result.changed && result.text === before;
      },
    };
    expect(markers.sort()).toEqual(Object.keys(checkers).sort());
    for (const checker of Object.values(checkers)) expect(checker()).toBe(true);
  });
  test("explicit registry upgrade is documented as independent of automatic assessment", () => expect(GUIDE).toContain("The explicit `svrn registry upgrade` command still runs when `registry.continuousAssessment: off`; the setting controls automatic activation upgrades only."));
});
