/**
 * Red-phase suite for packages/harkness-run/src/landlock-subset.ts
 * Contract: specs/contracts/m3-interfaces.rn §2.1 (representability
 * validation ported from the v1 planner — reads unrestricted, creation-class
 * grants checked; the three violation kinds; admitsCreation conservative;
 * planFromUniverse subtree/listable/symlink rules; sorted outputs; planDigest
 * §1.5.4), §5.1 (templates.json descriptors), §5.3 (this task creates
 * conformance/fixtures-m3.ts — architecture.rn §4 addendum 6). Normative:
 * authority-model-1.0.md §3 (unrepresentable ⇒ rejected, never approximated).
 *
 * Single subtask: 13 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { scope, orScope, planDigest as corePlanDigest } from "@soverain/harkness-core";
import * as FIX from "../../../conformance/fixtures-m3.ts";
import * as M from "../src/landlock-subset.ts";

interface TemplateFixture {
  readonly templates: Record<
    string,
    {
      readonly atoms: readonly { noun: string; guidance: string; operations: readonly string[]; resources: unknown }[];
      readonly andNeutral: boolean;
      readonly expect: { readonly representable: boolean; readonly violationKinds: readonly string[] };
    }
  >;
}

const fixtureUrl = (name: string): URL => {
  const value = (FIX as Record<string, unknown>)[name];
  if (!(value instanceof URL)) throw new Error(`fixtures-m3.ts does not export URL ${name}`);
  return value;
};

const templates = (): TemplateFixture =>
  JSON.parse(readFileSync(fileURLToPath(fixtureUrl("HARKNESS_TEMPLATES")), "utf8")) as TemplateFixture;

function buildPaper(name: string): unknown {
  const spec = templates().templates[name];
  if (spec === undefined) throw new Error(`no template fixture named ${name}`);
  const scopes = spec.atoms.map((atom) => scope(atom as never));
  const folded = scopes.reduce((left, right) => orScope(left, right));
  return (folded as { paper: unknown }).paper;
}

const rule = (value: unknown) => value as never;

describe("fixtures-m3.ts (§5.3 — created by this task)", () => {
  test("exports the three harkness fixture URLs and each names an existing file", () => {
    for (const name of ["HARKNESS_WORKSPACE_SKELETON", "HARKNESS_TEMPLATES", "HARKNESS_DECISION_TABLE"]) {
      expect(existsSync(fileURLToPath(fixtureUrl(name)))).toBe(true);
    }
  });
});

describe("glob analysis — syntactic, kernel glob-v1 vocabulary (§2.1, §6.2)", () => {
  test("globHasWildcard detects * and ?", () => {
    expect(M.globHasWildcard("src/**")).toBe(true);
    expect(M.globHasWildcard("fixture?.txt")).toBe(true);
    expect(M.globHasWildcard("src/app.ts")).toBe(false);
  });

  test("isSubtreeGlob admits ** and wildcard-free-prefix/**, nothing else", () => {
    expect(M.isSubtreeGlob("**")).toBe(true);
    expect(M.isSubtreeGlob("src/**")).toBe(true);
    expect(M.isSubtreeGlob("a/b/**")).toBe(true);
    expect(M.isSubtreeGlob("src/**/*.ts")).toBe(false);
    expect(M.isSubtreeGlob("src/*")).toBe(false);
    expect(M.isSubtreeGlob("a*/**")).toBe(false);
  });
});

describe("admitsCreation — conservative, syntactic, deterministic (§2.1.2)", () => {
  test("only an operation conjunct disjoint from the creation class refuses", () => {
    expect(
      M.admitsCreation(
        rule({ op: "all", rules: [{ op: "eq", field: "operation", value: "fs.read" }, { op: "prefix", field: "resource", value: "src/" }] }),
      ),
    ).toBe(false);
    expect(
      M.admitsCreation(
        rule({
          op: "all",
          rules: [{ op: "in", field: "operation", values: new Set(["fs.read", "fs.list"]) }, { op: "prefix", field: "resource", value: "src/" }],
        }),
      ),
    ).toBe(false);
  });

  test("creation operations, and any rule in doubt, admit (fail closed into the write rules)", () => {
    expect(
      M.admitsCreation(rule({ op: "all", rules: [{ op: "eq", field: "operation", value: "fs.write" }] })),
    ).toBe(true);
    expect(M.admitsCreation(rule({ op: "prefix", field: "resource", value: "src/" }))).toBe(true);
    expect(M.admitsCreation(rule({ op: "always" }))).toBe(true);
  });
});

