import { describe, expect, test } from "bun:test";
import fc from "fast-check";
import { join } from "node:path";
import { markdownProfile, stripDocument } from "../../../packages/renown-core/src/index.ts";
import { classifySequence } from "../src/core/classify.ts";
import { compileTarget } from "../src/core/compile.ts";
import type { PropagationTarget, SvrnConfig } from "../src/core/config.ts";
import type { SelectedItem } from "../src/core/select.ts";
import { sourcesFromText } from "../src/core/sources.ts";
import { scratch } from "./contract-fixtures.ts";

const baseConfig: SvrnConfig = {
  naming: { stack: "SVRN3", workspace: "SVRN-test" }, decider: "Sarthak",
  decisions: { format: "three-way", projects: [] },
  propagation: { mode: "projection", onSave: "ask", settledWhen: "unrated-or-one" },
  compile: { settledForm: "md", debatableForm: "rn", briefExtension: ".rn" },
  registry: { continuousAssessment: "on" }, rulings: { asEngagements: "on" }, inbox: { afterYes: "implement" },
  effects: new Set(["principle"]), targets: [], rules: [],
};

function item(text: string, classification: "settled" | "debatable") {
  const source = sourcesFromText(text, "guidance.rn").sources[0]! as SelectedItem;
  return { item: { ...source, targetId: "target" }, classification: { kind: classification, ratings: classification === "debatable" ? { confidence: "0.6" } : {}, diagnostics: [] } } as const;
}
function itemAt(text: string, classification: "settled" | "debatable", path: string) {
  const source = sourcesFromText(text, path).sources[0]! as SelectedItem;
  return { item: { ...source, targetId: "target" }, classification: { kind: classification, ratings: classification === "debatable" ? { confidence: "0.6" } : {}, diagnostics: [] } } as const;
}
function target(form: PropagationTarget["form"]): PropagationTarget { return { id: "target", kind: "markdown-region", form, path: "/home/out.md" }; }

