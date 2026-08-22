import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { planTarget, applyTarget } from "../src/core/targets.ts";
import { compileTarget } from "../src/core/compile.ts";
import type { CompiledTarget } from "../src/core/compile.ts";
import { DEFAULT_CONFIG, parseConfig, type PropagationTarget } from "../src/core/config.ts";
import { planPropagation } from "../src/core/propagate.ts";
import { sourcesFromText } from "../src/core/sources.ts";
import { put, read, scratch } from "./contract-fixtures.ts";

function compiled(region = "svrn: generated\nbody", brief: string | null = null): CompiledTarget {
  return { targetId: "target", region, brief, settled: 1, debatable: brief === null ? 0 : 1, refused: 0, diagnostics: [] };
}
function target(path: string, kind: PropagationTarget["kind"] = "markdown-region", form: PropagationTarget["form"] = "md"): PropagationTarget { return { id: "target", kind, form, path }; }
function inboxCompilation(root: string, bytes: string): CompiledTarget {
  const source = sourcesFromText(bytes, join(root, "beliefs.rn")).sources[0]!;
  const config = parseConfig(DEFAULT_CONFIG, root).config!;
  return compileTarget({ id: "soverain2", kind: "proposal-inbox", form: "rn", path: join(root, "inbox") }, [{ item: { ...source, targetId: "soverain2" }, classification: { kind: "settled", ratings: {}, diagnostics: [] } }], config, root);
}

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
  test("agent existing frontmatter is preserved byte-for-byte", () => {
    const home = scratch(); const dir = join(home, "agents"); mkdirSync(dir); const path = join(dir, "reviewer.md"); writeFileSync(path, "---\nname: reviewer\n---\nbody\n", "utf8");
    const plan = planTarget({ ...target(dir, "agent-definition", "mixed"), id: "agents/reviewer" }, compiled(), { home, projects: [], agentRecords: new Map([["reviewer", { name: "reviewer" }]]) });
    applyTarget(plan);
    expect(read(path)).toBe("---\nname: reviewer\n---\nbody\n\n<!-- SVRN:BEGIN -->\nsvrn: generated\nbody\n<!-- SVRN:END -->\n");
  });
  test("existing agent file without a record updates in place", () => {
    const home = scratch(); const dir = join(home, "agents"); mkdirSync(dir); const path = join(dir, "reviewer.md"); writeFileSync(path, "---\nname: reviewer\n---\nkept\n", "utf8");
    const plan = planTarget({ ...target(dir, "agent-definition", "mixed"), id: "agents/reviewer" }, compiled(), { home, projects: [], agentRecords: new Map() });
    expect(plan).toMatchObject({ path, action: "update" });
    applyTarget(plan);
    expect(read(path)).toBe("---\nname: reviewer\n---\nkept\n\n<!-- SVRN:BEGIN -->\nsvrn: generated\nbody\n<!-- SVRN:END -->\n");
  });
  test("agent file is created from a record", () => {
    const home = scratch(); const dir = join(home, "agents");
    const plan = planTarget({ ...target(dir, "agent-definition", "mixed"), id: "agents/reviewer" }, compiled(), { home, projects: [], agentRecords: new Map([["reviewer", { name: "reviewer", description: "Reviews", tools: "Read", model: "fable" }]]) });
    expect(plan.text).toContain("description: Reviews");
  });
  test("missing agent record refuses no-agent-record", () => {
    const home = scratch(); const plan = planTarget({ ...target(join(home, "agents"), "agent-definition", "mixed"), id: "agents/reviewer" }, compiled(), { home, projects: [] });
    expect(plan).toMatchObject({ action: "refused", reason: "no-agent-record" });
  });
  test("inbox file is named stem--sequenceId--hash8", () => {
    const home = scratch(); const bytes = "{<Idea. ^to(soverain2)>}"; const plan = planTarget(target(join(home, "inbox"), "proposal-inbox", "rn"), inboxCompilation(home, bytes), { home, projects: [] });
    const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 8);
    expect(basename(plan.path)).toBe(`beliefs--b0-${Buffer.byteLength(bytes)}--${hash}.rn`);
  });
  test("inbox file holds the sequence verbatim plus provenance and no region header", () => {
    const home = scratch(); const bytes = "{<Idea. ^to(soverain2)>}"; const plan = planTarget(target(join(home, "inbox"), "proposal-inbox", "rn"), inboxCompilation(home, bytes), { home, projects: [] });
    applyTarget(plan);
    expect(readFileSync(plan.path, "utf8")).toBe(`${bytes}\n(svrn: beliefs.rn#b0-${Buffer.byteLength(bytes)})\n`);
  });
  test("inbox ledger file exists and maps hash to file", () => {
    const home = scratch(); const bytes = "{<Idea. ^to(soverain2)>}"; const definition = target(join(home, "inbox"), "proposal-inbox", "rn"); const plan = planTarget(definition, inboxCompilation(home, bytes), { home, projects: [] });
    applyTarget(plan);
    const hash = createHash("sha256").update(bytes).digest("hex");
    expect(JSON.parse(readFileSync(join(home, "inbox", ".svrn-inbox-ledger.json"), "utf8"))).toEqual({ [hash]: basename(plan.path) });
  });
  test("proposal inbox ledger makes a second run unchanged", () => {
    const home = scratch(); const bytes = "{<Idea. ^to(soverain2)>}"; const definition = target(join(home, "inbox"), "proposal-inbox", "rn"); const first = planTarget(definition, inboxCompilation(home, bytes), { home, projects: [] }); applyTarget(first);
    const ledger = readFileSync(join(home, "inbox", ".svrn-inbox-ledger.json"), "utf8");
    const second = planTarget(definition, inboxCompilation(home, bytes), { home, projects: [] });
    expect(second.action).toBe("unchanged"); expect(applyTarget(second)).toEqual([]); expect(readFileSync(join(home, "inbox", ".svrn-inbox-ledger.json"), "utf8")).toBe(ledger);
  });
  test("zero-address agent target outside roots is refused", () => {
    const root = scratch(); const home = scratch(); put(root, "svrn/config.rn", DEFAULT_CONFIG.replace("path: ~/.claude/agents", "path: /var/root/agents").replaceAll("~", home)); put(root, "renown-registry.json", "{}\n");
    expect(planPropagation({ workspace: root, home }).targets.find((entry) => entry.id === "claude-agents")).toMatchObject({ action: "refused", reason: "outside-declared-roots" });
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
