import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  collectPlans,
  generateViewer,
  parseRecords,
  renderHtml,
  validatePlanSet,
  validateRenownFile,
  type PlanDocument,
} from "./build-viewer.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "..");
const temporary: string[] = [];

afterEach(() => {
  for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true });
});

function scratch(): string {
  const path = mkdtempSync(join(tmpdir(), "soverain-plan-viewer-"));
  temporary.push(path);
  return path;
}

function source(options: {
  id?: string;
  title?: string;
  isDefault?: boolean;
  close?: string;
  tail?: string;
} = {}): string {
  return [
    "#!renown/1.1",
    "# " + (options.title ?? "Fixture plan"),
    "",
    "{<record: plan",
    "schema: soverain/plan@1",
    "id: " + (options.id ?? "fixture-plan"),
    "title: " + (options.title ?? "Fixture plan"),
    "status: fixture",
    ...(options.isDefault ? ["viewer-default: true"] : []),
    options.close ?? "^plan ^status>}",
    "",
    options.tail ?? "",
  ].join("\n");
}

function document(sourceBytes: string, path = "plans/fixture.rn"): PlanDocument {
  const records = parseRecords(sourceBytes, path);
  const plan = records.find((record) => record.type === "plan");
  if (plan === undefined) throw new Error("fixture has no plan record");
  return {
    path,
    absolutePath: join(REPO_ROOT, path),
    source: sourceBytes,
    title: plan.fields.title ?? path,
    id: plan.fields.id ?? path,
    isDefault: plan.fields["viewer-default"] === "true",
    plan,
    records,
  };
}

function write(root: string, relativePath: string, bytes: string): string {
  const path = join(root, relativePath);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes, "utf8");
  return path;
}

describe("plans/build-viewer record parsing", () => {
  test("parses a decorated sequence close and joins continuation lines", () => {
    const bytes = [
      "#!renown/1.1",
      "{<record: plan",
      "schema: soverain/plan@1",
      "id: decorated",
      "title: A title that",
      "  continues deterministically",
      "^plan ^status ^viewer>}",
      "",
    ].join("\n");
    const [record] = parseRecords(bytes, "decorated.rn");
    expect(record?.type).toBe("plan");
    expect(record?.fields.title).toBe("A title that continues deterministically");
    expect(record?.rags).toEqual(["plan", "status", "viewer"]);
  });

  test("ignores a fenced example that only quotes the plan schema", () => {
    const bytes = [
      "#!renown/1.1",
      "# Format note",
      "",
      "```text",
      "{<record: plan",
      "schema: soverain/plan@1",
      "^plan>}",
      "```",
      "",
      "{<record: format",
      "schema: soverain/format@1",
      "^format>}",
      "",
    ].join("\n");
    expect(parseRecords(bytes, "format.rn").map((record) => record.type)).toEqual(["format"]);
  });
});

describe("plans/build-viewer collection", () => {
  test("recursively selects only plan-schema files in deterministic path order and validates each", () => {
    const root = scratch();
    const plansDir = join(root, "plans");
    write(root, "plans/z.rn", source({ id: "z" }));
    write(root, "plans/nested/a.rn", source({ id: "a" }));
    write(root, "plans/note.rn", "#!renown/1.1\n{<record: note\nid: note\n^note>}\n");
    const validated: string[] = [];
    const plans = collectPlans(plansDir, {
      repoRoot: root,
      validate(path) {
        validated.push(path);
      },
    });
    expect(plans.map((plan) => plan.path)).toEqual(["plans/nested/a.rn", "plans/z.rn"]);
    expect(validated.map((path) => path.slice(root.length + 1))).toEqual([
      "plans/nested/a.rn",
      "plans/z.rn",
    ]);
  });

  test("the real synthesis is the only default among the validated plans", () => {
    const plans = collectPlans(HERE, { repoRoot: REPO_ROOT });
    // Unpinned on purpose: the corpus grows, and the law this test exists for is
    // the single default below, not the census. Twelve was the count on 2026-09-02.
    expect(plans.length).toBeGreaterThanOrEqual(12);
    expect(plans.filter((plan) => plan.isDefault).map((plan) => plan.path)).toEqual([
      "plans/PLAN_soverain2-state-to-target_20260902.rn",
    ]);
  });

  test("the repository Renown CLI accepts a standalone valid fixture", () => {
    const root = scratch();
    const path = write(root, "fixture.rn", source());
    expect(() => validateRenownFile(path, REPO_ROOT)).not.toThrow();
  });
});

