/**
 * Red-phase suite for conformance/harkness/grounding-contract.ts
 * Contract: specs/contracts/m3-interfaces.rn §5.2 grounding-contract rows —
 * (a) the exact string identity chain; (b) the fail-closed decision table over
 * the skeleton workspace; (c) state machine: no authority without ground(),
 * deep-frozen manifests, complete audits; (d) advisory stamping + CLI banner;
 * (e) HK006 representability rejections and byte-stable planDigest — and §5.1
 * fixtures via conformance/fixtures-m3.ts. Normative:
 * harkness-grounding-1.0.md amendment 1 (byte-contractual string),
 * authority-model-1.0.md §2–§4, §6.
 *
 * Module surface under test (implemented by this task):
 *   materializeSkeleton(): { root: string } — builds the workspace-skeleton
 *     fixture (files, dirs, one symlink) in a temp dir.
 *   buildTemplate(name: string): ScopeTemplate — templates.json descriptors:
 *     scope() per atom folded with orScope; andNeutral composes neutralScope.
 *   checkExactString(): string | null
 *   checkDecisionTable(): string | null
 *   checkStateMachine(): string | null
 *   checkAdvisoryLabeling(): string | null
 *   checkRepresentability(): string | null
 * Checkers return null when the pin holds, else a counterexample string.
 *
 * Single subtask: 9 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import * as G from "./grounding-contract.ts";
import * as FIX from "../fixtures-m3.ts";
import { UNGROUNDED_SCOPE_ERROR, templateAllows, matches } from "../../packages/harkness-core/src/index.ts";

const EXACT =
  "scope is an ungrounded policy template; call `ground()` with an authenticated workspace";

const fn = (name: string) => {
  const value = (G as Record<string, unknown>)[name];
  if (typeof value !== "function") throw new Error(`grounding-contract.ts does not export ${name}()`);
  return value as (...args: never[]) => unknown;
};

describe("fixture wiring (§5.1)", () => {
  test("fixtures-m3.ts names the three pre-committed harkness fixtures", () => {
    for (const name of ["HARKNESS_WORKSPACE_SKELETON", "HARKNESS_TEMPLATES", "HARKNESS_DECISION_TABLE"]) {
      const url = (FIX as Record<string, unknown>)[name];
      expect(url instanceof URL).toBe(true);
      expect(existsSync(fileURLToPath(url as URL))).toBe(true);
    }
  });

  test("materializeSkeleton builds the fixture workspace with its symlink", () => {
    const { root } = (fn("materializeSkeleton") as () => { root: string })();
    expect(existsSync(join(root, "src", "app.ts"))).toBe(true);
    expect(existsSync(join(root, "secrets", "key.txt"))).toBe(true);
    expect(lstatSync(join(root, "link-to-secret")).isSymbolicLink()).toBe(true);
  });

  test("buildTemplate folds the templates.json descriptors into working templates", () => {
    const build = fn("buildTemplate") as (name: string) => unknown;
    const readSrc = build("read-src");
    expect(matches(readSrc as never, { operation: "fs.read", resource: "src/app.ts" })).toBe(true);
    expect(matches(readSrc as never, { operation: "fs.write", resource: "src/app.ts" })).toBe(false);
    const decisionTable = JSON.parse(readFileSync(fileURLToPath((FIX as Record<string, unknown>)["HARKNESS_DECISION_TABLE"] as URL), "utf8")) as {
      rows: readonly { template: string }[];
    };
    for (const row of decisionTable.rows) expect(() => build(row.template)).not.toThrow();
  });
});

describe("(a) the exact string (amendment 1 — compared ===)", () => {
  test("the exported constant, the template throw, and the frozen literal are one string", () => {
    expect(UNGROUNDED_SCOPE_ERROR).toBe(EXACT);
    const build = fn("buildTemplate") as (name: string) => unknown;
    let message: string | null = null;
    try {
      templateAllows(build("read-src") as never);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toBe(EXACT);
    expect(fn("checkExactString")()).toBeNull();
  });
});

describe("(b) the fail-closed decision table (§5.1, authority-model §4.1)", () => {
  test("every decision-table.json row holds against the grounded skeleton", () => {
    expect(fn("checkDecisionTable")()).toBeNull();
  });
});

describe("(c) the state machine (authority-model §2)", () => {
  test("no API path yields authority without ground(); manifests are deep-frozen; audits are complete", () => {
    expect(fn("checkStateMachine")()).toBeNull();
  });
});

describe("(d) advisory labeling (authority-model §3)", () => {
  test("every decision is stamped advisory and the CLI banner is present", () => {
    expect(fn("checkAdvisoryLabeling")()).toBeNull();
  });
});

describe("(e) representability (authority-model §3, m3 §2.1)", () => {
  test("the three unrepresentable templates reject HK006; representable ones ground byte-stably", () => {
    expect(fn("checkRepresentability")()).toBeNull();
  });

  test("the templates.json expectations drive the checker: kinds match the fixture", () => {
    const fixture = JSON.parse(readFileSync(fileURLToPath((FIX as Record<string, unknown>)["HARKNESS_TEMPLATES"] as URL), "utf8")) as {
      templates: Record<string, { expect: { representable: boolean; violationKinds: readonly string[] } }>;
    };
    const names = Object.keys(fixture.templates);
    expect(names).toContain("ext-write");
    expect(names).toContain("pattern-write");
    expect(names).toContain("not-write");
    expect(fixture.templates["ext-write"]!.expect.violationKinds).toEqual(["unsupported-extension-write"]);
  });
});