describe("compile forms", () => {
  test("settled sequence is stripped", () => {
    const result = compileTarget(target("md"), [item("{<Clear instruction. ^principle>}", "settled")], baseConfig);
    expect(result.region).toContain("Clear instruction.");
    expect(result.region).not.toContain("^principle");
    expect(result.region).not.toContain("{<");
  });
  test("settled output is byte-identical to stripDocument", () => {
    const bytes = "{<Clear instruction. ^principle>}";
    const stripped = stripDocument(bytes, { documentId: "sequence.rn" as never, profile: markdownProfile });
    if (!stripped.ok) throw new Error("fixture must strip");
    expect(compileTarget(target("md"), [item(bytes, "settled")], baseConfig).region).toContain(stripped.output.trimEnd());
  });
  test("debatable sequence is verbatim", () => {
    const bytes = "{<Maybe. ^principle ^confidence[0.6]>}";
    expect(compileTarget(target("rn"), [item(bytes, "debatable")], baseConfig).region).toContain(bytes);
  });
  test("debatable provenance names ratings", () => {
    expect(compileTarget(target("rn"), [item("{<Maybe. ^confidence[0.6]>}", "debatable")], baseConfig).region).toContain("confidence 0.6");
  });
  test("md refuses debatable items", () => {
    const result = compileTarget(target("md"), [item("{<Maybe. ^confidence[0.6]>}", "debatable")], baseConfig);
    expect(result.refused).toBe(1);
    expect(result.diagnostics[0]?.class).toBe("debatable-in-md-target");
    expect(result.region).not.toContain("Maybe.");
  });
  test("md refusal diagnostic names the debatable ratings", () => {
    const result = compileTarget(target("md"), [item("{<Maybe. ^confidence[0.6]>}", "debatable")], baseConfig);
    expect(result.diagnostics[0]?.message).toContain("ratings: confidence 0.6");
  });
  test("mixed header states both counts", () => {
    const result = compileTarget(target("mixed"), [item("{<Clear.>}", "settled"), item("{<Maybe. ^confidence[0.6]>}", "debatable")], baseConfig);
    expect(result.region).toContain("1 settled, 1 debatable");
  });
  test("md plus rn writes and links a brief", () => {
    const result = compileTarget(target("md+rn"), [item("{<Clear.>}", "settled"), item("{<Maybe. ^confidence[0.6]>}", "debatable")], baseConfig);
    expect(result.brief).toContain("svrn: brief for target");
    expect(result.region).toContain("Debatable guidance (assessment below 1): /home/out.svrn.rn");
  });
  test("md plus rn has no brief when all settled", () => expect(compileTarget(target("md+rn"), [item("{<Clear.>}", "settled")], baseConfig).brief).toBeNull());
  test("rn preserves every selected sequence", () => expect(compileTarget(target("rn"), [item("{<A. ^principle>}", "settled"), item("{<B. ^confidence[0.6]>}", "debatable")], baseConfig).region).toContain("{<A. ^principle>}"));
  test("brief extension rnd is honoured", () => {
    const config = { ...baseConfig, compile: { ...baseConfig.compile, briefExtension: ".rnd" as const } };
    expect(compileTarget(target("md+rn"), [item("{<Maybe. ^confidence[0.6]>}", "debatable")], config).region).toContain("/home/out.svrn.rnd");
  });
  test("verbatim rollback reproduces the entire ADR-0041 region byte-for-byte", () => {
    const config = { ...baseConfig, propagation: { ...baseConfig.propagation, mode: "verbatim" as const } };
    const workspace = scratch("svrn-corpus-"); const path = join(workspace, "nested", "rated.rn"); const bytes = "{<Raw. ^principle ^confidence[0.6]>}";
    const result = compileTarget(target("md+rn"), [itemAt(bytes, "debatable", path)], config, workspace);
    expect(result.region).toBe(`svrn: generated from ${workspace}; edits inside this region are overwritten\n\n${bytes}\n(svrn: nested/rated.rn#b0-${Buffer.byteLength(bytes)})`);
    expect(result.brief).toBeNull();
  });
  test("rn provenance is one full corpus-relative path and span", () => {
    const workspace = scratch("svrn-corpus-"); const path = join(workspace, "nested", "guidance.rn"); const bytes = "{<Clear. ^principle>}";
    const result = compileTarget(target("rn"), [itemAt(bytes, "settled", path)], baseConfig, workspace);
    const line = result.region.split("\n").find((entry) => entry.startsWith("(svrn:"));
    expect(line).toBe(`(svrn: nested/guidance.rn#b0-${Buffer.byteLength(bytes)})`);
    expect(line?.match(/#/g)).toHaveLength(1);
    expect(line).not.toContain(workspace);
  });
  test("region header names the workspace root for a subdirectory-only corpus", () => {
    const workspace = scratch("svrn-corpus-"); const bytes = "{<Clear. ^principle>}"; const path = join(workspace, "only", "nested", "guidance.rn");
    expect(compileTarget(target("rn"), [itemAt(bytes, "settled", path)], baseConfig, workspace).region.split("\n")[0]).toBe(`svrn: generated from ${workspace}; edits inside this region are overwritten`);
  });
  test("instruction contradiction remains debatable", () => {
    const source = sourcesFromText("{<Contradiction. ^instruction ^confidence[0.4]>}", "rated.rn").sources[0]!;
    expect(classifySequence(source, new Set(["confidence"]), "unrated-or-one").kind).toBe("debatable");
  });
  test("settled output has no rag or sequence token property", () => {
    fc.assert(fc.property(fc.string({ minLength: 1 }).filter((value) => !/[{}^<>]/.test(value)), (body) => {
      const result = compileTarget(target("md"), [item(`{<${body} ^principle>}`, "settled")], baseConfig);
      return !result.region.includes("^") && !result.region.includes("{<");
    }), { numRuns: 30 });
  });
  test("compile is idempotent over its compiled prose", () => {
    const first = compileTarget(target("md"), [item("{<Clear. ^principle>}", "settled")], baseConfig);
    const second = compileTarget(target("md"), [item(`{<${first.region.trim()}>}`, "settled")], baseConfig);
    expect(second.region).toContain(first.region.trim());
  });
});