describe("plans/build-viewer validation", () => {
  test("rejects duplicate record ids within a plan", () => {
    const tail = [
      "{<record: task",
      "id: repeated",
      "depends-on: none",
      "^task>}",
      "",
      "{<record: evidence",
      "id: repeated",
      "^evidence>}",
      "",
    ].join("\n");
    expect(() => validatePlanSet([document(source({ tail }))])).toThrow(/duplicate record id repeated/);
  });

  test("rejects more than one viewer default", () => {
    const one = document(source({ id: "one", isDefault: true }), "plans/one.rn");
    const two = document(source({ id: "two", isDefault: true }), "plans/two.rn");
    expect(() => validatePlanSet([one, two])).toThrow(/multiple viewer defaults/);
  });

  test("rejects a dependency cycle with its path", () => {
    const tail = [
      "{<record: task",
      "id: A",
      "depends-on: B",
      "^task>}",
      "",
      "{<record: task",
      "id: B",
      "depends-on: C",
      "^task>}",
      "",
      "{<record: task",
      "id: C",
      "depends-on: A",
      "^task>}",
      "",
    ].join("\n");
    expect(() => validatePlanSet([document(source({ tail }))])).toThrow(/A -> B -> C -> A|A -> C -> B -> A/);
  });

  test("rejects a case-insensitive script-close payload", () => {
    const unsafe = source({ title: "Unsafe <\/ScRiPt payload" });
    expect(() => renderHtml([document(unsafe)])).toThrow(/script/i);
  });
});

describe("plans/build-viewer HTML", () => {
  test("embeds source bytes verbatim in inert text-renown blocks", () => {
    const bytes = source({ title: "Verbatim & <angle> plan" });
    const html = renderHtml([document(bytes)]);
    const match = /<script type="text\/renown"[^>]*>([\s\S]*?)<\/script>/.exec(html);
    expect(match?.[1]).toBe(bytes);
    expect(html).toContain('type="text/renown"');
  });

  test("sort order and rendering are byte-deterministic", () => {
    const root = scratch();
    const plansDir = join(root, "plans");
    write(root, "plans/b.rn", source({ id: "b" }));
    write(root, "plans/a.rn", source({ id: "a", isDefault: true }));
    const plans = collectPlans(plansDir, { repoRoot: root, validate() {} });
    const first = renderHtml(plans);
    const second = renderHtml(plans);
    expect(second).toBe(first);
    expect(first.indexOf('data-path="plans/a.rn"')).toBeLessThan(first.indexOf('data-path="plans/b.rn"'));
  });

  test("inline runtime JavaScript is syntactically valid", () => {
    const html = renderHtml([document(source())]);
    const match = /<script id="viewer-runtime">\n([\s\S]*?)\n<\/script>/.exec(html);
    expect(match).not.toBeNull();
    expect(() => new Function(match?.[1] ?? "")).not.toThrow();
  });

  test("contains no external resource request and includes offline interaction seams", () => {
    const html = renderHtml([document(source())]);
    expect(html).not.toMatch(/(?:src|href)=["']https?:/i);
    expect(html).not.toMatch(/@import\s+url|fetch\s*\(|XMLHttpRequest/i);
    expect(html).toContain('id="file-input"');
    expect(html).toContain('data-view="roadmap"');
    expect(html).toContain('["task-deps","Has dependencies"]');
    expect(html).toContain('["task-protected","Protected / human authority"]');
    expect(html).toContain("localStorage.setItem");
    expect(html).toContain("prefers-reduced-motion:reduce");
  });

  test("file generation is byte-identical across output paths", () => {
    const root = scratch();
    const plansDir = join(root, "plans");
    write(root, "plans/fixture.rn", source({ isDefault: true }));
    const firstPath = join(root, "first.html");
    const secondPath = join(root, "second.html");
    const options = { plansDir, repoRoot: root, validate() {} };
    generateViewer({ ...options, outputPath: firstPath });
    generateViewer({ ...options, outputPath: secondPath });
    expect(readFileSync(secondPath, "utf8")).toBe(readFileSync(firstPath, "utf8"));
  });

  test("checked-in viewer is a byte-exact regeneration of the real corpus", () => {
    const plans = collectPlans(HERE, { repoRoot: REPO_ROOT });
    expect(renderHtml(plans)).toBe(readFileSync(join(HERE, "viewer.html"), "utf8"));
  });
});

describe("plans/build-viewer close records", () => {
  test("one plan-close under the plan's id is the convention; a second is still a duplicate", () => {
    const close = (): string =>
      ["{<record: plan-close", "id: p", "^plan-close>}", ""].join("\n");
    const one = document(source({ id: "p", tail: close() }), "plans/p.rn");
    expect(() => validatePlanSet([one])).not.toThrow();
    const two = document(source({ id: "p", tail: close() + close() }), "plans/p.rn");
    expect(() => validatePlanSet([two])).toThrow(/duplicate record id p/);
  });
});