describe("validateRepresentable over the §5.1 template descriptors", () => {
  test("read-src and builder are representable", () => {
    for (const name of ["read-src", "builder"]) {
      const report = M.validateRepresentable(buildPaper(name) as never);
      expect(report.ok).toBe(true);
      expect(report.violations).toEqual([] as never);
    }
  });

  test("ext-write violates as unsupported-extension-write, carrying the glob", () => {
    const report = M.validateRepresentable(buildPaper("ext-write") as never);
    expect(report.ok).toBe(false);
    expect(report.violations.length).toBe(1);
    expect(report.violations[0]!.kind).toBe("unsupported-extension-write");
    expect(report.violations[0]!.noun).toBe("ext-write");
    expect(report.violations[0]!.glob).toBe("src/**/*.ts");
  });

  test("pattern-write violates as unsupported-pattern-write", () => {
    const report = M.validateRepresentable(buildPaper("pattern-write") as never);
    expect(report.ok).toBe(false);
    expect(report.violations[0]!.kind).toBe("unsupported-pattern-write");
  });

  test("not over a resource predicate in a write-admitting atom violates as unsupported-resource-predicate-write", () => {
    const report = M.validateRepresentable(buildPaper("not-write") as never);
    expect(report.ok).toBe(false);
    expect(report.violations[0]!.kind).toBe("unsupported-resource-predicate-write");
  });

  test("reads are unrestricted: a read-only extension glob is representable (v1 rationale)", () => {
    const readOnly = scope({
      noun: "read-docs",
      guidance: "Read markdown anywhere.",
      operations: ["fs.read"],
      resources: rule({ op: "glob", field: "resource", pattern: "**/*.md" }),
    });
    const report = M.validateRepresentable((readOnly as { paper: unknown }).paper as never);
    expect(report.ok).toBe(true);
  });
});

describe("planFromUniverse — the ported v1 planner rules (§2.1.4)", () => {
  const universe = {
    entries: [
      { path: "docs", kind: "directory" },
      { path: "docs/readme.md", kind: "file" },
      { path: "secrets", kind: "directory" },
      { path: "secrets/key.txt", kind: "file" },
      { path: "src", kind: "directory" },
      { path: "src/app.ts", kind: "file" },
      { path: "src/lib", kind: "directory" },
      { path: "src/lib/util.ts", kind: "file" },
    ],
    deniedSymlinks: ["link-to-secret"],
  } as const;

  test("builder: per-file highest admitted access, write subtrees, listable dirs, denied symlinks — all sorted", () => {
    const plan = M.planFromUniverse(buildPaper("builder") as never, universe as never);
    expect(plan.decisions).toEqual([
      { path: "docs/readme.md", access: "read" },
      { path: "secrets/key.txt", access: "read" },
      { path: "src/app.ts", access: "write" },
      { path: "src/lib/util.ts", access: "write" },
    ] as never);
    expect(plan.writeSubtrees).toEqual(["src", "src/lib"]);
    expect(plan.listableDirs).toEqual(["docs", "secrets", "src", "src/lib"]);
    expect(plan.deniedSymlinks).toEqual(["link-to-secret"]);
  });

  test("read-src: no write subtrees; only src directories are listable — listing leaks no hidden name", () => {
    const plan = M.planFromUniverse(buildPaper("read-src") as never, universe as never);
    expect(plan.writeSubtrees).toEqual([] as never);
    expect(plan.listableDirs).toEqual(["src", "src/lib"]);
    expect(plan.decisions.find((d) => d.path === "secrets/key.txt")!.access).toBe("none");
    expect(plan.decisions.find((d) => d.path === "src/app.ts")!.access).toBe("read");
  });

  test("planDigest is deterministic 64-hex over the canonical plan JSON (§1.5.4)", () => {
    const a = M.planFromUniverse(buildPaper("builder") as never, universe as never);
    const b = M.planFromUniverse(buildPaper("builder") as never, universe as never);
    expect(a.planDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(a.planDigest).toBe(b.planDigest);
    const c = M.planFromUniverse(buildPaper("read-src") as never, universe as never);
    expect(c.planDigest).not.toBe(a.planDigest);
  });

  // Cross-package agreement (t3 repair,
  // design-questions/t3-does-the-visa-carry-its-world.rn): harkness-core's
  // exported `planDigest` recomputes ground()'s local fail-closed check, and
  // it must reproduce THIS module's own `planFromUniverse(...).planDigest`
  // exactly, for a real universe — otherwise a correct broker's grant would
  // be denied by ground() as if it were lying. Lives here, in a harkness-RUN
  // test, specifically because harkness-core must not depend on harkness-run
  // (core cannot import `planFromUniverse` to test this itself).
  test("harkness-core's planDigest agrees byte-for-byte with harkness-run's planFromUniverse(...).planDigest", () => {
    const plan = M.planFromUniverse(buildPaper("builder") as never, universe as never);
    const recomputed = corePlanDigest({
      decisions: plan.decisions,
      writeSubtrees: plan.writeSubtrees,
      listableDirs: plan.listableDirs,
      deniedSymlinks: plan.deniedSymlinks,
    });
    expect(recomputed).toBe(plan.planDigest);

    // And for a second template/universe pairing, so the agreement is not an
    // artifact of one all-empty or trivial case.
    const readSrcPlan = M.planFromUniverse(buildPaper("read-src") as never, universe as never);
    const readSrcRecomputed = corePlanDigest({
      decisions: readSrcPlan.decisions,
      writeSubtrees: readSrcPlan.writeSubtrees,
      listableDirs: readSrcPlan.listableDirs,
      deniedSymlinks: readSrcPlan.deniedSymlinks,
    });
    expect(readSrcRecomputed).toBe(readSrcPlan.planDigest);
  });
});
