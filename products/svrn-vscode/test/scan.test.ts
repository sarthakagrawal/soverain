import { describe, expect, test } from "bun:test";
import { mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createRnd } from "../../../packages/renown-rnd/src/index.ts";
import { scanDecisions } from "../src/core/scan.ts";
import { scanSources } from "../src/core/sources.ts";
import { RECORD, put, scratch } from "./contract-fixtures.ts";

describe("workspace and project scanning", () => {
  test("exclusion set is honoured", () => {
    const root = scratch("svrn-scan-");
    put(root, "visible.rn", RECORD);
    for (const dir of [".git", ".renown", ".bshown", "node_modules", "legacy.rnd"]) put(root, `${dir}/hidden.rn`, RECORD.replace("choose-cache", dir.replaceAll(".", "x")));
    expect(scanDecisions(root).records.map((record) => record.path)).toEqual([join(root, "visible.rn")]);
  });
  test("projects read only direct design-questions rn files", () => {
    const workspace = scratch("svrn-workspace-");
    const project = scratch("svrn-project-");
    put(project, "design-questions/one.rn", RECORD);
    put(project, "design-questions/nested/two.rn", RECORD.replace("choose-cache", "nested"));
    put(project, "elsewhere.rn", RECORD.replace("choose-cache", "elsewhere"));
    expect(scanDecisions(workspace, [project]).records.map((record) => record.id)).toEqual(["choose-cache"]);
  });
  test("queue order is status kind path offset", () => {
    const root = scratch("svrn-order-");
    put(root, "z.rn", RECORD.replace("choose-cache", "z-choice"));
    put(root, "a.rn", RECORD.replace("choose-cache", "a-choice"));
    expect(scanDecisions(root).records.map((record) => record.id)).toEqual(["a-choice", "z-choice"]);
  });
  test("empty corpus returns no records", () => {
    expect(scanDecisions(scratch("svrn-empty-")).records).toEqual([]);
  });
  test("nonexistent project is diagnostic not throw", () => {
    expect(scanDecisions(scratch(), ["/definitely/not/a/project"]).diagnostics[0]?.class).toBe("missing-project");
  });
  test("project without design-questions is empty without diagnostic", () => {
    const result = scanDecisions(scratch(), [scratch("svrn-project-empty-")]);
    expect(result.records).toEqual([]);
    expect(result.diagnostics).toEqual([]);
  });
  test("rnd parts are skipped when their manifest is projected", () => {
    const root = scratch("svrn-parts-");
    put(root, "note.rnd.parts/head.rn", "{<head ^principle>}");
    put(root, "note.rnd", "MALFORMED");
    const scan = scanSources(root);
    expect(scan.sources.some((source) => source.documentPath.endsWith("head.rn"))).toBe(false);
  });
  test("symlinked file is skipped", () => {
    const root = scratch("svrn-symlink-");
    const outside = put(scratch("svrn-outside-"), "outside.rn", RECORD);
    mkdirSync(root, { recursive: true });
    symlinkSync(outside, join(root, "linked.rn"));
    expect(scanDecisions(root).records).toEqual([]);
  });
  test("unreadable rnd is a diagnostic", () => {
    const root = scratch("svrn-rnd-bad-");
    put(root, "bad.rnd", "MALFORMED");
    expect(scanSources(root).diagnostics.map((diagnostic) => diagnostic.class)).toContain("rnd-unreadable");
  });
  test("rnd projection is scanned once with member provenance", () => {
    const root = scratch("svrn-rnd-");
    const git = (...args: string[]) => {
      const result = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
      if (result.status !== 0) throw new Error(result.stderr);
    };
    git("init", "-q"); git("config", "user.name", "Test Author"); git("config", "user.email", "test@example.test");
    put(root, "renown-registry.json", "{\"schemaVersion\":\"renown/registry@2\",\"dimensions\":{},\"tags\":{}}\n");
    git("add", "renown-registry.json"); git("commit", "-qm", "baseline");
    const created = createRnd(join(root, "guidance.rnd"), "Guidance", ["{<Projected. ^principle>}\n"], () => "11111111-1111-4111-8111-111111111111");
    if (!created.ok) throw new Error(created.message);
    const result = scanSources(root);
    const projected = result.sources.find((source) => source.documentPath.endsWith("guidance.rnd"));
    expect(projected?.bytes).toBe("{<Projected. ^principle>}");
    expect(projected?.projection?.sequenceId).toBe("11111111-1111-4111-8111-111111111111");
    expect(projected?.projection?.currentPath).toContain("guidance.rnd.parts");
    expect(result.sources.some((source) => source.documentPath.includes("guidance.rnd.parts"))).toBe(false);
  });
  test("two thousand file scan stays below one second", () => {
    const root = scratch("svrn-scale-");
    for (let index = 0; index < 2_000; index += 1) put(root, `files/${String(index).padStart(4, "0")}.rn`, "plain text\n");
    const start = performance.now();
    const result = scanSources(root);
    expect(result.files).toBe(2_000);
    expect(performance.now() - start).toBeLessThan(1_000);
  });
});
