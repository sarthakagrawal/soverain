/**
 * Red-phase suite for conformance/writ/desk-invariants.ts
 * Contract: specs/contracts/m4-interfaces.rn §8.2 (snapshot determinism as a
 * fast-check property over generated small repos; membership matches
 * matchGlobV1 ground truth; desks-never-grant export sweep; message
 * round-trip; cross-repo atomicity-by-preflight; this task owns
 * checkpoints/m4-demo.sh and conformance/node-smoke-m4.mjs). Normative:
 * authority-model-1.0.md §7 (snapshot consistency; typed lifting only —
 * the lift lives in soverain-lifts, M6), products-1.0.md (writ row).
 *
 * Module surface under test (implemented by this task):
 *   arbDeskRepoSpec: fc.Arbitrary<unknown> — generated small repo contents +
 *     desk patterns (shape is module-private; checkers consume it).
 *   checkSnapshotDeterminism(spec): string | null — same tree twice (fresh
 *     clocks, rebuilt history) ⇒ equal digest; one governed byte ⇒ different.
 *   checkMembershipGroundTruth(spec): string | null — members equal the
 *     matchGlobV1 selection over the committed tree.
 *   checkDeskNeverGrants(): string | null — root exports match the m4
 *     contract with no authority vocabulary; no harkness dependency/import.
 *   checkMessageRoundTrip(): string | null;
 *   checkCrossRepoAtomicity(): string | null — dirty ⇒ zero commits;
 *     stale ⇒ failed + skipped with the earlier repo committed.
 * Checkers return null when the invariant holds, else a counterexample.
 *
 * Single subtask: 10 tests must pass.
 */
import { describe, test, expect } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import * as W from "./desk-invariants.ts";

const DEMO = fileURLToPath(new URL("../../checkpoints/m4-demo.sh", import.meta.url));
const SMOKE = fileURLToPath(new URL("../node-smoke-m4.mjs", import.meta.url));
const FC = { numRuns: 10, seed: 20260727 }; // git-backed generators stay small

const fn = (name: string) => {
  const value = (W as Record<string, unknown>)[name];
  if (typeof value !== "function") throw new Error(`desk-invariants.ts does not export ${name}()`);
  return value as (...args: never[]) => string | null;
};
const arbSpec = (): fc.Arbitrary<unknown> => {
  const value = (W as Record<string, unknown>)["arbDeskRepoSpec"];
  if (value === undefined) throw new Error("desk-invariants.ts does not export arbDeskRepoSpec");
  return value as fc.Arbitrary<unknown>;
};

describe("module wiring", () => {
  test("exports the generator and the five checkers", () => {
    expect((W as Record<string, unknown>)["arbDeskRepoSpec"]).toBeDefined();
    for (const name of [
      "checkSnapshotDeterminism",
      "checkMembershipGroundTruth",
      "checkDeskNeverGrants",
      "checkMessageRoundTrip",
      "checkCrossRepoAtomicity",
    ]) {
      expect(typeof (W as Record<string, unknown>)[name]).toBe("function");
    }
  });
});

describe("snapshot determinism (§8.2 — the M4 acceptance criterion)", () => {
  test("same tree ⇒ same digest; one governed byte ⇒ different digest (fast-check)", () => {
    const check = fn("checkSnapshotDeterminism") as (spec: unknown) => string | null;
    fc.assert(
      fc.property(arbSpec(), (spec) => {
        const counterexample = check(spec);
        if (counterexample !== null) throw new Error(counterexample);
        return true;
      }),
      FC,
    );
  });

  test("membership matches matchGlobV1 ground truth (fast-check)", () => {
    const check = fn("checkMembershipGroundTruth") as (spec: unknown) => string | null;
    fc.assert(
      fc.property(arbSpec(), (spec) => {
        const counterexample = check(spec);
        if (counterexample !== null) throw new Error(counterexample);
        return true;
      }),
      FC,
    );
  });
});

describe("desks never grant (§8.2, m4 §0)", () => {
  test("the writ-core root exports the contract surface with no authority vocabulary and no harkness edge", () => {
    expect(fn("checkDeskNeverGrants")()).toBeNull();
  });

  test("package.json declares no @soverain/harkness-* dependency", () => {
    const manifest = JSON.parse(
      readFileSync(fileURLToPath(new URL("../../packages/writ-core/package.json", import.meta.url)), "utf8"),
    ) as { dependencies?: Record<string, string> };
    for (const name of Object.keys(manifest.dependencies ?? {})) {
      expect(name.startsWith("@soverain/harkness")).toBe(false);
    }
  });
});

describe("message round-trip and cross-repo atomicity (§8.2)", () => {
  test("parseMessage∘renderMessage is the identity; non-writ messages are null; meta ordering canonical", () => {
    expect(fn("checkMessageRoundTrip")()).toBeNull();
  });

  test("dirty second repo ⇒ zero commits; injected stale snapshot ⇒ failed + skipped, earlier committed", () => {
    expect(fn("checkCrossRepoAtomicity")()).toBeNull();
  });
});

describe("demo artifacts owned by this task (§8.2, architecture.rn §4 addenda 6+9)", () => {
  test("checkpoints/m4-demo.sh exists, is executable, and runs the pinned two-repo demo", () => {
    expect(existsSync(DEMO)).toBe(true);
    expect((statSync(DEMO).mode & 0o100) !== 0).toBe(true);
    const text = readFileSync(DEMO, "utf8");
    expect(text).toContain("writ desk create readmes");
    expect(text).toContain("**/README.md");
    expect(text).toContain("writ commit");
    expect(text).toContain("writId");
  });

  test("the demo typechecks a generated module with tsc", () => {
    const text = readFileSync(DEMO, "utf8");
    expect(text).toContain("tsc");
  });

  test("conformance/node-smoke-m4.mjs builds writ-core and snapshots a scratch repo under stock Node", () => {
    expect(existsSync(SMOKE)).toBe(true);
    const text = readFileSync(SMOKE, "utf8");
    expect(text).toContain("tsc -b");
    expect(text).toContain("writ-core");
    expect(text).toContain("dist/");
    expect(text).toContain("systemGitRunner");
  });
});
