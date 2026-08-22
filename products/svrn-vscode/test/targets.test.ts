import { describe, expect, test } from "bun:test";
import { existsSync, lstatSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { planTarget, applyTarget } from "../src/core/targets.ts";
import type { CompiledTarget } from "../src/core/compile.ts";
import type { PropagationTarget } from "../src/core/config.ts";
import { read, scratch } from "./contract-fixtures.ts";

function compiled(region = "svrn: generated\nbody", brief: string | null = null): CompiledTarget {
  return { targetId: "target", region, brief, settled: 1, debatable: brief === null ? 0 : 1, refused: 0, diagnostics: [] };
}
function target(path: string, kind: PropagationTarget["kind"] = "markdown-region", form: PropagationTarget["form"] = "md"): PropagationTarget { return { id: "target", kind, form, path }; }

describe("target planning and writes", () => {
  test("markdown target is created", () => {
    const home = scratch("svrn-home-");
    const path = join(home, "new.md");
    const plan = planTarget(target(path), compiled(), { home, projects: [] });
    expect(plan.action).toBe("create");
    expect(applyTarget(plan)).toEqual([path]);
    expect(read(path)).toContain("<!-- SVRN:BEGIN -->");
  });
  test("markdown target is updated", () => {
    const home = scratch(); const path = join(home, "existing.md"); writeFileSync(path, "handwritten\n", "utf8");
    expect(planTarget(target(path), compiled(), { home, projects: [] }).action).toBe("update");
  });
  test("unchanged markdown target is not written", () => {
    const home = scratch(); const path = join(home, "same.md");
    const first = planTarget(target(path), compiled(), { home, projects: [] }); applyTarget(first);
    const before = lstatSync(path).mtimeMs;
    const second = planTarget(target(path), compiled(), { home, projects: [] });
    expect(second.action).toBe("unchanged");
    expect(applyTarget(second)).toEqual([]);
    expect(lstatSync(path).mtimeMs).toBe(before);
  });
  test("agent existing frontmatter is preserved", () => {
    const home = scratch(); const dir = join(home, "agents"); mkdirSync(dir); const path = join(dir, "reviewer.md"); writeFileSync(path, "---\nname: reviewer\n---\nbody\n", "utf8");
    const plan = planTarget({ ...target(dir, "agent-definition", "mixed"), id: "agents" }, compiled(), { home, projects: [], agentRecords: new Map([["reviewer", { name: "reviewer" }]]) });
    expect(plan.path).toContain("reviewer.md");
  });
  test("agent file is created from a record", () => {
    const home = scratch(); const dir = join(home, "agents");
    const plan = planTarget(target(dir, "agent-definition", "mixed"), compiled(), { home, projects: [], agentRecords: new Map([["reviewer", { name: "reviewer", description: "Reviews", tools: "Read", model: "fable" }]]) });
    expect(plan.text).toContain("description: Reviews");
  });
  test("missing agent record refuses no-agent-record", () => {
    const home = scratch(); const plan = planTarget(target(join(home, "agents"), "agent-definition", "mixed"), compiled(), { home, projects: [] });
    expect(plan).toMatchObject({ action: "refused", reason: "no-agent-record" });
  });
  test("proposal inbox is content addressed and append only", () => {
    const home = scratch(); const plan = planTarget(target(join(home, "inbox"), "proposal-inbox", "rn"), compiled("{<Idea. ^to(soverain2)>}"), { home, projects: [] });
    expect(plan.path).toMatch(/--[a-f0-9]{8}\.rn$/);
    applyTarget(plan);
    expect(readFileSync(plan.path, "utf8")).toContain("Idea");
  });
  test("proposal inbox ledger makes a second run unchanged", () => {
    const home = scratch(); const definition = target(join(home, "inbox"), "proposal-inbox", "rn"); const first = planTarget(definition, compiled("{<Idea.>}"), { home, projects: [] }); applyTarget(first);
    expect(planTarget(definition, compiled("{<Idea.>}"), { home, projects: [] }).action).toBe("unchanged");
  });
  test("outside declared roots is refused", () => expect(planTarget(target("/outside/file.md"), compiled(), { home: "/home/allowed", projects: [] }).reason).toBe("outside-declared-roots"));
  test("symlink escape is refused", () => {
    const home = scratch(); const outside = scratch(); symlinkSync(outside, join(home, "escape"));
    expect(planTarget(target(join(home, "escape", "file.md")), compiled(), { home, projects: [] }).reason).toBe("symlink-escape");
  });
  test("dangling symlink is refused using lstat first", () => {
    const home = scratch(); symlinkSync(join(home, "missing"), join(home, "dangling"));
    expect(planTarget(target(join(home, "dangling")), compiled(), { home, projects: [] }).reason).toBe("dangling-symlink");
  });
  test("atomic write leaves no temporary file", () => {
    const home = scratch(); const plan = planTarget(target(join(home, "file.md")), compiled(), { home, projects: [] }); applyTarget(plan);
    expect(existsSync(`${plan.path}.svrn-tmp`)).toBe(false);
  });
  test("brief is written beside markdown target", () => {
    const home = scratch(); const path = join(home, "CLAUDE.md"); const plan = planTarget(target(path, "markdown-region", "md+rn"), compiled("clear", "svrn: brief\n{<Maybe.>}"), { home, projects: [] }); applyTarget(plan);
    expect(plan.brief?.path).toBe(join(home, "CLAUDE.svrn.rn"));
    expect(existsSync(join(home, "CLAUDE.svrn.rn"))).toBe(true);
  });
  test("emptied brief is deleted", () => {
    const home = scratch(); const path = join(home, "CLAUDE.md"); writeFileSync(join(home, "CLAUDE.svrn.rn"), "old", "utf8");
    const plan = planTarget(target(path, "markdown-region", "md+rn"), compiled("clear", null), { home, projects: [] });
    expect(plan.brief?.action).toBe("delete"); applyTarget(plan); expect(existsSync(join(home, "CLAUDE.svrn.rn"))).toBe(false);
  });
});
